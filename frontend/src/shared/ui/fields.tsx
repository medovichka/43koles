import type { Component, JSX } from "solid-js";
import { For, Show, createUniqueId, splitProps } from "solid-js";
import { cn } from "./cn";
import { Icon } from "./icon";

export const inputClass =
  "block w-full min-h-tap rounded-xl border border-border-strong bg-surface px-3 py-2 text-base text-fg placeholder:text-muted " +
  "transition-colors hover:border-accent/60 focus-visible:border-accent disabled:cursor-not-allowed disabled:opacity-50 " +
  "aria-[invalid=true]:border-danger";

export interface FieldShellProps {
  label: JSX.Element;
  hint?: string;
  error?: string | undefined;
  required?: boolean;
  class?: string;
  /** (id поля, id описания) → элемент управления */
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => JSX.Element;
  hideLabel?: boolean;
}

/** Обёртка поля: label, подсказка, ошибка; связывает их через for / aria-describedby / aria-invalid. */
export function FieldShell(props: FieldShellProps) {
  const id = createUniqueId();
  const descId = `${id}-desc`;
  const errId = `${id}-err`;
  const describedBy = () => [props.hint ? descId : "", props.error ? errId : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div class={cn("flex flex-col gap-1.5", props.class)}>
      <label for={id} class={cn("text-sm font-medium text-fg", props.hideLabel && "visually-hidden")}>
        {props.label}
        <Show when={props.required}><span class="ml-0.5 text-danger" aria-hidden="true">*</span></Show>
      </label>
      {props.children({ id, describedBy: describedBy(), invalid: !!props.error })}
      <Show when={props.hint}><p id={descId} class="text-xs text-muted">{props.hint}</p></Show>
      <Show when={props.error}>
        <p id={errId} role="alert" class="flex items-center gap-1 text-sm text-danger"><Icon name="alert" size={14} />{props.error}</p>
      </Show>
    </div>
  );
}

interface BaseFieldProps {
  label: JSX.Element;
  hint?: string;
  error?: string | undefined;
  required?: boolean;
  class?: string;
  hideLabel?: boolean;
}

export interface TextFieldProps extends BaseFieldProps {
  value: string;
  onInput: (value: string) => void;
  type?: "text" | "email" | "password" | "search" | "url" | "tel" | "number" | "date" | "datetime-local";
  placeholder?: string;
  autocomplete?: string;
  inputmode?: JSX.HTMLAttributes<HTMLInputElement>["inputmode"];
  name?: string;
  maxLength?: number;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  disabled?: boolean;
  readOnly?: boolean;
  onBlur?: () => void;
  ref?: (el: HTMLInputElement) => void;
}

export const TextField: Component<TextFieldProps> = (props) => (
  <FieldShell label={props.label} hint={props.hint} error={props.error} required={props.required} class={props.class} hideLabel={props.hideLabel}>
    {(a) => (
      <input
        id={a.id} ref={props.ref} name={props.name} type={props.type ?? "text"} value={props.value} placeholder={props.placeholder}
        autocomplete={props.autocomplete} inputmode={props.inputmode} maxLength={props.maxLength} min={props.min} max={props.max}
        step={props.step} disabled={props.disabled} readOnly={props.readOnly} required={props.required}
        aria-invalid={a.invalid ? "true" : undefined} aria-describedby={a.describedBy} class={inputClass}
        onInput={(e) => props.onInput(e.currentTarget.value)} onBlur={() => props.onBlur?.()}
      />
    )}
  </FieldShell>
);

export interface TextAreaProps extends BaseFieldProps {
  value: string;
  onInput: (value: string) => void;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  name?: string;
  disabled?: boolean;
  mono?: boolean;
}

export const TextArea: Component<TextAreaProps> = (props) => (
  <FieldShell label={props.label} hint={props.hint} error={props.error} required={props.required} class={props.class} hideLabel={props.hideLabel}>
    {(a) => (
      <>
        <textarea
          id={a.id} name={props.name} rows={props.rows ?? 4} maxLength={props.maxLength} placeholder={props.placeholder} disabled={props.disabled}
          aria-invalid={a.invalid ? "true" : undefined} aria-describedby={a.describedBy} value={props.value}
          class={cn(inputClass, "resize-y", props.mono && "font-mono text-sm")} onInput={(e) => props.onInput(e.currentTarget.value)}
        />
        <Show when={props.maxLength}>
          <p class="text-right text-xs text-muted" aria-hidden="true">{props.value.length} / {props.maxLength}</p>
        </Show>
      </>
    )}
  </FieldShell>
);

export interface Option<V extends string = string> { value: V; label: string; disabled?: boolean }
export interface SelectFieldProps<V extends string = string> extends BaseFieldProps {
  value: V;
  options: ReadonlyArray<Option<V>>;
  onChange: (value: V) => void;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
}

/** Нативный <select>: доступен «из коробки» (клавиатура, скринридеры, мобильные пикеры). */
export function SelectField<V extends string = string>(props: SelectFieldProps<V>) {
  return (
    <FieldShell label={props.label} hint={props.hint} error={props.error} required={props.required} class={props.class} hideLabel={props.hideLabel}>
      {(a) => (
        <div class="relative">
          <select
            id={a.id} name={props.name} disabled={props.disabled} aria-invalid={a.invalid ? "true" : undefined} aria-describedby={a.describedBy}
            class={cn(inputClass, "appearance-none pr-10")} value={props.value} onChange={(e) => props.onChange(e.currentTarget.value as V)}
          >
            <Show when={props.placeholder}><option value="" disabled selected={props.value === ""}>{props.placeholder}</option></Show>
            <For each={props.options}>{(o) => <option value={o.value} disabled={o.disabled} selected={o.value === props.value}>{o.label}</option>}</For>
          </select>
          <Icon name="chevron-down" size={18} class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
        </div>
      )}
    </FieldShell>
  );
}

export interface CheckboxProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: JSX.Element;
  hint?: string;
  error?: string | undefined;
  disabled?: boolean;
  class?: string;
  name?: string;
}

export const Checkbox: Component<CheckboxProps> = (props) => {
  const id = createUniqueId();
  return (
    <div class={cn("flex flex-col gap-1", props.class)}>
      <label for={id} class="flex min-h-tap cursor-pointer items-start gap-3 py-1 text-sm">
        <input
          id={id} type="checkbox" name={props.name} checked={props.checked} disabled={props.disabled} aria-invalid={props.error ? "true" : undefined}
          class="mt-0.5 h-5 w-5 shrink-0 rounded border-border-strong accent-[rgb(var(--accent))]" onChange={(e) => props.onChange(e.currentTarget.checked)}
        />
        <span class="text-fg">{props.label}<Show when={props.hint}><span class="mt-0.5 block text-xs text-muted">{props.hint}</span></Show></span>
      </label>
      <Show when={props.error}><p role="alert" class="ml-8 text-sm text-danger">{props.error}</p></Show>
    </div>
  );
};

export interface SwitchProps { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; class?: string }

export const Switch: Component<SwitchProps> = (props) => (
  <button
    type="button" role="switch" aria-checked={props.checked} aria-label={props.label} disabled={props.disabled}
    class={cn("relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 min-h-0",
      props.checked ? "border-accent bg-accent" : "border-border-strong bg-surface-2", props.class)}
    onClick={() => props.onChange(!props.checked)}
  >
    <span class={cn("inline-block h-5 w-5 rounded-full bg-fg transition-transform", props.checked ? "translate-x-6 bg-accent-fg" : "translate-x-1")} />
  </button>
);

export interface SegmentedProps<V extends string> {
  value: V;
  options: ReadonlyArray<{ value: V; label: string; icon?: JSX.Element }>;
  onChange: (v: V) => void;
  label: string;
  class?: string;
}

/** Переключатель режима (radiogroup): стрелки ←/→ меняют значение. */
export function Segmented<V extends string>(props: SegmentedProps<V>) {
  const move = (dir: 1 | -1) => {
    const opts = props.options;
    const i = opts.findIndex((o) => o.value === props.value);
    const next = opts[(i + dir + opts.length) % opts.length];
    if (next) props.onChange(next.value);
  };
  return (
    <div role="radiogroup" aria-label={props.label} class={cn("inline-flex rounded-xl border border-border-strong bg-surface p-1", props.class)}
      onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(1); } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(-1); } }}>
      <For each={props.options}>
        {(o) => (
          <button type="button" role="radio" aria-checked={props.value === o.value} tabindex={props.value === o.value ? 0 : -1}
            class={cn("inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors",
              props.value === o.value ? "bg-accent text-accent-fg" : "text-fg hover:bg-surface-2")}
            onClick={() => props.onChange(o.value)}>
            {o.icon}{o.label}
          </button>
        )}
      </For>
    </div>
  );
}

export interface DateRangeProps {
  from: string | undefined;
  to: string | undefined;
  onChange: (from: string | undefined, to: string | undefined) => void;
  labelFrom?: string;
  labelTo?: string;
}

export const DateRange: Component<DateRangeProps> = (props) => (
  <div class="grid grid-cols-2 gap-3">
    <TextField type="date" label={props.labelFrom ?? "С даты"} value={props.from ?? ""} max={props.to} onInput={(v) => props.onChange(v || undefined, props.to)} />
    <TextField type="date" label={props.labelTo ?? "По дату"} value={props.to ?? ""} min={props.from} onInput={(v) => props.onChange(props.from, v || undefined)} />
  </div>
);

export function NumberRange(props: { label: string; min: number | undefined; max: number | undefined; unit: string; onChange: (min: number | undefined, max: number | undefined) => void }) {
  const parse = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? undefined : Math.max(0, Number(s)));
  const [l, rest] = splitProps(props, ["label", "unit"]);
  void rest;
  return (
    <fieldset class="flex flex-col gap-1.5">
      <legend class="mb-1.5 text-sm font-medium text-fg">{l.label}, {l.unit}</legend>
      <div class="grid grid-cols-2 gap-3">
        <TextField type="number" inputmode="numeric" label="От" hideLabel placeholder="от" min={0} value={props.min?.toString() ?? ""} onInput={(v) => props.onChange(parse(v), props.max)} />
        <TextField type="number" inputmode="numeric" label="До" hideLabel placeholder="до" min={0} value={props.max?.toString() ?? ""} onInput={(v) => props.onChange(props.min, parse(v))} />
      </div>
    </fieldset>
  );
}
