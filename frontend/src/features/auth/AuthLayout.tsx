import type { JSX, ParentComponent } from "solid-js";
import { Show } from "solid-js";
import { Card, Alert } from "../../shared/ui/display";
import { Icon, type IconName } from "../../shared/ui/icon";

export const AuthLayout: ParentComponent<{ title: string; subtitle?: string; icon?: IconName; footer?: JSX.Element; error?: string | null; wide?: boolean }> = (props) => (
  /* auth-screen: на программной клавиатуре узкий экран прокручивается к полям, а заголовок не «съедает» первую половину */
  <div class="auth-screen mx-auto flex w-full justify-center px-4 py-8 md:py-14">
    <div class={props.wide ? "w-full max-w-xl" : "w-full max-w-md"}>
      <div class="mb-5 flex flex-col items-center gap-2 text-center md:mb-6">
        <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Icon name={props.icon ?? "user"} size={26} /></span>
        <h1>{props.title}</h1>
        <Show when={props.subtitle}><p class="text-sm text-muted">{props.subtitle}</p></Show>
      </div>
      <Card>
        <Show when={props.error}><Alert tone="danger" class="mb-4">{props.error}</Alert></Show>
        {props.children}
      </Card>
      <Show when={props.footer}><div class="mt-4 text-center text-sm text-muted">{props.footer}</div></Show>
    </div>
  </div>
);
