import type { Component, JSX } from "solid-js";
import { Show, splitProps } from "solid-js";
import { A } from "@solidjs/router";
import { cn } from "./cn";
import { Icon, type IconName } from "./icon";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

// v2: «таблетки», полужирный текст, лёгкое нажатие (scale) — кнопка ощущается кнопкой и на телефоне
const base =
  "inline-flex select-none items-center justify-center gap-2 rounded-full font-semibold tracking-[-0.005em] " +
  "transition-[background-color,border-color,color,transform,box-shadow] duration-150 active:scale-[0.98] " +
  "disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 aria-busy:cursor-progress";
const variants: Record<Variant, string> = {
  primary: "bg-accent text-accent-fg shadow-[0_1px_0_rgb(255_255_255/0.15)_inset,0_6px_16px_-6px_rgb(var(--accent)/0.6)] hover:bg-accent/90",
  secondary: "border border-border-strong/70 bg-surface text-fg hover:border-border-strong hover:bg-surface-2",
  ghost: "text-fg hover:bg-surface-2",
  danger: "bg-danger text-danger-fg hover:bg-danger/90",
};
const sizes: Record<Size, string> = {
  sm: "min-h-tap px-3.5 text-sm md:min-h-9",   // на телефоне 44px, с указателя (md) — компактнее
  md: "min-h-tap px-5 text-sm",
  lg: "min-h-12 px-7 text-base",
};

export const buttonClass = (variant: Variant = "primary", size: Size = "md", extra?: string): string => cn(base, variants[variant], sizes[size], extra);

export function Spinner(props: { size?: number; class?: string }) {
  return (
    <svg class={cn("animate-spin", props.class)} width={props.size ?? 16} height={props.size ?? 16} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-opacity="0.25" stroke-width="4" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" stroke-width="4" stroke-linecap="round" />
    </svg>
  );
}

export interface ButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: IconName;
  fullWidth?: boolean;
}

export const Button: Component<ButtonProps> = (props) => {
  const [l, rest] = splitProps(props, ["variant", "size", "loading", "icon", "fullWidth", "class", "children", "disabled", "type", "ref"]);
  // Кнопка только с иконкой (children нет) обязана иметь aria-label: подпись задаёт вызывающий код
  // («Удалить точку», «Закрыть»). Без неё скринридер скажет только «кнопка» — ловим в dev.
  const iconOnly = () => l.icon !== undefined && l.children === undefined;
  return (
    <button
      ref={(el: HTMLButtonElement) => {
        if (typeof l.ref === "function") l.ref(el);
        if (import.meta.env.DEV && iconOnly() && !rest["aria-label"]) console.error("Button: кнопка только с иконкой без aria-label", el);
      }}
      type={l.type ?? "button"} class={buttonClass(l.variant, l.size, cn(l.fullWidth && "w-full", l.class))}
      disabled={l.disabled || l.loading} aria-busy={l.loading ? "true" : undefined} {...rest}
    >
      <Show when={l.loading} fallback={l.icon && <Icon name={l.icon} size={18} />}>
        <Spinner />
      </Show>
      {l.children}
    </button>
  );
};

export interface IconButtonProps extends Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  icon: IconName;
  /** Обязательная подпись (доступное имя кнопки без текста) */
  label: string;
  variant?: Variant;
  pressed?: boolean;
  size?: number;
}

export const IconButton: Component<IconButtonProps> = (props) => {
  const [l, rest] = splitProps(props, ["icon", "label", "variant", "pressed", "size", "class", "type"]);
  return (
    <button
      type={l.type ?? "button"} aria-label={l.label} title={l.label} aria-pressed={l.pressed}
      class={cn(base, variants[l.variant ?? "ghost"], "h-11 w-11 min-h-tap min-w-tap rounded-full p-0", l.class)} {...rest}
    >
      <Icon name={l.icon} size={l.size ?? 20} />
    </button>
  );
};

export interface ButtonLinkProps {
  href: string;
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  class?: string;
  external?: boolean;
  children: JSX.Element;
  fullWidth?: boolean;
  "aria-label"?: string;
}

/** Ссылка, выглядящая как кнопка (навигация — это <a>, а не <button>) */
export const ButtonLink: Component<ButtonLinkProps> = (props) => {
  const cls = () => cn(buttonClass(props.variant ?? "secondary", props.size, props.class), "no-underline hover:no-underline", props.fullWidth && "w-full");
  const content = () => (<>{props.icon && <Icon name={props.icon} size={18} />}{props.children}</>);
  return (
    <Show when={props.external} fallback={<A href={props.href} class={cls()} aria-label={props["aria-label"]}>{content()}</A>}>
      <a href={props.href} class={cls()} target="_blank" rel="noopener noreferrer" aria-label={props["aria-label"]}>{content()}</a>
    </Show>
  );
};
