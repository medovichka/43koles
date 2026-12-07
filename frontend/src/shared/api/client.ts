/**
 * HTTP-клиент API v1 (раздел 7.5): access_token — только в памяти; при 401 однократный silent refresh
 * (POST /auth/refresh с X-CSRF-Token из не-HttpOnly cookie), дедупликация параллельных обновлений, повтор исходного запроса.
 * Контракт интерцептора совпадает с middleware `openapi-fetch`, поэтому клиент заменяем на него без изменений вызывающего кода.
 */
import { buildQuery, type QueryValue } from "./query-string.ts";
import type { FieldError, SessionOut } from "./types.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: FieldError[];
  readonly requestId: string | undefined;
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: string, message: string, errors: FieldError[] = [], requestId?: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.requestId = requestId;
    this.extra = extra;
  }
  /** Сообщение об ошибке конкретного поля (для подсветки в форме) */
  fieldMessage(field: string): string | undefined {
    return this.errors.find((e) => e.field === field)?.message;
  }
  get isNetwork(): boolean { return this.status === 0; }
}

export interface ClientConfig {
  baseUrl?: string;
  fetch?: typeof fetch;
  getAccessToken(): string | null;
  setAccessToken(token: string | null): void;
  getCsrfToken(): string | null;
  onSession?(session: SessionOut): void;
  onSessionLost?(): void;
}

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  form?: FormData;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** false — не добавлять Authorization и не пытаться обновлять сессию (логин, регистрация) */
  auth?: boolean;
  parse?: "json" | "text" | "blob";
}

const REFRESHABLE = new Set(["token_expired", "token_revoked", "unauthorized"]);
const NO_REFRESH_PATHS = ["/auth/refresh", "/auth/login", "/auth/register", "/auth/password/", "/auth/email/verify", "/auth/vk/exchange"];

export interface ApiClient {
  request<T>(method: string, path: string, opts?: RequestOptions): Promise<T>;
  get<T>(path: string, opts?: RequestOptions): Promise<T>;
  post<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T>;
  put<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T>;
  patch<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T>;
  delete<T = void>(path: string, opts?: RequestOptions): Promise<T>;
  refresh(): Promise<SessionOut | null>;
}

export function createApiClient(cfg: ClientConfig): ApiClient {
  const base = (cfg.baseUrl ?? "/api/v1").replace(/\/$/, "");
  const doFetch = (...args: Parameters<typeof fetch>) => (cfg.fetch ?? globalThis.fetch)(...args);
  let inflightRefresh: Promise<SessionOut | null> | null = null;

  async function parseError(res: Response): Promise<ApiError> {
    let body: Record<string, unknown> = {};
    try { body = (await res.json()) as Record<string, unknown>; } catch { /* не JSON */ }
    const code = typeof body.code === "string" ? body.code : `http_${res.status}`;
    const message = (typeof body.detail === "string" && body.detail) || (typeof body.title === "string" && body.title) || res.statusText || "Ошибка запроса";
    const extra: Record<string, unknown> = {};
    const retryAfter = res.headers.get("retry-after");
    if (retryAfter) extra.retryAfter = Number(retryAfter);
    for (const k of ["index", "lat", "lon", "jump_km", "external_url"]) if (k in body) extra[k] = body[k];
    return new ApiError(res.status, code, message, Array.isArray(body.errors) ? (body.errors as FieldError[]) : [], typeof body.request_id === "string" ? body.request_id : undefined, extra);
  }

  async function send(method: string, path: string, opts: RequestOptions, token: string | null): Promise<Response> {
    const headers: Record<string, string> = { Accept: "application/json", ...opts.headers };
    if (token && opts.auth !== false) headers.Authorization = `Bearer ${token}`;
    let body: BodyInit | undefined;
    if (opts.form) body = opts.form;
    else if (opts.body !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(opts.body); }
    try {
      // cache: "no-cache" — всегда условный запрос с If-None-Match: сервер ответит 304, если ничего не менялось
      return await doFetch(`${base}${path}${buildQuery(opts.query)}`, { method, headers, body, signal: opts.signal, credentials: "same-origin", cache: "no-cache" });
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") throw e;
      throw new ApiError(0, "network_error", "Нет соединения с сервером. Проверьте интернет и повторите.");
    }
  }

  async function refresh(): Promise<SessionOut | null> {
    if (inflightRefresh) return inflightRefresh;
    inflightRefresh = (async () => {
      const csrf = cfg.getCsrfToken();
      let res: Response;
      try {
        res = await doFetch(`${base}/auth/refresh`, {
          method: "POST", credentials: "include",
          headers: { Accept: "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
        });
      } catch {
        throw new ApiError(0, "network_error", "Нет соединения с сервером.");
      }
      if (res.ok) {
        const session = (await res.json()) as SessionOut;
        cfg.setAccessToken(session.access_token);
        cfg.onSession?.(session);
        return session;
      }
      if (res.status >= 500) throw await parseError(res);   // сервер недоступен ≠ сессия потеряна
      cfg.setAccessToken(null);
      return null;
    })().finally(() => { inflightRefresh = null; });
    return inflightRefresh;
  }

  async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const tokenUsed = cfg.getAccessToken();
    let res = await send(method, path, opts, tokenUsed);
    if (res.status === 401 && opts.auth !== false && !NO_REFRESH_PATHS.some((p) => path.startsWith(p))) {
      const err = await parseError(res.clone());
      if (REFRESHABLE.has(err.code)) {
        // если пока мы ждали, токен уже обновили другим запросом — просто повторяем с новым
        const session = cfg.getAccessToken() && cfg.getAccessToken() !== tokenUsed ? true : await refresh();
        if (session) res = await send(method, path, opts, cfg.getAccessToken());
        else cfg.onSessionLost?.();
      }
    }
    if (!res.ok) throw await parseError(res);
    if (res.status === 204 || res.status === 205) return undefined as T;
    const mode = opts.parse ?? "json";
    if (mode === "text") return (await res.text()) as T;
    if (mode === "blob") return (await res.blob()) as T;
    return (await res.json()) as T;
  }

  return {
    request,
    get: (path, opts) => request("GET", path, opts),
    post: (path, body, opts) => request("POST", path, { ...opts, body }),
    put: (path, body, opts) => request("PUT", path, { ...opts, body }),
    patch: (path, body, opts) => request("PATCH", path, { ...opts, body }),
    delete: (path, opts) => request("DELETE", path, opts),
    refresh,
  };
}
