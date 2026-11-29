import { A } from "@solidjs/router";
import { Show, createSignal } from "solid-js";
import * as v from "valibot";
import { AuthLayout } from "../../features/auth/AuthLayout";
import { usePageTitle } from "../../app/title";
import { api } from "../../shared/api/session";
import { applyApiError, createFormState, emailRule, validate } from "../../shared/lib/forms";
import { Alert } from "../../shared/ui/display";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/fields";

export default function ForgotPasswordPage() {
  usePageTitle("Восстановление пароля");
  const form = createFormState({ email: "" });
  const [sent, setSent] = createSignal(false);

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    form.setFormError(null);
    const r = validate(v.object({ email: emailRule }), form.values);
    if (!r.ok) return form.setErrors(r.errors);
    form.setSubmitting(true);
    try {
      await api.post("/auth/password/forgot", { email: r.value.email }, { auth: false });
      setSent(true);                    // ответ одинаков для существующих и несуществующих адресов
    } catch (err) {
      applyApiError(form, err);
    } finally {
      form.setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Восстановление пароля" subtitle="Отправим ссылку для установки нового пароля" icon="lock" error={form.formError()} footer={<A href="/auth/login">← Вернуться ко входу</A>}>
      <Show when={!sent()} fallback={<Alert tone="success" title="Проверьте почту">Если аккаунт с адресом <b>{form.values.email}</b> существует, мы отправили на него письмо со ссылкой. Она действует 1 час.</Alert>}>
        <form class="flex flex-col gap-4" onSubmit={submit} novalidate>
          <TextField label="E-mail" type="email" autocomplete="email" inputmode="email" required value={form.values.email} error={form.error("email")} onInput={(x) => form.set("email", x)} />
          <Button type="submit" fullWidth size="lg" loading={form.submitting()}>Отправить ссылку</Button>
        </form>
      </Show>
    </AuthLayout>
  );
}
