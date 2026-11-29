import { For, Show } from "solid-js";
import { checkPassword } from "../../shared/lib/password";
import { cn } from "../../shared/ui/cn";

const TONE = ["bg-danger", "bg-danger", "bg-warning", "bg-success", "bg-success"];

export function PasswordStrength(props: { password: string; email?: string; names?: string[] }) {
  const check = () => checkPassword(props.password, { email: props.email, names: props.names });
  return (
    <Show when={props.password.length > 0}>
      <div class="flex flex-col gap-1.5" aria-live="polite">
        <div class="flex gap-1" aria-hidden="true">
          <For each={[1, 2, 3, 4]}>{(i) => <span class={cn("h-1.5 flex-1 rounded-full", check().score >= i ? TONE[check().score] : "bg-surface-2")} />}</For>
        </div>
        <p class="text-xs text-muted">Надёжность: <b class="text-fg">{check().label}</b></p>
        <Show when={check().problems.length}>
          <ul class="list-disc pl-5 text-xs text-danger">{<For each={check().problems}>{(p) => <li>{p}</li>}</For>}</ul>
        </Show>
      </div>
    </Show>
  );
}
