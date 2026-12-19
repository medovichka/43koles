import type { JSX, ParentComponent } from "solid-js";
import { Show } from "solid-js";
import { Card, Alert } from "../../shared/ui/display";
import { Icon, type IconName } from "../../shared/ui/icon";
import { cn } from "../../shared/ui/cn";

const BENEFITS: Array<{ icon: IconName; text: string }> = [
  { icon: "calendar", text: "Все старты области в одном календаре" },
  { icon: "check-circle", text: "Запись на старт в два касания и стартовый номер в кабинете" },
  { icon: "cloud", text: "Погода на время старта и профиль высот маршрута" },
  { icon: "trophy", text: "Протоколы и личная статистика сезона" },
];

/**
 * Экран входа/регистрации v2: на десктопе — две колонки (зачем аккаунт + форма), на телефоне — только форма.
 * auth-screen: на программной клавиатуре узкий экран прокручивается к полям, а заголовок не «съедает» первую половину.
 */
export const AuthLayout: ParentComponent<{ title: string; subtitle?: string; icon?: IconName; footer?: JSX.Element; error?: string | null; wide?: boolean }> = (props) => (
  <div class="auth-screen mx-auto grid w-full max-w-6xl gap-8 px-4 py-6 md:py-12 lg:grid-cols-2 lg:items-center">
    <aside aria-hidden="true" class="relative hidden overflow-hidden rounded-3xl border border-border/70 bg-surface p-10 lg:block">
      <div class="pointer-events-none absolute -left-16 -top-16 h-64 w-64 rounded-full bg-accent/25 blur-3xl" />
      <div class="pointer-events-none absolute -bottom-20 right-0 h-56 w-56 rounded-full bg-mtb/15 blur-3xl" />
      <p class="relative text-xs font-bold uppercase tracking-[0.14em] text-accent">43Колеса</p>
      <p class="relative mt-3 text-3xl font-extrabold leading-tight tracking-tight">Велосезон Кировской области — в одном месте</p>
      <ul class="relative mt-8 flex flex-col gap-4">
        {BENEFITS.map((b) => (
          <li class="flex items-center gap-3 text-sm font-medium">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"><Icon name={b.icon} size={20} /></span>{b.text}
          </li>
        ))}
      </ul>
    </aside>
    <div class={cn("mx-auto w-full", props.wide ? "max-w-xl" : "max-w-md")}>
      <div class="mb-6 flex flex-col items-center gap-3 text-center lg:items-start lg:text-left">
        <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Icon name={props.icon ?? "user"} size={26} /></span>
        <h1>{props.title}</h1>
        <Show when={props.subtitle}><p class="text-sm text-muted md:text-base">{props.subtitle}</p></Show>
      </div>
      <Card>
        <Show when={props.error}><Alert tone="danger" class="mb-4">{props.error}</Alert></Show>
        {props.children}
      </Card>
      <Show when={props.footer}><div class="mt-5 text-center text-sm text-muted lg:text-left">{props.footer}</div></Show>
    </div>
  </div>
);
