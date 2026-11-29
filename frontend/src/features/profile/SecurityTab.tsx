import { Show, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { api, applySession, logout } from "../../shared/api/session";
import type { SessionOut } from "../../shared/api/types";
import { applyApiError, createFormState } from "../../shared/lib/forms";
import { checkPassword } from "../../shared/lib/password";
import { PasswordStrength } from "../auth/PasswordStrength";
import { Button } from "../../shared/ui/button";
import { Alert, Card } from "../../shared/ui/display";
import { Checkbox, TextField } from "../../shared/ui/fields";
import { Dialog } from "../../shared/ui/overlays";
import { toast } from "../../shared/ui/toast";

export function SecurityTab() {
  const nav = useNavigate();
  const form = createFormState({ current: "", next: "", confirm: "" });
  const del = createFormState({ password: "", anonymize: false });
  const [delOpen, setDelOpen] = createSignal(false);
  const [busyAll, setBusyAll] = createSignal(false);

  const changePassword = async (e: SubmitEvent) => {
    e.preventDefault();
    form.setFormError(null);
    const errors: Record<string, string> = {};
    if (!form.values.current) errors.current = "Введите текущий пароль";
    const problems = checkPassword(form.values.next).problems;
    if (problems.length) errors.next = problems[0]!;
    if (form.values.confirm !== form.values.next) errors.confirm = "Пароли не совпадают";
    if (Object.keys(errors).length) return form.setErrors(errors);
    form.setSubmitting(true);
    try {
      const s = await api.post<SessionOut>("/auth/password/change", { current_password: form.values.current, new_password: form.values.next });
      applySession(s);                                     // сервер выдал свежую пару токенов; остальные устройства разлогинены
      toast.success("Пароль изменён. На других устройствах потребуется войти заново.");
      form.set("current", ""); form.set("next", ""); form.set("confirm", "");
    } catch (err) { applyApiError(form, err, { current_password: "current", new_password: "next" }); }
    finally { form.setSubmitting(false); }
  };

  const logoutAll = async () => { setBusyAll(true); await logout(true); nav("/", { replace: true }); };

  const deleteAccount = async (e: SubmitEvent) => {
    e.preventDefault();
    if (!del.values.password) return del.setErrors({ password: "Введите пароль для подтверждения" });
    del.setSubmitting(true);
    try {
      await api.request("DELETE", "/users/me", { body: { password: del.values.password, anonymize_results: del.values.anonymize } });
      toast.success("Аккаунт удалён");
      await logout();
      nav("/", { replace: true });
    } catch (err) { applyApiError(del, err); }
    finally { del.setSubmitting(false); }
  };

  return (
    <div class="grid gap-5 lg:grid-cols-2">
      <Card class="flex flex-col gap-4">
        <h2 class="text-lg">Смена пароля</h2>
        <Show when={form.formError()}><Alert tone="danger">{form.formError()}</Alert></Show>
        <form class="flex flex-col gap-4" onSubmit={changePassword} novalidate>
          <TextField label="Текущий пароль" type="password" autocomplete="current-password" value={form.values.current} error={form.error("current")} onInput={(x) => form.set("current", x)} />
          <div class="flex flex-col gap-2"><TextField label="Новый пароль" type="password" autocomplete="new-password" hint="Не короче 10 символов" value={form.values.next} error={form.error("next")} onInput={(x) => form.set("next", x)} /><PasswordStrength password={form.values.next} /></div>
          <TextField label="Повторите новый пароль" type="password" autocomplete="new-password" value={form.values.confirm} error={form.error("confirm")} onInput={(x) => form.set("confirm", x)} />
          <Button type="submit" class="self-start" loading={form.submitting()}>Изменить пароль</Button>
        </form>
      </Card>
      <div class="flex flex-col gap-5">
        <Card class="flex flex-col gap-3"><h2 class="text-lg">Сеансы</h2><p class="text-sm text-muted">Если вы входили с чужого устройства, завершите все сеансы — потребуется войти заново везде.</p>
          <Button variant="secondary" class="self-start" loading={busyAll()} onClick={logoutAll} icon="log-out">Выйти на всех устройствах</Button></Card>
        <Card class="flex flex-col gap-3 border-danger/40"><h2 class="text-lg text-danger">Удаление аккаунта</h2>
          <p class="text-sm text-muted">Профиль будет обезличен, будущие заявки отменены. Это действие необратимо.</p>
          <Button variant="danger" class="self-start" icon="trash" onClick={() => setDelOpen(true)}>Удалить аккаунт…</Button></Card>
      </div>
      <Dialog open={delOpen()} onOpenChange={setDelOpen} title="Удалить аккаунт?" size="sm">
        <form class="flex flex-col gap-4" onSubmit={deleteAccount} novalidate>
          <Show when={del.formError()}><Alert tone="danger">{del.formError()}</Alert></Show>
          <TextField label="Пароль для подтверждения" type="password" autocomplete="current-password" value={del.values.password} error={del.error("password")} onInput={(x) => del.set("password", x)} />
          <Checkbox checked={del.values.anonymize} onChange={(v) => del.set("anonymize", v)} label="Обезличить моё имя в архивных протоколах" hint="Иначе имя в прошлых результатах сохранится (как в официальных протоколах)." />
          <div class="flex justify-end gap-2"><Button variant="ghost" onClick={() => setDelOpen(false)}>Отмена</Button><Button type="submit" variant="danger" loading={del.submitting()}>Удалить навсегда</Button></div>
        </form>
      </Dialog>
    </div>
  );
}
