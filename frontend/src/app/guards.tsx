import type { Component, JSX } from "solid-js";
import { Match, Switch } from "solid-js";
import { Navigate, useLocation } from "@solidjs/router";
import type { Role } from "../shared/api/types";
import { hasRole, status } from "../shared/api/session";
import { Skeleton, EmptyState } from "../shared/ui/display";
import { ButtonLink } from "../shared/ui/button";

export const PageFallback: Component = () => (
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-8" role="status" aria-label="Загрузка страницы">
    <Skeleton class="h-8 w-1/3" />
    <Skeleton lines={3} />
    <Skeleton class="h-48 w-full" />
  </div>
);

/** Доступ по роли: гость → на страницу входа с возвратом, недостаточная роль → 403. */
export const RequireRole: Component<{ min: Role; children: JSX.Element }> = (props) => {
  const loc = useLocation();
  return (
    <Switch>
      <Match when={status() === "loading"}><PageFallback /></Match>
      <Match when={status() === "guest"}><Navigate href={`/auth/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} /></Match>
      <Match when={!hasRole(props.min)}>
        <div class="mx-auto max-w-xl px-4 py-16">
          <EmptyState icon="lock" title="Недостаточно прав" description="Этот раздел доступен только пользователям с другой ролью."
            action={<ButtonLink href="/" variant="primary">На главную</ButtonLink>} />
        </div>
      </Match>
      <Match when>{props.children}</Match>
    </Switch>
  );
};

/** Страницы «только для гостей» (вход/регистрация): авторизованного отправляем в кабинет или по ?next */
export const GuestOnly: Component<{ children: JSX.Element }> = (props) => {
  const loc = useLocation();
  const next = () => {
    const n = new URLSearchParams(loc.search).get("next");
    return n && n.startsWith("/") && !n.startsWith("//") ? n : "/me";   // только внутренние пути: защита от open redirect
  };
  return (
    <Switch>
      <Match when={status() === "loading"}><PageFallback /></Match>
      <Match when={status() === "authed"}><Navigate href={next()} /></Match>
      <Match when>{props.children}</Match>
    </Switch>
  );
};

export const guard = (min: Role, Page: Component): Component => () => (<RequireRole min={min}><Page /></RequireRole>);
