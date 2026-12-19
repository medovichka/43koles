import type { Component, JSX } from "solid-js";
import { For, Show, splitProps } from "solid-js";
import { cn } from "./cn";
import { Button } from "./button";
import { Icon, type IconName } from "./icon";

// ───────────── Chip (переключаемый фильтр) ─────────────
export interface ChipProps extends Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "onToggle"> {
  selected?: boolean;
  icon?: IconName;
  onToggle?: (selected: boolean) => void;
}
export const Chip: Component<ChipProps> = (props) => {
  const [l, rest] = splitProps(props, ["selected", "icon", "onToggle", "class", "children"]);
  return (
    <button
      type="button" aria-pressed={!!l.selected} onClick={() => l.onToggle?.(!l.selected)}
      class={cn("inline-flex min-h-tap items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-sm font-medium transition-colors md:min-h-8",
        l.selected ? "border-fg bg-fg text-bg" : "border-border-strong/50 bg-bg text-fg hover:border-border-strong", l.class)}
      {...rest}
    >
      <Show when={l.selected}><Icon name="check" size={14} /></Show>
      <Show when={!l.selected && l.icon}><Icon name={l.icon!} size={14} /></Show>
      {l.children}
    </button>
  );
};

// ───────────── Badge ─────────────
export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";
// v3: бейдж — только для статуса; без заливки-«пилюли», текст в цвете статуса + иконка (не только цвет)
const toneClass: Record<Tone, string> = {
  neutral: "text-muted", accent: "text-fg",
  success: "text-success", warning: "text-warning",
  danger: "text-danger",
};
export const Badge: Component<{ tone?: Tone; icon?: IconName; class?: string; children: JSX.Element }> = (props) => (
  <span class={cn("inline-flex items-center gap-1 whitespace-nowrap text-[0.8125rem] font-medium", toneClass[props.tone ?? "neutral"], props.class)}>
    <Show when={props.icon}><Icon name={props.icon!} size={14} /></Show>
    {props.children}
  </span>
);

// ───────────── Дисциплина: цвет + иконка + текст (не только цвет) ─────────────
const DISC: Record<string, { icon: IconName; text: string; border: string }> = {
  road: { icon: "road", text: "text-road", border: "bg-road" },
  mtb: { icon: "mountain", text: "text-mtb", border: "bg-mtb" },
  gravel: { icon: "layers", text: "text-gravel", border: "bg-gravel" },
};
export const disciplineText = (code: string): string => DISC[code]?.text ?? "text-accent";
export const disciplineIcon = (code: string): IconName => DISC[code]?.icon ?? "bike";
export const DisciplineBadge: Component<{ code: string; title: string; class?: string }> = (props) => {
  // Подпись фирменного вида: отрезок «трека» в цвете дисциплины + название (цвет — не единственный носитель)
  const d = () => DISC[props.code] ?? { icon: "bike" as IconName, text: "text-fg", border: "bg-fg" };
  return (
    <span class={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[0.8125rem] font-medium text-fg", props.class)}>
      <span aria-hidden="true" class={cn("h-[3px] w-4 rounded-full", d().border)} />{props.title}
    </span>
  );
};

// ───────────── Card, Skeleton, Progress ─────────────
export const Card: Component<JSX.HTMLAttributes<HTMLDivElement> & { padded?: boolean }> = (props) => {
  const [l, rest] = splitProps(props, ["class", "children", "padded"]);
  return <div class={cn("rounded-lg border border-border bg-bg", l.padded !== false && "p-4 md:p-5", l.class)} {...rest}>{l.children}</div>;
};

export const Skeleton: Component<{ class?: string; lines?: number }> = (props) => (
  <Show when={props.lines} fallback={<div class={cn("skeleton h-4 w-full", props.class)} aria-hidden="true" />}>
    <div class="flex flex-col gap-2" aria-hidden="true"><For each={Array.from({ length: props.lines! })}>{(_, i) => <div class={cn("skeleton h-4", i() === props.lines! - 1 ? "w-2/3" : "w-full", props.class)} />}</For></div>
  </Show>
);

export const ProgressBar: Component<{ value: number; max?: number; label: string; tone?: "accent" | "danger" | "warning" | "success"; class?: string }> = (props) => {
  const max = () => props.max ?? 100;
  const pct = () => Math.max(0, Math.min(100, (props.value / max()) * 100));
  const bar = { accent: "bg-accent", danger: "bg-danger", warning: "bg-warning", success: "bg-success" };
  return (
    <div role="progressbar" aria-label={props.label} aria-valuemin={0} aria-valuemax={max()} aria-valuenow={Math.round(props.value)} class={cn("h-1.5 w-full overflow-hidden rounded-sm bg-surface-2", props.class)}>
      {/* transform вместо width: полоса не перестраивает раскладку на каждом кадре */}
      <div class={cn("h-full w-full origin-left transition-transform duration-300", bar[props.tone ?? "accent"])} style={{ transform: `scaleX(${pct() / 100})` }} />
    </div>
  );
};

// ───────────── Пустое состояние / ошибка ─────────────
export const EmptyState: Component<{ icon?: IconName; title: string; description?: JSX.Element; action?: JSX.Element; class?: string }> = (props) => (
  <div class={cn("flex flex-col items-start gap-2 border-t border-border py-8", props.class)}>
    <Icon name={props.icon ?? "search"} size={22} class="text-muted" />
    <h3 class="text-base">{props.title}</h3>
    <Show when={props.description}><p class="max-w-md text-sm text-muted">{props.description}</p></Show>
    <Show when={props.action}><div class="mt-2">{props.action}</div></Show>
  </div>
);

export const ErrorState: Component<{ title?: string; error?: unknown; onRetry?: () => void; class?: string }> = (props) => {
  const message = () => (props.error instanceof Error ? props.error.message : "Не удалось загрузить данные.");
  return (
    <div role="alert" class={cn("flex flex-col items-start gap-2 border-t-2 border-danger py-8", props.class)}>
      <Icon name="alert" size={22} class="text-danger" />
      <h3 class="text-base">{props.title ?? "Не удалось загрузить"}</h3>
      <p class="max-w-md text-sm text-muted">{message()}</p>
      <Show when={props.onRetry}><div class="mt-2"><Button variant="secondary" icon="refresh" onClick={props.onRetry}>Повторить</Button></div></Show>
    </div>
  );
};

export const Alert: Component<{ tone?: "info" | "warning" | "danger" | "success"; title?: string; children: JSX.Element; class?: string }> = (props) => {
  const tone = () => props.tone ?? "info";
  const cls = { info: "border-border-strong bg-surface text-fg", warning: "border-warning bg-warning/5 text-fg", danger: "border-danger bg-danger/5 text-fg", success: "border-success bg-success/5 text-fg" };
  const icon: Record<string, IconName> = { info: "info", warning: "alert", danger: "x-circle", success: "check-circle" };
  const iconColor = { info: "text-muted", warning: "text-warning", danger: "text-danger", success: "text-success" };
  return (
    <div role={tone() === "danger" || tone() === "warning" ? "alert" : "status"} class={cn("flex gap-3 rounded-md border-l-[3px] px-3.5 py-3 text-sm", cls[tone()], props.class)}>
      <Icon name={icon[tone()]!} size={20} class={cn("mt-0.5", iconColor[tone()])} />
      <div><Show when={props.title}><p class="font-semibold">{props.title}</p></Show>{props.children}</div>
    </div>
  );
};

export const LoadMore: Component<{ hasMore: boolean; loading: boolean; onClick: () => void; label?: string }> = (props) => (
  <Show when={props.hasMore}>
    <div class="flex justify-center py-4"><Button variant="secondary" loading={props.loading} onClick={props.onClick}>{props.label ?? "Показать ещё"}</Button></div>
  </Show>
);

// ───────────── Подписи статусов и ролей ─────────────
/** Человекочитаемые подписи ролей пользователя и события (сырые коды API в UI не показываем). */
export const ROLE_LABEL: Record<"athlete" | "organizer" | "admin", string> = { athlete: "Участник", organizer: "Организатор", admin: "Администратор" };
export const EVENT_STATUS_LABEL: Record<"draft" | "pending_review" | "published" | "rejected" | "completed" | "cancelled", string> = {
  draft: "Черновик", pending_review: "На модерации", published: "Опубликовано", rejected: "Отклонено", completed: "Завершено", cancelled: "Отменено",
};
export const REG_STATUS_LABEL: Record<"pending" | "confirmed" | "waitlist" | "cancelled" | "rejected", string> = {
  pending: "На рассмотрении", confirmed: "Подтверждена", waitlist: "Лист ожидания", cancelled: "Отменена", rejected: "Отклонена",
};
export const COLLAB_ROLE_LABEL: Record<"co_organizer" | "timer", string> = { co_organizer: "Соорганизатор", timer: "Судья / хронометрист" };
