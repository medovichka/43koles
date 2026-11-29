import { A, useNavigate, useSearchParams } from "@solidjs/router";
import { Show } from "solid-js";
import { AuthLayout } from "../../features/auth/AuthLayout";
import { PasswordStrength } from "../../features/auth/PasswordStrength";
import { usePageTitle } from "../../app/title";
import { api } from "../../shared/api/session";
import { applyApiError, createFormState } from "../../shared/lib/forms";
import { checkPassword } from "../../shared/lib/password";
import { Alert } from "../../shared/ui/display";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/fields";
import { toast } from "../../shared/ui/toast";

export default function ResetPasswordPage() {
  usePageTitle("Новый пароль");
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const token = () => (Array.isArray(sp.token) ? sp.token[0] : sp.token) ?? "";
  const form = createFormState({ password: "", confirm: "" });

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    form.setFormError(null);
    const errors: Record<string, string> = {};
    const problems = checkPassword(form.values.password).problems;
    if (problems.length) errors.password = problems[0]!;
    if (form.values.confirm !== form.values.password) errors.confirm = "Пароли не совпадают";
    if (Object.keys(errors).length) return form.setErrors(errors);
    form.setSubmitting(true);
    try {
      await api.post("/auth/password/reset", { token: token(), new_password: form.values.password }, { auth: false });
      toast.success("Пароль изменён. Войдите с новым паролем.");
      navigate("/auth/login", { replace: true });
    } catch (err) {
      applyApiError(form, err, { new_password: "password" });
    } finally {
      form.setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Новый пароль" subtitle="Придумайте новый пароль для входа" icon="lock" error={form.formError()} footer={<A href="/auth/login">← Ко входу</A>}>
      <Show when={token()} fallback={<Alert tone="danger" title="Ссылка недействительна">В адресе нет токена. Запросите восстановление пароля заново.</Alert>}>
        <form class="flex flex-col gap-4" onSubmit={submit} novalidate>
          <div class="flex flex-col gap-2">
            <TextField label="Новый пароль" type="password" autocomplete="new-password" required hint="Не короче 10 символов" value={form.values.password} error={form.error("password")} onInput={(x) => form.set("password", x)} />
            <PasswordStrength password={form.values.password} />
          </div>
          <TextField label="Повторите пароль" type="password" autocomplete="new-password" required value={form.values.confirm} error={form.error("confirm")} onInput={(x) => form.set("confirm", x)} />
          <Button type="submit" fullWidth size="lg" loading={form.submitting()}>Сохранить пароль</Button>
        </form>
      </Show>
    </AuthLayout>
  );
}
