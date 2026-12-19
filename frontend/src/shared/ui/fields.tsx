import type { Component, JSX } from "solid-js";
import { For, Show, createUniqueId, splitProps } from "solid-js";
import { cn } from "./cn";
import { Icon } from "./icon";

/** Поле с невалидным значением (aria-invalid или нативный :user-invalid) — красная рамка (правило в index.css). */
export const inputClass =
  "block w-full min-h-tap rounded-xl border border-border-strong/80 bg-bg px-3.5 py-2 text-base text-fg placeholder:text-muted/80 " +
  "transition-[border-color,box-shadow] hover:border-border-strong focus-visible:border-accent focus-visible:outline-none " +
  "focus-visible:ring-4 focus-visible:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50 " +
  "aria-[invalid=true]:border-danger";

export interface FieldShellProps {
  label: JSX.Element;
  hint?: string;
  error?: string | undefined;
  required?: boolean;
  class?: string;
  /** (id поля, id описания, id текста ошибки, id подсказки) → элемент управления */
  children: (ids: { id: string; describedBy: string | undefined; errorId: string | undefined; hintId: string | undefined }) => JSX.Element;
  hideLabel?: boolean;
}

/**
 * Обёртка поля: label, подсказка, ошибка; `for` / `aria-describedby`.
 * Сообщение об ошибке живёт в одном месте — под полем; сам элемент управления сообщает о ней
 * через `errorProps` (aria-invalid + id текста в aria-describedby), а нативное несоблюдение ограничений
 * подсвечивается `:user-invalid` без скриптов. Значит, первая отрисовка (SSR, пустая форма) — уже верная.
 */
export function FieldShell(props: FieldShellProps) {
  const id = createUniqueId();
  const descId = `${id}-desc`;
  const errId = `${id}-err`;
  return (
    <div class={cn("flex flex-col gap-1.5", props.class)}>
      <label for={id} class={cn("text-sm font-semibold text-fg", props.hideLabel && "visually-hidden")}>
        {props.label}
        <Show when={props.required}><span class="ml-0.5 text-danger" aria-hidden="true">*</span></Show>
      </label>
      {props.children({
        id,
        describedBy: [props.hint ? descId : "", props.error ? errId : ""].filter(Boolean).join(" ") || undefined,
        errorId: props.error ? errId : undefined,
        hintId: props.hint ? descId : undefined,
      })}
      {/* fallback обязателен: <Show> без fallback пересоздаёт дочерний узел при каждом переключении условия,
          а вместе с ним — и поле ввода (фокус пропадает после первой буквы). */}
      <Show when={props.hint} fallback={null}><p id={descId} class="text-xs text-muted">{props.hint}</p></Show>
      <Show when={props.error} fallback={null}>
        <p id={errId} class="flex items-center gap-1 text-sm text-danger"><Icon name="alert" size={14} />{props.error}</p>
      </Show>
    </div>
  );
}

/**
 * Атрибуты состояния ошибки для элемента управления. `aria-describedby` собирается из подсказки (`hintId`)
 * и видимого текста ошибки (`errorId`) — обе части приходят из FieldShell, поэтому подсказка не теряется,
 * когда появляется ошибка. `aria-invalid="false"` ставится в явном виде: Firefox и Safari иначе
 * объявляют пустое обязательное поле невалидным ещё до взаимодействия (гайд accessible-error-announcement).
 * `data-error` + `data-observed` — для аннонсера ошибок (shared/lib/formFeedback.ts).
 */
export function errorProps(error: string | undefined, errorId: string | undefined, hintId?: string) {
  const describedBy = [hintId, error ? errorId : undefined].filter(Boolean).join(" ") || undefined;
  // Ключи DOM-атрибутов, а не идентификаторов: Solid доносит их в элемент только так —
  // «aria-invalid»/«data-error» в объекте попали бы в data-custom последним атрибутом.
  return {
    "aria-invalid": error ? ("true" as const) : ("false" as const),
    "aria-describedby": describedBy,
    "data-error": error ? errorId : undefined,
  };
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
  minLength?: number;
  pattern?: string;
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
        autocomplete={props.autocomplete} inputmode={props.inputmode} maxLength={props.maxLength} minLength={props.minLength}
        pattern={props.pattern} min={props.min} max={props.max}
        step={props.step} disabled={props.disabled} readOnly={props.readOnly} required={props.required}
        class={cn(inputClass, props.class)} {...errorProps(props.error, a.errorId, a.hintId)}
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
          value={props.value} required={props.required} {...errorProps(props.error, a.errorId, a.hintId)}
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
            id={a.id} name={props.name} disabled={props.disabled} {...errorProps(props.error, a.errorId, a.hintId)}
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
  /** Доступ к элементу: фокус на ошибку после неудачной отправки формы */
  ref?: (el: HTMLInputElement) => void;
}

export const Checkbox: Component<CheckboxProps> = (props) => {
  const id = createUniqueId();
  const errId = `${id}-err`;
  return (
    <div class={cn("flex flex-col gap-1", props.class)}>
      <label for={id} class="flex min-h-tap cursor-pointer items-start gap-3 py-1 text-sm">
        <input
          id={id} type="checkbox" name={props.name} checked={props.checked} disabled={props.disabled}
          ref={(el) => { el.setCustomValidity(props.error ?? ""); props.ref?.(el); }}
          {...errorProps(props.error, errId, props.hint ? `${id}-hint` : undefined)}
          class="mt-0.5 h-5 w-5 shrink-0 rounded border-border-strong accent-[rgb(var(--accent))]" onChange={(e) => props.onChange(e.currentTarget.checked)}
        />
        <span class="text-fg">{props.label}<Show when={props.hint}><span id={`${id}-hint`} class="mt-0.5 block text-xs text-muted">{props.hint}</span></Show></span>
      </label>
      <Show when={props.error}><p id={errId} class="ml-8 flex items-center gap-1 text-sm text-danger"><Icon name="alert" size={14} />{props.error}</p></Show>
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
  let group!: HTMLDivElement;
  /** Стрелки меняют выбор радиогруппы; фокус переводится на выбранную кнопку внутри той же группы. */
  const move = (dir: 1 | -1) => {
    const opts = props.options;
    const from = opts.findIndex((o) => o.value === props.value);
    const next = opts[(from + dir + opts.length) % opts.length];
    if (!next) return;
    props.onChange(next.value);
    globalThis.requestAnimationFrame?.(() => group.querySelectorAll<HTMLButtonElement>('[role="radio"]')[(from + dir + opts.length) % opts.length]?.focus());
  };
  return (
    <div ref={group} role="radiogroup" aria-label={props.label} class={cn("inline-flex rounded-xl border border-border-strong bg-surface p-1", props.class)}
      onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); move(1); } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); move(-1); } }}>
      <For each={props.options}>
        {(o) => (
          <button type="button" role="radio" aria-checked={props.value === o.value} tabindex={props.value === o.value ? 0 : -1}
            class={cn("inline-flex min-h-tap items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors md:min-h-[40px]",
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
    <TextField type="date" label={props.labelFrom ?? "Дата от"} value={props.from ?? ""} max={props.to} onInput={(v) => props.onChange(v || undefined, props.to)} />
    <TextField type="date" label={props.labelTo ?? "Дата до"} value={props.to ?? ""} min={props.from} onInput={(v) => props.onChange(props.from, v || undefined)} />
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
