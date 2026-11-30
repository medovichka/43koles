/** Формы: валидация Valibot → ошибки по полям; маппинг ошибок сервера (RFC 9457 `errors[]`) на поля. */
import * as v from "valibot";
import { createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { ApiError } from "../api/client";

export type FieldErrors = Record<string, string>;
export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: FieldErrors };

export function validate<TSchema extends v.GenericSchema>(schema: TSchema, data: unknown): ValidationResult<v.InferOutput<TSchema>> {
  const r = v.safeParse(schema, data);
  if (r.success) return { ok: true, value: r.output };
  const errors: FieldErrors = {};
  for (const issue of r.issues) {
    const key = issue.path?.map((p) => String(p.key)).join(".") || "_";
    errors[key] ??= issue.message;
  }
  return { ok: false, errors };
}

export function createFormState<T extends Record<string, unknown>>(initial: T) {
  const [values, setValues] = createStore<T>(initial);
  const [errors, setErrors] = createSignal<FieldErrors>({});
  const [formError, setFormError] = createSignal<string | null>(null);
  const [submitting, setSubmitting] = createSignal(false);
  const set = <K extends keyof T>(key: K, value: T[K]) => {
    (setValues as (k: keyof T, v: T[keyof T]) => void)(key, value);
    setErrors((e) => {
      if (!(key as string in e)) return e;
      const { [key as string]: _drop, ...rest } = e;
      return rest;
    });
  };
  return { values, set, errors, setErrors, error: (k: keyof T & string) => errors()[k], formError, setFormError, submitting, setSubmitting };
}

export type FormState<T extends Record<string, unknown>> = ReturnType<typeof createFormState<T>>;

/** Превращает ошибку сервера в ошибки полей/общую ошибку формы. Возвращает true, если ошибка разобрана. */
export function applyApiError<T extends Record<string, unknown>>(form: FormState<T>, err: unknown, fieldMap: Record<string, string> = {}): boolean {
  if (!(err instanceof ApiError)) { form.setFormError("Непредвиденная ошибка. Повторите попытку."); return false; }
  if (err.errors.length) {
    const mapped: FieldErrors = {};
    for (const e of err.errors) mapped[fieldMap[e.field] ?? e.field] = e.message;
    form.setErrors(mapped);
  }
  if (err.code === "email_already_exists") form.setErrors({ ...form.errors(), email: "Этот e-mail уже зарегистрирован" });
  const retry = typeof err.extra.retryAfter === "number" ? ` Повторите через ${err.extra.retryAfter} с.` : "";
  if (!err.errors.length || err.code !== "validation_error") form.setFormError(err.message + (err.code === "rate_limit_exceeded" ? retry : ""));
  return true;
}

export const required = (msg: string) => v.pipe(v.string(msg), v.trim(), v.nonEmpty(msg));
export const emailRule = v.pipe(v.string("Введите e-mail"), v.trim(), v.nonEmpty("Введите e-mail"), v.email("Некорректный e-mail"), v.maxLength(254, "Слишком длинный e-mail"));

const FOCUSABLE = "input, textarea, select, [contenteditable='true']";

/**
 * После неудачной отправки переводит фокус на первое невалидное поле формы — пользователь сразу видит, что исправить.
 * Для проверки берём `:invalid` (а не `:user-invalid`): нас интересует именно отказ формы при submit, включая
 * программные ошибки, выставленные через `setCustomValidity` (shared/ui/fields.tsx).
 * `scroll-margin-top: var(--header-h)` в базовых стилях удерживает поле из-под липкой шапки.
 */
export function focusFirstInvalid(root: ParentNode = document): boolean {
  const field = root.querySelector<HTMLElement>(FOCUSABLE + ":invalid");
  if (!field) return false;
  field.focus({ preventScroll: true });
  field.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return true;
}
