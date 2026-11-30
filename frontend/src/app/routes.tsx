import { lazy } from "solid-js";
import HomePage from "../pages/HomePage";

/**
 * Ленивые страницы (code-splitting по маршрутам). Главная — в основном бандле: это первый экран,
 * и на холодном старте лишний сетевой хоп к чанку превращался в заметное «моргание» при первом открытии.
 * Карта и uPlot по-прежнему грузятся отдельными чанками внутри страниц.
 */
const archive = lazy(() => import("../pages/ArchivePage"));
const event = lazy(() => import("../pages/EventPage"));
const login = lazy(() => import("../pages/auth/LoginPage"));
const register = lazy(() => import("../pages/auth/RegisterPage"));
const verifyEmail = lazy(() => import("../pages/auth/VerifyEmailPage"));
const forgot = lazy(() => import("../pages/auth/ForgotPasswordPage"));
const reset = lazy(() => import("../pages/auth/ResetPasswordPage"));
const me = lazy(() => import("../pages/MePage"));
const organizer = lazy(() => import("../pages/OrganizerPage"));
const organizerEvent = lazy(() => import("../pages/OrganizerEventPage"));
const routeEditor = lazy(() => import("../pages/RouteEditorPage"));
const admin = lazy(() => import("../pages/AdminPage"));
const notFound = lazy(() => import("../pages/NotFoundPage"));

export const pages = {
  home: HomePage,
  archive, event, login, register, verifyEmail, forgot, reset, me, organizer, organizerEvent, routeEditor, admin, notFound,
} as const;

const PRELOAD: Array<[RegExp, { preload: () => Promise<unknown> }]> = [
  [/^\/archive/, archive],
  [/^\/events\//, event],
  [/^\/auth\/login/, login],
  [/^\/auth\/register/, register],
  [/^\/auth\/verify-email/, verifyEmail],
  [/^\/auth\/forgot-password/, forgot],
  [/^\/auth\/reset-password/, reset],
  [/^\/me/, me],
  [/^\/organizer\/events\/[^/]+\/route/, routeEditor],
  [/^\/organizer\/events/, organizerEvent],
  [/^\/organizer/, organizer],
  [/^\/admin/, admin],
];

/** Предзагрузка чанка страницы по наведению/фокусу/касанию ссылки (раздел 7.5). */
export function preloadRoute(href: string): void {
  const path = href.split("?")[0] ?? href;
  PRELOAD.find(([re]) => re.test(path))?.[1].preload().catch(() => undefined);
}
