import type { ParentComponent } from "solid-js";
import { ErrorBoundary, For, Show, Suspense, createSignal } from "solid-js";
import { A, useLocation } from "@solidjs/router";
import { DropdownMenu } from "@kobalte/core/dropdown-menu";
import { toast, ToastRegion } from "../../shared/ui/toast";
import { Icon, type IconName } from "../../shared/ui/icon";
import { IconButton, ButtonLink, Button } from "../../shared/ui/button";
import { Alert, ErrorState } from "../../shared/ui/display";
import { api, hasRole, isAuthed, logout, user } from "../../shared/api/session";
import { cn } from "../../shared/ui/cn";
import { theme, toggleTheme } from "../theme";
import { PageFallback } from "../guards";
import { preloadRoute } from "../routes";

interface NavItem { href: string; label: string; icon: IconName; end?: boolean; show?: () => boolean }

const NAV: NavItem[] = [
  { href: "/", label: "Календарь", icon: "calendar", end: true },
  { href: "/archive", label: "Архив", icon: "trophy" },
  { href: "/organizer", label: "Организатору", icon: "flag", show: () => hasRole("organizer") },
  { href: "/admin", label: "Модерация", icon: "shield", show: () => hasRole("admin") },
];

const Logo = () => (
  <A href="/" class="flex items-center gap-2 text-fg no-underline hover:no-underline" aria-label="43Колеса — на главную">
    <span class="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-fg"><Icon name="bike" size={22} /></span>
    <span class="text-lg font-bold tracking-tight">43<span class="text-accent">Колеса</span></span>
  </A>
);

const navLink = "inline-flex min-h-tap items-center gap-2 rounded-xl px-3 text-sm font-medium text-muted no-underline transition-colors hover:bg-surface-2 hover:text-fg hover:no-underline";

function UserMenu() {
  const initials = () => { const u = user(); return u ? `${u.first_name[0] ?? ""}${u.last_name[0] ?? ""}`.toUpperCase() : ""; };
  return (
    <DropdownMenu placement="bottom-end">
      <DropdownMenu.Trigger class="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-border-strong bg-surface-2 text-sm font-bold text-fg hover:border-accent" aria-label="Меню пользователя">
        <Show when={user()?.avatar_url} fallback={initials()}><img src={user()!.avatar_url!} alt="" class="h-full w-full object-cover" /></Show>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content class="z-50 min-w-[220px] rounded-xl border border-border bg-surface p-1 shadow-card animate-fade-in">
          <div class="px-3 py-2"><p class="truncate text-sm font-semibold">{user()?.last_name} {user()?.first_name}</p><p class="truncate text-xs text-muted">{user()?.email}</p></div>
          <DropdownMenu.Separator class="my-1 border-border" />
          <MenuLink href="/me" icon="user">Личный кабинет</MenuLink>
          <Show when={hasRole("organizer")}><MenuLink href="/organizer" icon="flag">Кабинет организатора</MenuLink></Show>
          <Show when={hasRole("admin")}><MenuLink href="/admin" icon="shield">Модерация</MenuLink></Show>
          <DropdownMenu.Separator class="my-1 border-border" />
          <DropdownMenu.Item class="flex min-h-tap cursor-pointer items-center gap-2 rounded-lg px-3 text-sm text-fg outline-none data-[highlighted]:bg-surface-2" onSelect={() => void logout()}>
            <Icon name="log-out" size={16} />Выйти
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu>
  );
}

function MenuLink(props: { href: string; icon: IconName; children: string }) {
  return (
    <DropdownMenu.Item as={A} href={props.href} class="flex min-h-tap cursor-pointer items-center gap-2 rounded-lg px-3 text-sm text-fg no-underline outline-none hover:no-underline data-[highlighted]:bg-surface-2">
      <Icon name={props.icon} size={16} />{props.children}
    </DropdownMenu.Item>
  );
}

function VerifyBanner() {
  const [busy, setBusy] = createSignal(false);
  const resend = async () => {
    setBusy(true);
    try { await api.post("/auth/email/resend"); toast.success("Письмо отправлено. Проверьте почту."); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Не удалось отправить письмо"); }
    finally { setBusy(false); }
  };
  return (
    <Show when={isAuthed() && user() && !user()!.email_verified}>
      <div class="border-b border-warning/40 bg-warning/10">
        <div class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm">
          <Icon name="mail" size={18} class="text-warning" />
          <span class="flex-1">Подтвердите e-mail <b>{user()!.email}</b>, чтобы регистрироваться на старты.</span>
          <Button size="sm" variant="secondary" loading={busy()} onClick={resend}>Отправить письмо ещё раз</Button>
        </div>
      </div>
    </Show>
  );
}

function BottomNav() {
  const loc = useLocation();
  const items = (): NavItem[] => [
    NAV[0]!, NAV[1]!,
    ...(hasRole("organizer") ? [NAV[2]!] : []),
    ...(isAuthed() ? [{ href: "/me", label: "Кабинет", icon: "user" as IconName }] : [{ href: "/auth/login", label: "Войти", icon: "log-out" as IconName }]),
  ];
  const active = (i: NavItem) => (i.end ? loc.pathname === i.href : loc.pathname.startsWith(i.href));
  return (
    <nav aria-label="Основная навигация" class="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <ul class="mx-auto flex max-w-xl">
        <For each={items()}>
          {(i) => (
            <li class="flex-1">
              <A href={i.href} onMouseEnter={() => preloadRoute(i.href)} onFocus={() => preloadRoute(i.href)} aria-current={active(i) ? "page" : undefined}
                class={cn("flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-xs font-medium no-underline hover:no-underline", active(i) ? "text-accent" : "text-muted")}>
                <Icon name={i.icon} size={22} />{i.label}
              </A>
            </li>
          )}
        </For>
      </ul>
    </nav>
  );
}

export const Shell: ParentComponent = (props) => {
  const loc = useLocation();
  const immersive = () => /^\/organizer\/events\/[^/]+\/route$/.test(loc.pathname);   // полноэкранный редактор маршрута
  return (
    <div class="flex min-h-screen flex-col">
      <a href="#main" class="visually-hidden focus:not-visually-hidden fixed left-2 top-2 z-[70] rounded-lg bg-accent px-4 py-2 font-semibold text-accent-fg focus:static">Перейти к содержимому</a>
      <Show when={!immersive()}>
        <header class="sticky top-0 z-40 border-b border-border bg-bg/90 backdrop-blur">
          <div class="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4">
            <Logo />
            <nav aria-label="Разделы" class="ml-6 hidden items-center gap-1 md:flex">
              <For each={NAV}>
                {(i) => (
                  <Show when={!i.show || i.show()}>
                    <A href={i.href} end={i.end} class={navLink} activeClass="!bg-surface-2 !text-fg" onMouseEnter={() => preloadRoute(i.href)} onFocus={() => preloadRoute(i.href)}>
                      <Icon name={i.icon} size={16} />{i.label}
                    </A>
                  </Show>
                )}
              </For>
            </nav>
            <div class="ml-auto flex items-center gap-1">
              <IconButton icon={theme() === "dark" ? "sun" : "moon"} label={theme() === "dark" ? "Включить светлую тему «На солнце»" : "Включить тёмную тему"} onClick={toggleTheme} />
              <Show when={isAuthed()} fallback={
                <div class="hidden items-center gap-2 sm:flex">
                  <ButtonLink href="/auth/login" variant="ghost">Войти</ButtonLink>
                  <ButtonLink href="/auth/register" variant="primary">Регистрация</ButtonLink>
                </div>}>
                <UserMenu />
              </Show>
            </div>
          </div>
        </header>
        <VerifyBanner />
      </Show>
      <main id="main" tabindex="-1" class={cn("flex-1 focus-visible:outline-none", !immersive() && "pb-20 md:pb-0")}>
        <ErrorBoundary fallback={(err, reset) => <div class="mx-auto max-w-2xl px-4 py-12"><ErrorState error={err} onRetry={reset} /></div>}>
          <Suspense fallback={<PageFallback />}>{props.children}</Suspense>
        </ErrorBoundary>
      </main>
      <Show when={!immersive()}>
        <footer class="hidden border-t border-border py-6 text-center text-xs text-muted md:block">
          © 43Колеса · Календарь велособытий Кировской области · Погода: <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0) · Карты: © OpenStreetMap
        </footer>
        <BottomNav />
      </Show>
      <ToastRegion />
    </div>
  );
};
