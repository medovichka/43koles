import type { ParentComponent } from "solid-js";
import { ErrorBoundary, For, Show, Suspense, createEffect, createSignal, onCleanup } from "solid-js";
import { A, useIsRouting, useLocation, useNavigate } from "@solidjs/router";
import { DropdownMenu } from "@kobalte/core/dropdown-menu";
import { useQueryClient } from "@tanstack/solid-query";
import { toast, ToastRegion } from "../../shared/ui/toast";
import { Icon, type IconName } from "../../shared/ui/icon";
import { ButtonLink, Button } from "../../shared/ui/button";
import { ErrorState, ROLE_LABEL } from "../../shared/ui/display";
import { addAccount, api, getAccessToken, isAuthed, listAccounts, logout, switchAccount, user } from "../../shared/api/session";
import { qk } from "../../shared/api/keys";
import type { InAppNotification, SavedAccount } from "../../shared/api/types";
import { TextField } from "../../shared/ui/fields";
import { Dialog } from "../../shared/ui/overlays";
import { useInbox } from "../../features/profile/api";
import { cn } from "../../shared/ui/cn";
import { THEME_MODES, THEME_MODE_LABEL, themeMode, theme, setThemeMode } from "../theme";
import { PageFallback } from "../guards";
import { preloadRoute } from "../routes";

interface NavItem { href: string; label: string; icon: IconName; end?: boolean; show?: () => boolean }

// Кабинеты строго разграничены: admin — модерация, organizer — события (admin не «организатор»).
const isOrganizerOnly = () => user()?.role === "organizer";
const isAdminOnly = () => user()?.role === "admin";

const NAV: NavItem[] = [
  { href: "/", label: "Календарь", icon: "calendar", end: true },
  { href: "/archive", label: "Архив", icon: "trophy" },
  { href: "/organizer", label: "Организатору", icon: "flag", show: isOrganizerOnly },
  { href: "/admin", label: "Модерация", icon: "shield", show: isAdminOnly },
];

const Logo = () => (
  <A href="/" class="group flex shrink-0 items-center gap-2.5 text-fg no-underline hover:no-underline" aria-label="43Колеса — на главную">
    <span class="relative flex h-10 w-10 items-center justify-center rounded-2xl bg-accent text-accent-fg shadow-[0_6px_16px_-6px_rgb(var(--accent)/0.7)] transition-transform group-hover:-rotate-6">
      <Icon name="bike" size={22} />
    </span>
    <span class="flex flex-col leading-none">
      <span class="text-lg font-extrabold tracking-tight">43<span class="text-accent">Колеса</span></span>
      <span class="hidden text-[11px] font-medium text-muted lg:block">велособытия Кировской области</span>
    </span>
  </A>
);

const navLink = "inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold text-muted no-underline transition-colors hover:text-fg hover:no-underline";

/** Выбор темы: «как в системе» по умолчанию, плюс явные светлая и тёмная (раньше была одна кнопка-переключатель) */
function ThemeMenu() {
  return (
    <DropdownMenu placement="bottom-end" modal={false}>
      <DropdownMenu.Trigger class="inline-flex h-11 w-11 items-center justify-center rounded-full text-fg hover:bg-surface-2" aria-label={`Тема: ${THEME_MODE_LABEL[themeMode()]}`} title="Тема оформления">
        <Icon name={theme() === "dark" ? "moon" : "sun"} size={20} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content class="z-50 m-0 min-w-[220px] rounded-2xl border border-border/70 bg-surface p-1.5 shadow-pop animate-fade-in">
          <p class="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-muted">Тема оформления</p>
          <DropdownMenu.RadioGroup value={themeMode()} onChange={(v) => setThemeMode(v as typeof THEME_MODES[number])}>
            <For each={THEME_MODES}>
              {(m) => (
                <DropdownMenu.RadioItem value={m} class="flex min-h-tap cursor-pointer items-center gap-2.5 rounded-xl px-3 text-sm text-fg outline-none data-[highlighted]:bg-surface-2">
                  <Icon name={m === "system" ? "sliders" : m === "light" ? "sun" : "moon"} size={16} class="text-muted" />
                  <span class="flex-1">{THEME_MODE_LABEL[m]}</span>
                  <DropdownMenu.ItemIndicator><Icon name="check" size={16} class="text-accent" /></DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              )}
            </For>
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu>
  );
}

/** Баннер «нет сети»: запросы падают тихо, и без него непонятно, почему «ничего не грузится» */
function OfflineBanner() {
  const [online, setOnline] = createSignal(typeof navigator === "undefined" ? true : navigator.onLine);
  const on = () => setOnline(true), off = () => setOnline(false);
  window.addEventListener("online", on);
  window.addEventListener("offline", off);
  onCleanup(() => { window.removeEventListener("online", on); window.removeEventListener("offline", off); });
  return (
    <Show when={!online()}>
      <div role="status" class="border-b border-warning/30 bg-warning/10">
        <p class="mx-auto flex max-w-7xl items-center gap-2 px-4 py-2 text-sm"><Icon name="alert" size={16} class="text-warning" />Нет подключения к интернету — показаны сохранённые данные, изменения не отправятся.</p>
      </div>
    </Show>
  );
}

/**
 * Непросмотренные уведомления: в шапке их видно всегда, а не только если зайти в кабинет.
 * Запрос один на всю сессию (общий ключ кэша с лентой уведомлений в кабинете).
 */
function useUnreadInbox(): () => number {
  const inbox = useInbox();
  return () => (inbox.data?.items ?? []).filter((n) => !n.read_at).length;
}

/** Реал-тайм стек важных уведомлений слева снизу (#13). */
function LiveNotifications() {
  const qc = useQueryClient();
  const inbox = useInbox();
  const [popups, setPopups] = createSignal<InAppNotification[]>([]);
  const seen = new Set<string>();
  let initialized = false;
  let owner: string | undefined;

  const dismiss = (id: string) => setPopups((xs) => xs.filter((n) => n.id !== id));

  // Новые непрочитанные уведомления из кэша ленты всплывают тостом слева снизу
  createEffect(() => {
    const uid = user()?.id;          // после смены аккаунта лента «инициализируется» заново
    if (uid !== owner) { owner = uid; seen.clear(); initialized = false; setPopups([]); }
    const items = inbox.data?.items;
    if (!items) return;
    if (!initialized) {
      for (const n of items) seen.add(n.id);
      initialized = true;
      return;
    }
    const fresh: InAppNotification[] = [];
    for (const n of items) {
      if (!seen.has(n.id)) {
        seen.add(n.id);
        if (!n.read_at) fresh.push(n);
      }
    }
    if (fresh.length) {
      setPopups((prev) => [...fresh.reverse(), ...prev].slice(0, 4));
      for (const n of fresh) setTimeout(() => dismiss(n.id), 12_000);
    }
  });

  // SSE через fetch: поддерживает Authorization: Bearer (EventSource заголовки не умеет).
  // Аккаунт — часть зависимости: при переключении старый поток закрывается, открывается новый.
  createEffect(() => {
    const uid = user()?.id;
    if (!isAuthed() || !uid) return;
    let closed = false;
    let ac: AbortController | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = async () => {
      const token = getAccessToken();
      if (!token || closed) return;
      ac = new AbortController();
      try {
        const res = await fetch("/api/v1/users/me/notifications/stream", {
          headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
          signal: ac.signal,
        });
        if (res.status === 401) {
          // Сессия протухла окончательно: гасим её сами, иначе поток переподключается каждую
          // секунду, пока страница параллельно уводит на вход (лишние запросы и «шторм» 401).
          const refreshed = await api.refresh().catch(() => null);
          if (!refreshed) {
            await logout();
            return;
          }
          if (!closed) retryTimer = setTimeout(connect, 1000);
          return;
        }
        if (!res.ok || !res.body) throw new Error("stream_failed");
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const frames = buf.split("\n\n");
          buf = frames.pop() ?? "";
          if (frames.some((f) => f.includes("event: notification"))) {
            void qc.invalidateQueries({ queryKey: qk.me.notifications });
          }
        }
      } catch {
        /* переподключение ниже */
      }
      if (!closed) retryTimer = setTimeout(connect, 5000);
    };

    void connect();
    onCleanup(() => {
      closed = true;
      clearTimeout(retryTimer);
      ac?.abort();
    });
  });

  return (
    <Show when={popups().length > 0}>
      <div aria-live="polite" aria-label="Новые уведомления"
        class="pointer-events-none fixed bottom-20 left-4 z-[60] flex w-[min(calc(100vw-2rem),24rem)] flex-col gap-2 md:bottom-4">
        <For each={popups()}>
          {(n) => (
            <div role="status" class="pointer-events-auto flex flex-col gap-1.5 rounded-xl border border-accent/50 bg-surface p-3.5 shadow-card animate-slide-up">
              <div class="flex items-start gap-2">
                <Icon name={n.type === "moderation_result" ? "alert" : "bell"} size={18} class="mt-0.5 text-accent" />
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-semibold text-fg">{n.title}</p>
                  <Show when={n.body}><p class="mt-0.5 text-xs text-muted">{n.body}</p></Show>
                </div>
                <button type="button" aria-label="Скрыть уведомление" onClick={() => dismiss(n.id)}
                  class="-mr-1 -mt-1 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-surface-2 md:h-8 md:w-8">
                  <Icon name="x" size={16} />
                </button>
              </div>
              <Show when={n.link_url}>
                <A href={n.link_url!} onClick={() => dismiss(n.id)} class="self-start text-xs font-semibold text-accent">
                  Открыть →
                </A>
              </Show>
            </div>
          )}
        </For>
      </div>
    </Show>
  );
}

/** Модалка «Добавить аккаунт»: обычный вход вторым аккаунтом, первый остаётся сохранённым. */
function AddAccountDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; onAdded: () => void }) {
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [error, setError] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      const s = await addAccount(email().trim(), password());
      setEmail(""); setPassword("");
      props.onOpenChange(false);
      props.onAdded();
      // Закрытые для новой роли разделы не оставляем открытыми
      if (loc.pathname.startsWith("/admin") && s.user.role !== "admin") nav("/");
      else if (loc.pathname.startsWith("/organizer") && s.user.role !== "organizer") nav("/");
      toast.success(`Вы вошли как ${s.user.first_name} ${s.user.last_name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Неверный e-mail или пароль");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} title="Добавить аккаунт" size="sm"
      description="Текущий аккаунт останется в списке — переключаться можно одним нажатием.">
      <form class="flex flex-col gap-4" onSubmit={submit} novalidate>
        <TextField label="E-mail" type="email" autocomplete="username" required value={email()} onInput={(v) => { setEmail(v); setError(undefined); }} error={error()} />
        <TextField label="Пароль" type="password" autocomplete="current-password" required value={password()} onInput={(v) => { setPassword(v); setError(undefined); }} />
        <div class="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => props.onOpenChange(false)}>Отмена</Button>
          <Button type="submit" variant="primary" loading={busy()}>Войти</Button>
        </div>
      </form>
    </Dialog>
  );
}

function UserMenu() {
  const nav = useNavigate();
  const loc = useLocation();
  const initials = () => { const u = user(); return u ? `${u.first_name[0] ?? ""}${u.last_name[0] ?? ""}`.toUpperCase() : ""; };
  const unread = useUnreadInbox();
  const [accounts, setAccounts] = createSignal<SavedAccount[]>([]);
  const [addOpen, setAddOpen] = createSignal(false);
  const [switching, setSwitching] = createSignal<string | null>(null);

  // Список сохранённых аккаунтов приходит с сервера (cookie HttpOnly): JS не читает refresh-токены
  const refreshAccounts = () => { void listAccounts().then(setAccounts).catch(() => setAccounts([])); };
  const others = () => accounts().filter((a) => !a.active && a.id !== user()?.id);

  const leaveClosedSection = (role: string) => {
    if (loc.pathname.startsWith("/admin") && role !== "admin") nav("/");
    else if (loc.pathname.startsWith("/organizer") && role !== "organizer") nav("/");
  };

  const handleSwitch = async (acc: SavedAccount) => {
    setSwitching(acc.id);
    try {
      const s = await switchAccount(acc.id);
      leaveClosedSection(s.user.role);
      toast.success(`Активный аккаунт: ${s.user.first_name} ${s.user.last_name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось переключить аккаунт");
    } finally {
      setSwitching(null);
      refreshAccounts();
    }
  };

  // modal={false}: модальное меню ставит невидимый слой-перехватчик кликов на всю страницу
  return (
    <DropdownMenu placement="bottom-end" modal={false} onOpenChange={(open) => open && refreshAccounts()}>
      <DropdownMenu.Trigger class="flex h-11 w-11 items-center justify-center overflow-hidden ml-1 rounded-full bg-accent-soft text-sm font-extrabold text-accent ring-2 ring-transparent transition hover:ring-accent/40" aria-label="Меню пользователя">
        <Show when={user()?.avatar_url} fallback={initials()}><img src={user()!.avatar_url!} alt="" class="h-full w-full object-cover" /></Show>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content class="z-50 m-0 min-w-[260px] rounded-2xl border border-border/70 bg-surface p-1.5 shadow-pop animate-fade-in">
          <div class="px-3 py-2"><p class="truncate text-sm font-semibold">{user()?.last_name} {user()?.first_name}</p><p class="truncate text-xs text-muted">{user()?.email}</p></div>
          <DropdownMenu.Separator class="my-1 border-border" />
          <MenuLink href="/me" icon="user">Личный кабинет</MenuLink>
          <DropdownMenu.Item onSelect={() => nav("/me?tab=notifications")} class="flex min-h-tap cursor-pointer items-center gap-2 rounded-xl px-3 text-sm text-fg outline-none data-[highlighted]:bg-surface-2">
            <Icon name="bell" size={16} />Уведомления
            <Show when={unread() > 0}><span class="ml-auto rounded-full bg-accent px-2 text-xs font-semibold text-accent-fg">{unread() > 99 ? "99+" : unread()}</span></Show>
          </DropdownMenu.Item>
          <Show when={isOrganizerOnly()}><MenuLink href="/organizer" icon="flag">Кабинет организатора</MenuLink></Show>
          <Show when={isAdminOnly()}><MenuLink href="/admin" icon="shield">Модерация</MenuLink></Show>

          <Show when={others().length > 0}>
            <DropdownMenu.Separator class="my-1 border-border" />
            <p class="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Сменить аккаунт</p>
            <For each={others()}>
              {(a) => (
                <DropdownMenu.Item onSelect={() => void handleSwitch(a)} aria-busy={switching() === a.id ? "true" : undefined}
                  class="flex min-h-tap cursor-pointer items-center gap-2 rounded-xl px-3 py-1.5 text-sm text-fg outline-none data-[highlighted]:bg-surface-2">
                  <span class="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 text-[11px] font-bold uppercase">
                    <Show when={a.avatar_url} fallback={`${a.first_name[0] ?? ""}${a.last_name[0] ?? ""}`}><img src={a.avatar_url!} alt="" class="h-full w-full object-cover" /></Show>
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-medium">{a.last_name} {a.first_name}</span>
                    <span class="block truncate text-xs text-muted">{a.email} · {ROLE_LABEL[a.role] ?? a.role}</span>
                  </span>
                </DropdownMenu.Item>
              )}
            </For>
          </Show>
          <DropdownMenu.Item onSelect={() => setAddOpen(true)}
            class="flex min-h-tap cursor-pointer items-center gap-2 rounded-xl px-3 text-sm text-accent outline-none data-[highlighted]:bg-surface-2">
            <Icon name="plus" size={16} />Добавить аккаунт
          </DropdownMenu.Item>

          <DropdownMenu.Separator class="my-1 border-border" />
          <DropdownMenu.Item class="flex min-h-tap cursor-pointer items-center gap-2 rounded-xl px-3 text-sm text-fg outline-none data-[highlighted]:bg-surface-2" onSelect={() => void logout()}>
            <Icon name="log-out" size={16} />Выйти
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
      <AddAccountDialog open={addOpen()} onOpenChange={setAddOpen} onAdded={refreshAccounts} />
    </DropdownMenu>
  );
}

function MenuLink(props: { href: string; icon: IconName; children: string }) {
  const nav = useNavigate();
  return (
    <DropdownMenu.Item onSelect={() => nav(props.href)}
      class="flex min-h-tap cursor-pointer items-center gap-2 rounded-xl px-3 text-sm text-fg outline-none data-[highlighted]:bg-surface-2">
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

/** Кнопка уведомлений в шапке: цифра над колокольчиком, доступное имя включает количество. */
function InboxButton() {
  const loc = useLocation();
  const unread = useUnreadInbox();
  return (
    <A href="/me?tab=notifications" aria-label={unread() > 0 ? `Уведомления, непрочитанных: ${unread()}` : "Уведомления"}
      aria-current={loc.search.includes("tab=notifications") ? "page" : undefined}
      class="relative inline-flex h-11 w-11 items-center justify-center rounded-full text-fg hover:bg-surface-2 no-underline hover:no-underline">
      <Icon name="bell" size={20} />
      <Show when={unread() > 0}>
        <span aria-hidden="true" class="absolute right-1 top-1 min-w-[18px] rounded-full bg-accent px-1 text-center text-[11px] font-bold leading-[18px] text-accent-fg">{unread() > 99 ? "99+" : unread()}</span>
      </Show>
    </A>
  );
}

function BottomNav() {
  const loc = useLocation();
  const items = (): NavItem[] => [
    NAV[0]!, NAV[1]!,
    ...(isOrganizerOnly() ? [NAV[2]!] : []),
    ...(isAdminOnly() ? [NAV[3]!] : []),
    ...(isAuthed() ? [{ href: "/me", label: "Кабинет", icon: "user" as IconName }] : [{ href: "/auth/login", label: "Войти", icon: "log-out" as IconName }]),
  ];
  const active = (i: NavItem) => (i.end ? loc.pathname === i.href : loc.pathname.startsWith(i.href));
  return (
    <nav aria-label="Основная навигация" class="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-bg/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 md:hidden">
      <ul class="mx-auto flex max-w-xl px-2">
        <For each={items()}>
          {(i) => (
            <li class="flex-1">
              <A href={i.href} onMouseEnter={() => preloadRoute(i.href)} onFocus={() => preloadRoute(i.href)} aria-current={active(i) ? "page" : undefined}
                class={cn("group flex min-h-[60px] flex-col items-center justify-center gap-1 text-[11px] font-semibold no-underline hover:no-underline", active(i) ? "text-fg" : "text-muted")}>
                {/* «таблетка» под иконкой активного раздела — заметнее, чем просто цвет текста */}
                <span class={cn("flex h-7 w-14 items-center justify-center rounded-full transition-colors", active(i) ? "bg-accent-soft text-accent" : "group-hover:bg-surface-2")}><Icon name={i.icon} size={20} /></span>{i.label}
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
  const isRouting = useIsRouting();
  // Полоса прогресса появляется только если переход действительно затянулся (медленная сеть),
  // иначе мгновенные переходы мигали бы индикатором.
  const [slow, setSlow] = createSignal(false);
  createEffect(() => {
    if (!isRouting()) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), 120);
    onCleanup(() => clearTimeout(t));
  });
  return (
    <div class="flex min-h-screen flex-col">
      <a href="#main" class="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[70] focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:font-semibold focus:text-accent-fg">Перейти к содержимому</a>
      <Show when={!immersive()}>
        <header class="sticky top-0 z-40 border-b border-border/60 bg-bg/80 backdrop-blur-xl backdrop-saturate-150">
          {/* relative — якорь полосы прогресса */}
          <div class="relative mx-auto flex h-[var(--header-h)] max-w-7xl items-center gap-3 px-4">
            <Logo />
            <nav aria-label="Разделы" class="ml-4 hidden items-center gap-0.5 rounded-full border border-border/70 bg-surface/70 p-1 md:flex lg:ml-8">
              <For each={NAV}>
                {(i) => (
                  <Show when={!i.show || i.show()}>
                    <A href={i.href} end={i.end} class={navLink} activeClass="!bg-fg !text-bg" onMouseEnter={() => preloadRoute(i.href)} onFocus={() => preloadRoute(i.href)}>
                      <Icon name={i.icon} size={16} />{i.label}
                    </A>
                  </Show>
                )}
              </For>
            </nav>
            <div class="ml-auto flex items-center gap-1">
              <Show when={isOrganizerOnly()}>
                <ButtonLink href="/organizer/events/new" variant="primary" size="sm" icon="plus" class="mr-1 hidden lg:inline-flex">Создать событие</ButtonLink>
              </Show>
              <ThemeMenu />
              <Show when={isAuthed()} fallback={
                <div class="hidden items-center gap-2 sm:flex">
                  <ButtonLink href="/auth/login" variant="ghost">Войти</ButtonLink>
                  <ButtonLink href="/auth/register" variant="primary">Регистрация</ButtonLink>
                </div>}>
                <InboxButton />
                <UserMenu />
              </Show>
            </div>
          </div>
          {/* Полоса прогресса: появляется только на затянувшихся переходах, лежит под кнопками шапки */}
          <Show when={slow()}>
            <div class="route-progress" role="status" aria-label="Загрузка страницы" />
          </Show>
        </header>
        <OfflineBanner />
        <VerifyBanner />
      </Show>
      {/* tabindex="-1" — цель ссылки «Перейти к содержимому» и программного фокуса после перехода.
          Рамка :focus-visible из index.css остаётся: её user agents показывают на tabindex="-1"
          только при навигации с клавиатуры, а при клике мышью она не появляется. */}
      <main id="main" tabindex="-1" class={cn("relative flex-1", !immersive() && "pb-20 md:pb-0")}>
        <div class="page-slot" aria-busy={isRouting() ? "true" : undefined}>
          <ErrorBoundary fallback={(err, reset) => <div class="mx-auto max-w-2xl px-4 py-12"><ErrorState error={err} onRetry={reset} /></div>}>
            <Suspense fallback={<PageFallback />}>{props.children}</Suspense>
          </ErrorBoundary>
        </div>
      </main>
      <Show when={!immersive()}>
        <footer class="mt-10 hidden border-t border-border/60 md:block">
          <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-muted">
            <div class="flex items-center gap-3">
              <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent"><Icon name="bike" size={18} /></span>
              <span>© 43Колеса · календарь велособытий Кировской области</span>
            </div>
            <nav aria-label="Ссылки подвала" class="flex flex-wrap gap-x-5 gap-y-2">
              <A href="/" class="text-muted hover:text-fg">Календарь</A>
              <A href="/archive" class="text-muted hover:text-fg">Архив и результаты</A>
              <Show when={!isAuthed()}><A href="/auth/register" class="text-muted hover:text-fg">Стать участником</A></Show>
              <Show when={isAuthed() && user()?.role === "athlete"}><A href="/me?tab=profile" class="text-muted hover:text-fg">Стать организатором</A></Show>
            </nav>
            <p class="w-full text-xs">Картографические данные © участники OpenStreetMap · погода — Open-Meteo</p>
          </div>
        </footer>
        <BottomNav />
      </Show>
      <Show when={isAuthed()}><LiveNotifications /></Show>
      <ToastRegion />
    </div>
  );
};
