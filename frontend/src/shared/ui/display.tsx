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
      class={cn("inline-flex min-h-tap items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors md:min-h-9",
        l.selected ? "border-accent bg-accent-soft text-accent" : "border-border-strong bg-surface text-fg hover:bg-surface-2", l.class)}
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
const toneClass: Record<Tone, string> = {
  neutral: "border-border bg-surface-2 text-fg", accent: "border-accent/40 bg-accent-soft text-accent",
  success: "border-success/40 bg-success/10 text-success", warning: "border-warning/40 bg-warning/10 text-warning",
  danger: "border-danger/40 bg-danger/10 text-danger",
};
export const Badge: Component<{ tone?: Tone; icon?: IconName; class?: string; children: JSX.Element }> = (props) => (
  <span class={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium", toneClass[props.tone ?? "neutral"], props.class)}>
    <Show when={props.icon}><Icon name={props.icon!} size={12} /></Show>
    {props.children}
  </span>
);

// ───────────── Дисциплина: цвет + иконка + текст (не только цвет) ─────────────
const DISC: Record<string, { icon: IconName; text: string; border: string }> = {
  road: { icon: "road", text: "text-road", border: "border-road/50 bg-road/10" },
  mtb: { icon: "mountain", text: "text-mtb", border: "border-mtb/50 bg-mtb/10" },
  gravel: { icon: "layers", text: "text-gravel", border: "border-gravel/50 bg-gravel/10" },
};
export const disciplineText = (code: string): string => DISC[code]?.text ?? "text-accent";
export const disciplineIcon = (code: string): IconName => DISC[code]?.icon ?? "bike";
export const DisciplineBadge: Component<{ code: string; title: string; class?: string }> = (props) => {
  const d = () => DISC[props.code] ?? { icon: "bike" as IconName, text: "text-accent", border: "border-accent/50 bg-accent-soft" };
  return (
    <span class={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold", d().text, d().border, props.class)}>
      <Icon name={d().icon} size={12} />{props.title}
    </span>
  );
};

// ───────────── Card, Skeleton, Progress ─────────────
export const Card: Component<JSX.HTMLAttributes<HTMLDivElement> & { padded?: boolean }> = (props) => {
  const [l, rest] = splitProps(props, ["class", "children", "padded"]);
  return <div class={cn("rounded-xl border border-border bg-surface shadow-card", l.padded !== false && "p-4 md:p-5", l.class)} {...rest}>{l.children}</div>;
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
    <div role="progressbar" aria-label={props.label} aria-valuemin={0} aria-valuemax={max()} aria-valuenow={Math.round(props.value)} class={cn("h-2 w-full overflow-hidden rounded-full bg-surface-2", props.class)}>
      <div class={cn("h-full rounded-full transition-[width] duration-300", bar[props.tone ?? "accent"])} style={{ width: `${pct()}%` }} />
    </div>
  );
};

// ───────────── Пустое состояние / ошибка ─────────────
export const EmptyState: Component<{ icon?: IconName; title: string; description?: JSX.Element; action?: JSX.Element; class?: string }> = (props) => (
  <div class={cn("flex flex-col items-center gap-3 rounded-xl border border-dashed border-border-strong px-6 py-12 text-center", props.class)}>
    <span class="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-muted"><Icon name={props.icon ?? "search"} size={24} /></span>
    <h3>{props.title}</h3>
    <Show when={props.description}><p class="max-w-md text-sm text-muted">{props.description}</p></Show>
    {props.action}
  </div>
);

export const ErrorState: Component<{ title?: string; error?: unknown; onRetry?: () => void; class?: string }> = (props) => {
  const message = () => (props.error instanceof Error ? props.error.message : "Не удалось загрузить данные.");
  return (
    <div role="alert" class={cn("flex flex-col items-center gap-3 rounded-xl border border-danger/40 bg-danger/5 px-6 py-10 text-center", props.class)}>
      <Icon name="alert" size={28} class="text-danger" />
      <h3>{props.title ?? "Что-то пошло не так"}</h3>
      <p class="max-w-md text-sm text-muted">{message()}</p>
      <Show when={props.onRetry}><Button variant="secondary" icon="refresh" onClick={props.onRetry}>Повторить</Button></Show>
    </div>
  );
};

export const Alert: Component<{ tone?: "info" | "warning" | "danger" | "success"; title?: string; children: JSX.Element; class?: string }> = (props) => {
  const tone = () => props.tone ?? "info";
  const cls = { info: "border-accent/40 bg-accent-soft text-fg", warning: "border-warning/50 bg-warning/10 text-fg", danger: "border-danger/50 bg-danger/10 text-fg", success: "border-success/50 bg-success/10 text-fg" };
  const icon: Record<string, IconName> = { info: "info", warning: "alert", danger: "x-circle", success: "check-circle" };
  const iconColor = { info: "text-accent", warning: "text-warning", danger: "text-danger", success: "text-success" };
  return (
    <div role={tone() === "danger" || tone() === "warning" ? "alert" : "status"} class={cn("flex gap-3 rounded-xl border p-3 text-sm", cls[tone()], props.class)}>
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
