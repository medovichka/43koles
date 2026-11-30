import { A, useNavigate } from "@solidjs/router";
import * as v from "valibot";
import { AuthLayout } from "../../features/auth/AuthLayout";
import { PasswordStrength } from "../../features/auth/PasswordStrength";
import { usePageTitle } from "../../app/title";
import { api, applySession } from "../../shared/api/session";
import type { SessionOut } from "../../shared/api/types";
import { applyApiError, createFormState, emailRule, focusFirstInvalid, required, validate } from "../../shared/lib/forms";
import { isPasswordAcceptable, checkPassword } from "../../shared/lib/password";
import { Button } from "../../shared/ui/button";
import { Checkbox, SelectField, TextField } from "../../shared/ui/fields";
import { toast } from "../../shared/ui/toast";

const thisYear = new Date().getFullYear();

const schema = v.object({
  last_name: v.pipe(required("Введите фамилию"), v.maxLength(100, "Не длиннее 100 символов")),
  first_name: v.pipe(required("Введите имя"), v.maxLength(100, "Не длиннее 100 символов")),
  middle_name: v.pipe(v.string(), v.trim(), v.maxLength(100, "Не длиннее 100 символов")),
  email: emailRule,
  password: v.pipe(v.string(), v.nonEmpty("Придумайте пароль"), v.maxLength(128, "Не длиннее 128 символов")),
  city: v.pipe(v.string(), v.trim(), v.maxLength(100, "Не длиннее 100 символов")),
  birth_year: v.pipe(v.string(), v.trim(), v.check((s) => s === "" || (/^\d{4}$/.test(s) && Number(s) >= 1900 && Number(s) <= thisYear), `Год от 1900 до ${thisYear}`)),
  gender: v.picklist(["", "m", "f"]),
  pd_consent: v.pipe(v.boolean(), v.check((x) => x === true, "Необходимо согласие на обработку персональных данных")),
});

export default function RegisterPage() {
  usePageTitle("Регистрация");
  const navigate = useNavigate();
  const form = createFormState({ last_name: "", first_name: "", middle_name: "", email: "", password: "", city: "", birth_year: "", gender: "" as "" | "m" | "f", pd_consent: false });

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    form.setFormError(null);
    const r = validate(schema, form.values);
    const errors = r.ok ? {} : { ...r.errors };
    const ctx = { email: form.values.email, names: [form.values.last_name, form.values.first_name] };
    if (!errors.password && !isPasswordAcceptable(form.values.password, ctx)) errors.password = checkPassword(form.values.password, ctx).problems[0] ?? "Слишком слабый пароль";
    if (!r.ok || Object.keys(errors).length) {
      form.setErrors(errors);
      queueMicrotask(() => focusFirstInvalid());   // фокус на первое поле с ошибкой, а не в конец формы
      return;
    }
    const d = r.value;
    form.setSubmitting(true);
    try {
      const session = await api.post<SessionOut>("/auth/register", {
        email: d.email, password: d.password, last_name: d.last_name, first_name: d.first_name,
        middle_name: d.middle_name || null, city: d.city || null, birth_year: d.birth_year ? Number(d.birth_year) : null,
        gender: d.gender || null, pd_consent: d.pd_consent,
      }, { auth: false });
      applySession(session);
      toast.success("Аккаунт создан. Мы отправили письмо для подтверждения e-mail.");
      navigate("/me", { replace: true });
    } catch (err) {
      applyApiError(form, err);
    } finally {
      form.setSubmitting(false);
    }
  };

  return (
    <AuthLayout title="Регистрация" subtitle="Создайте аккаунт участника — это бесплатно" icon="user" error={form.formError()} wide
      footer={<>Уже есть аккаунт? <A href="/auth/login">Войти</A></>}>
      <form class="flex flex-col gap-4" onSubmit={submit} novalidate>
        <div class="grid gap-4 sm:grid-cols-2">
          <TextField label="Фамилия" autocomplete="family-name" required value={form.values.last_name} error={form.error("last_name")} onInput={(x) => form.set("last_name", x)} />
          <TextField label="Имя" autocomplete="given-name" required value={form.values.first_name} error={form.error("first_name")} onInput={(x) => form.set("first_name", x)} />
        </div>
        <TextField label="Отчество" autocomplete="additional-name" hint="Необязательно" value={form.values.middle_name} error={form.error("middle_name")} onInput={(x) => form.set("middle_name", x)} />
        <TextField label="E-mail" type="email" autocomplete="email" inputmode="email" required value={form.values.email} error={form.error("email")} onInput={(x) => form.set("email", x)} />
        <div class="flex flex-col gap-2">
          <TextField label="Пароль" type="password" autocomplete="new-password" required hint="Не короче 10 символов" value={form.values.password} error={form.error("password")} onInput={(x) => form.set("password", x)} />
          <PasswordStrength password={form.values.password} email={form.values.email} names={[form.values.last_name, form.values.first_name]} />
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
          <TextField label="Город" autocomplete="address-level2" value={form.values.city} error={form.error("city")} onInput={(x) => form.set("city", x)} />
          <TextField label="Год рождения" inputmode="numeric" maxLength={4} pattern="\d{4}" value={form.values.birth_year} error={form.error("birth_year")} onInput={(x) => form.set("birth_year", x.replace(/\D/g, ""))} />
          <SelectField label="Пол" value={form.values.gender} onChange={(x) => form.set("gender", x as "" | "m" | "f")}
            options={[{ value: "", label: "Не указан" }, { value: "m", label: "Мужской" }, { value: "f", label: "Женский" }]} />
        </div>
        <Checkbox checked={form.values.pd_consent} onChange={(x) => form.set("pd_consent", x)} error={form.error("pd_consent")}
          label="Я даю согласие на обработку персональных данных в соответствии с 152-ФЗ"
          hint="Данные используются для записи на старты и формирования протоколов. Профиль по умолчанию скрыт от других пользователей." />
        <Button type="submit" fullWidth size="lg" loading={form.submitting()}>Создать аккаунт</Button>
      </form>
    </AuthLayout>
  );
}
