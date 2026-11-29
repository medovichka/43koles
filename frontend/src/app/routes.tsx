import { lazy } from "solid-js";

/** Ленивые страницы (code-splitting по маршрутам). Карта и uPlot подгружаются отдельными чанками внутри страниц. */
export const pages = {
  home: lazy(() => import("../pages/HomePage")),
  archive: lazy(() => import("../pages/ArchivePage")),
  event: lazy(() => import("../pages/EventPage")),
  login: lazy(() => import("../pages/auth/LoginPage")),
  register: lazy(() => import("../pages/auth/RegisterPage")),
  verifyEmail: lazy(() => import("../pages/auth/VerifyEmailPage")),
  forgot: lazy(() => import("../pages/auth/ForgotPasswordPage")),
  reset: lazy(() => import("../pages/auth/ResetPasswordPage")),
  me: lazy(() => import("../pages/MePage")),
  organizer: lazy(() => import("../pages/OrganizerPage")),
  organizerEvent: lazy(() => import("../pages/OrganizerEventPage")),
  routeEditor: lazy(() => import("../pages/RouteEditorPage")),
  admin: lazy(() => import("../pages/AdminPage")),
  notFound: lazy(() => import("../pages/NotFoundPage")),
};

const PRELOAD: Array<[RegExp, { preload: () => Promise<unknown> }]> = [
  [/^\/$/, pages.home],
  [/^\/archive/, pages.archive],
  [/^\/events\//, pages.event],
  [/^\/auth\/login/, pages.login],
  [/^\/auth\/register/, pages.register],
  [/^\/me/, pages.me],
  [/^\/organizer\/events\/[^/]+\/route/, pages.routeEditor],
  [/^\/organizer\/events/, pages.organizerEvent],
  [/^\/organizer/, pages.organizer],
  [/^\/admin/, pages.admin],
];

/** Предзагрузка чанка страницы по наведению/фокусу на ссылку (раздел 7.5). */
export function preloadRoute(href: string): void {
  const path = href.split("?")[0] ?? href;
  PRELOAD.find(([re]) => re.test(path))?.[1].preload().catch(() => undefined);
}
