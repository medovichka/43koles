import { A, useNavigate, useSearchParams } from "@solidjs/router";
import * as v from "valibot";
import { AuthLayout } from "../../features/auth/AuthLayout";
import { usePageTitle } from "../../app/title";
import { login } from "../../shared/api/session";
import { applyApiError, createFormState, emailRule, focusFirstInvalid, validate } from "../../shared/lib/forms";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/fields";

const schema = v.object({ email: emailRule, password: v.pipe(v.string(), v.nonEmpty("Введите пароль")) });

export const safeNext = (raw: string | string[] | undefined): string => {
  const n = Array.isArray(raw) ? raw[0] : raw;
  return n && n.startsWith("/") && !n.startsWith("//") ? n : "/me";   // только внутренние пути (защита от open redirect)
};

export default function LoginPage() {
  usePageTitle("Вход");
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const form = createFormState({ email: "", password: "" });

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    form.setFormError(null);
    const r = validate(schema, form.values);
    if (!r.ok) {
      form.setErrors(r.errors);
      queueMicrotask(() => focusFirstInvalid());   // фокус на первое поле с ошибкой
      return;
    }
    form.setSubmitting(true);
    try {
      await login(r.value.email, r.value.password);
      navigate(safeNext(sp.next), { replace: true });
    } catch (err) {
      applyApiError(form, err);
    } finally {
      form.setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Вход" subtitle="Войдите, чтобы записываться на старты и вести календарь" icon="log-out" error={form.formError()}
      footer={<>Нет аккаунта? <A href="/auth/register">Зарегистрируйтесь</A></>}>
      <form class="flex flex-col gap-4" onSubmit={submit} novalidate>
        <TextField label="E-mail" type="email" autocomplete="email" inputmode="email" required value={form.values.email} error={form.error("email")} onInput={(x) => form.set("email", x)} />
        <TextField label="Пароль" type="password" autocomplete="current-password" required value={form.values.password} error={form.error("password")} onInput={(x) => form.set("password", x)} />
        <Button type="submit" fullWidth size="lg" loading={form.submitting()}>Войти</Button>
        <A href="/auth/forgot-password" class="text-center text-sm">Забыли пароль?</A>
      </form>
    </AuthLayout>
  );
}
