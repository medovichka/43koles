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

let accessToken: string | null = null;
const [user, setUser] = createSignal<UserOut | null>(null);
const [status, setStatus] = createSignal<SessionStatus>("loading");
export { user, status };

export function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

export const api = createApiClient({
  getAccessToken: () => accessToken,
  setAccessToken: (t) => { accessToken = t; },
  getCsrfToken: () => readCookie(CSRF_COOKIE),
  onSession: (s) => { setUser(s.user); setStatus("authed"); },
  onSessionLost: () => { setUser(null); setStatus("guest"); queryClient.clear(); },
});

export const isAuthed = (): boolean => status() === "authed" && user() !== null;
export const hasRole = (min: Role): boolean => {
  const u = user();
  return !!u && ROLE_LEVEL[u.role] >= ROLE_LEVEL[min];
};

export function applySession(s: SessionOut): void {
  accessToken = s.access_token;
  setUser(s.user);
  setStatus("authed");
}

export function updateUser(u: UserOut): void {
  setUser(u);
}

/** Восстановление сессии при старте приложения: есть CSRF-cookie → пробуем тихо обновить access-токен. */
export async function initSession(): Promise<void> {
  if (!readCookie(CSRF_COOKIE)) { setStatus("guest"); return; }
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
    accessToken = null;
    setUser(null);
    setStatus("guest");
    queryClient.clear();
  }
}
