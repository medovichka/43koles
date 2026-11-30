/**
 * Сессия: access_token хранится ТОЛЬКО в памяти модуля (защита от кражи через XSS), refresh — HttpOnly-cookie.
 * Единственный экземпляр API-клиента приложения создаётся здесь.
 */
import { createSignal } from "solid-js";
import { createApiClient } from "./client";
import { queryClient } from "./query-client";
import type { Role, SessionOut, UserOut } from "./types";

export type SessionStatus = "loading" | "guest" | "authed";
export const CSRF_COOKIE = "kolesa_csrf";
const ROLE_LEVEL: Record<Role, number> = { athlete: 1, organizer: 2, admin: 3 };

/**
 * Последний access-токен — в localStorage: он нужен только чтобы пережить перезагрузку (F5) без
 * расхода refresh-токена. Сами данные сессии (пользователь, роль) всегда приходят с сервера новым
 * access-токеном, поэтому подменённое значение в хранилище не даёт доступа — максимум одна неудачная
 * попытка восстановления, после которой хранилище очищается и происходит обычный refresh.
 */
const TOKEN_KEY = "kolesa.access";
let accessToken: string | null = null;
const [user, setUser] = createSignal<UserOut | null>(null);
const [status, setStatus] = createSignal<SessionStatus>("loading");
export { user, status };

function readStoredToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
function storeToken(token: string | null): void {
  accessToken = token;
  try { if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY); } catch { /* приватный режим */ }
}

export function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

export const api = createApiClient({
  getAccessToken: () => accessToken ?? readStoredToken(),
  setAccessToken: storeToken,
  getCsrfToken: () => readCookie(CSRF_COOKIE),
  onSession: (s) => { setUser(s.user); setStatus("authed"); },
  onSessionLost: () => { storeToken(null); setUser(null); setStatus("guest"); queryClient.clear(); },
});

export const isAuthed = (): boolean => status() === "authed" && user() !== null;
export const hasRole = (min: Role): boolean => {
  const u = user();
  return !!u && ROLE_LEVEL[u.role] >= ROLE_LEVEL[min];
};

export function applySession(s: SessionOut): void {
  storeToken(s.access_token);
  setUser(s.user);
  setStatus("authed");
  // Кэш запросов — личный: после смены аккаунта на том же устройстве он не должен достаться следующему.
  // Черновики маршрутов и тема оформления от пользователя не зависят, их не трогаем.
  if (readOwner() !== s.user.id) {
    void queryClient.invalidateQueries();
    writeOwner(s.user.id);
  }
}

/** Кто владел localStorage на прошлой загрузке — чтобы не показать чужие кэши новому аккаунту. */
const OWNER_KEY = "kolesa.session-owner";
const readOwner = (): string | null => { try { return localStorage.getItem(OWNER_KEY); } catch { return null; } };
const writeOwner = (id: string): void => { try { localStorage.setItem(OWNER_KEY, id); } catch { /* приватный режим */ } };

export function updateUser(u: UserOut): void {
  setUser(u);
}

/**
 * Восстановление сессии при загрузке страницы (F5, новая вкладка).
 *
 * Порядок важен. Сначала продлеваем access-токен через `/auth/token`: это не тратит refresh-токен,
 * поэтому загрузка (в том числе двух вкладок сразу) не выглядит для сервера повторным использованием
 * токена и не отзывает сессию. Только если токена нет или он отвергнут как аннулированный, идёт
 * ротация refresh — и всегда ровно один раз на страницу.
 */
export async function initSession(): Promise<void> {
  if (!readCookie(CSRF_COOKIE)) { storeToken(null); setStatus("guest"); return; }
  const stored = readStoredToken();
  if (stored) {
    try {
      const s = await api.post<SessionOut>("/auth/token", undefined, { auth: false, headers: { Authorization: `Bearer ${stored}` } });
      // Кэши прошлой загрузки принадлежат тому же пользователю (иначе токен бы не продлили) — их можно оставить
      storeToken(s.access_token);
      setUser(s.user);
      setStatus("authed");
      return;
    } catch {
      storeToken(null);   // протух/отозван/подменён — дальше обычная ротация refresh
    }
  }
  try {
    const s = await api.refresh();
    if (!s) setStatus("guest");
  } catch {
    setStatus("guest");   // нет сети/сервер недоступен: показываем гостевой режим, повторная попытка — при первом запросе
  }
}

export async function login(email: string, password: string): Promise<SessionOut> {
  const s = await api.post<SessionOut>("/auth/login", { email, password }, { auth: false });
  applySession(s);
  return s;
}

export async function logout(allDevices = false): Promise<void> {
  try {
    await api.post("/auth/logout", { all_devices: allDevices }, { headers: { "X-CSRF-Token": readCookie(CSRF_COOKIE) ?? "" } });
  } catch {
    /* локально выходим в любом случае */
  } finally {
    storeToken(null);
    setUser(null);
    setStatus("guest");
    queryClient.clear();
  }
}
