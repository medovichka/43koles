import { For, Show, createSignal, onCleanup } from "solid-js";
import { Portal } from "solid-js/web";
import { cn } from "./cn";
import { Icon, type IconName } from "./icon";

export type ToastTone = "success" | "error" | "info";
export interface ToastItem { id: number; tone: ToastTone; message: string; action?: { label: string; onClick: () => void } }

const [items, setItems] = createSignal<ToastItem[]>([]);
let seq = 0;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function dismiss(id: number): void {
  clearTimeout(timers.get(id));
  timers.delete(id);
  setItems((xs) => xs.filter((t) => t.id !== id));
}

function show(tone: ToastTone, message: string, opts: { action?: ToastItem["action"]; ms?: number } = {}): number {
  const id = ++seq;
  setItems((xs) => [...xs.slice(-3), { id, tone, message, action: opts.action }]);
  timers.set(id, setTimeout(() => dismiss(id), opts.ms ?? (tone === "error" ? 8000 : 5000)));
  return id;
}

/** Императивный API уведомлений: toast.success("Сохранено") */
export const toast = {
  success: (message: string, opts?: { action?: ToastItem["action"]; ms?: number }) => show("success", message, opts),
  error: (message: string, opts?: { action?: ToastItem["action"]; ms?: number }) => show("error", message, opts),
  info: (message: string, opts?: { action?: ToastItem["action"]; ms?: number }) => show("info", message, opts),
  dismiss,
};

const ICON: Record<ToastTone, IconName> = { success: "check-circle", error: "x-circle", info: "info" };
const TONE: Record<ToastTone, string> = { success: "border-success/50 text-success", error: "border-danger/60 text-danger", info: "border-accent/50 text-accent" };

/** Регион уведомлений: ошибки — assertive (role=alert), остальное — polite (role=status). Монтируется один раз в корне. */
export function ToastRegion() {
  onCleanup(() => { for (const t of timers.values()) clearTimeout(t); timers.clear(); });
  return (
    <Portal>
      <div class="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:items-end md:pb-4">
        <div aria-live="polite" aria-atomic="false" class="contents">
          <For each={items().filter((t) => t.tone !== "error")}>{(t) => <ToastView item={t} role="status" />}</For>
        </div>
        <div aria-live="assertive" aria-atomic="false" class="contents">
          <For each={items().filter((t) => t.tone === "error")}>{(t) => <ToastView item={t} role="alert" />}</For>
        </div>
      </div>
    </Portal>
  );
}

function ToastView(props: { item: ToastItem; role: "status" | "alert" }) {
  return (
    <div role={props.role} class={cn("pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-md border bg-bg px-4 py-3 shadow-pop animate-slide-up", TONE[props.item.tone])}>
      <Icon name={ICON[props.item.tone]} size={20} class="mt-0.5" />
      <p class="flex-1 text-sm text-fg">{props.item.message}</p>
      <Show when={props.item.action}>
        {(a) => <button type="button" class="min-h-11 rounded-md px-2 text-sm font-semibold text-fg underline underline-offset-2 hover:bg-surface-2 md:min-h-9" onClick={() => { a().onClick(); dismiss(props.item.id); }}>{a().label}</button>}
      </Show>
      <button type="button" aria-label="Закрыть уведомление" class="-mr-1 inline-flex h-11 w-11 items-center justify-center rounded-md text-muted hover:bg-surface-2 md:h-8 md:w-8" onClick={() => dismiss(props.item.id)}>
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}
