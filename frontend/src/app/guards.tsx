import type { Component, JSX } from "solid-js";
import { Match, Switch, onMount, untrack } from "solid-js";
import { useLocation, useNavigate } from "@solidjs/router";
import type { Role } from "../shared/api/types";
import { hasRole, status, user } from "../shared/api/session";
import { Skeleton, EmptyState } from "../shared/ui/display";
import { ButtonLink } from "../shared/ui/button";

export const PageFallback: Component = () => (
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-8" role="status" aria-label="Загрузка страницы">
    <Skeleton class="h-8 w-1/3" />
    <Skeleton lines={3} />
    <Skeleton class="h-48 w-full" />
  </div>
);

/**
 * Одноразовый переход вместо реактивного <Navigate>: href вычисляется один раз при монтировании.
 * Иначе при смене location во время Suspense-перехода (или когда 401 переключает status в "guest")
 * компонент пересчитывает адрес и запускает новый редирект — и роутер падает с «Too many redirects».
 */
function Redirect(props: { href: () => string }) {
  const navigate = useNavigate();
  onMount(() => navigate(untrack(props.href), { replace: true }));
  return <PageFallback />;
}

/** Доступ по роли: гость → на страницу входа с возвратом, недостаточная роль → 403. */
function RoleGate(props: { allowed: () => boolean; children: JSX.Element }) {
  const loc = useLocation();
  const loginHref = () => {
    // Страховка от цикла: если мы уже на странице входа, next не должен снова вести на вход.
    const target = loc.pathname.startsWith("/auth/login") ? "/me" : `${loc.pathname}${loc.search}`;
    return `/auth/login?next=${encodeURIComponent(target)}`;
  };
  return (
    <Switch>
      <Match when={status() === "loading"}><PageFallback /></Match>
      <Match when={status() === "guest"}><Redirect href={loginHref} /></Match>
      <Match when={!props.allowed()}>
        <div class="mx-auto max-w-xl px-4 py-16">
          <EmptyState icon="lock" title="Недостаточно прав" description="Этот раздел доступен только пользователям с другой ролью."
            action={<ButtonLink href="/" variant="primary">На главную</ButtonLink>} />
        </div>
      </Match>
      <Match when>{props.children}</Match>
    </Switch>
  );
}

export const RequireRole: Component<{ min: Role; children: JSX.Element }> = (props) => (
  <RoleGate allowed={() => hasRole(props.min)}>{props.children}</RoleGate>
);

/** Страницы «только для гостей» (вход/регистрация): авторизованного отправляем в кабинет или по ?next */
export const GuestOnly: Component<{ children: JSX.Element }> = (props) => {
  const loc = useLocation();
  const next = () => {
    const n = new URLSearchParams(loc.search).get("next");
    // только внутренние пути, не на страницы входа: защита от open redirect и от цикла редиректов
    return n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/auth/") ? n : "/me";
  };
  return (
    <Switch>
      <Match when={status() === "loading"}><PageFallback /></Match>
      <Match when={status() === "authed"}><Redirect href={next} /></Match>
      <Match when>{props.children}</Match>
    </Switch>
  );
};

export const guard = (min: Role, Page: Component): Component => () => (<RequireRole min={min}><Page /></RequireRole>);
/** Строгая роль: admin не попадает в кабинет организатора (и наоборот). */
export const exactGuard = (role: Role, Page: Component): Component => () => (
  <RoleGate allowed={() => user()?.role === role}><Page /></RoleGate>
);
