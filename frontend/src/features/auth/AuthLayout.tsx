import type { JSX, ParentComponent } from "solid-js";
import { Show } from "solid-js";
import { Alert } from "../../shared/ui/display";
import type { IconName } from "../../shared/ui/icon";
import { cn } from "../../shared/ui/cn";

/**
 * Экран входа и регистрации v3: одна колонка формы, без рекламной панели с иконками-плитками.
 * На десктопе справа — короткий список того, что даёт аккаунт, простым текстом с линейкой сверху.
 * auth-screen: на программной клавиатуре узкий экран прокручивается к полям.
 */
const BENEFITS = [
  "Запись на старт и стартовый номер в кабинете",
  "Уведомления о переносе старта и изменении маршрута",
  "Протоколы и личная статистика сезона",
];

export const AuthLayout: ParentComponent<{ title: string; subtitle?: string; icon?: IconName; footer?: JSX.Element; error?: string | null; wide?: boolean }> = (props) => (
  <div class="auth-screen mx-auto grid w-full max-w-5xl gap-10 px-4 py-8 md:py-14 lg:grid-cols-[minmax(0,1fr)_18rem]">
    <div class={cn("w-full", props.wide ? "max-w-xl" : "max-w-md")}>
      <div class="mb-6 flex flex-col gap-2 border-b border-fg pb-4">
        <h1>{props.title}</h1>
        <Show when={props.subtitle}><p class="text-[0.9375rem] text-muted">{props.subtitle}</p></Show>
      </div>
      <Show when={props.error}><Alert tone="danger" class="mb-4">{props.error}</Alert></Show>
      {props.children}
      <Show when={props.footer}><div class="mt-6 border-t border-border pt-4 text-sm text-muted">{props.footer}</div></Show>
    </div>
    <aside aria-label="Что даёт аккаунт" class="hidden lg:block">
      <p class="border-t-2 border-fg pt-2 text-sm font-semibold">Аккаунт участника</p>
      <ul class="mt-3 flex flex-col gap-2.5 text-sm text-muted">
        {BENEFITS.map((b) => <li class="border-t border-border pt-2.5">{b}</li>)}
      </ul>
    </aside>
  </div>
);
