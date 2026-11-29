import { Show, createSignal } from "solid-js";
import * as v from "valibot";
import { user } from "../../shared/api/session";
import { applyApiError, createFormState, required, validate } from "../../shared/lib/forms";
import { Button } from "../../shared/ui/button";
import { Card, Alert } from "../../shared/ui/display";
import { FileDropzone } from "../../shared/ui/dropzone";
import { SelectField, Switch, TextField } from "../../shared/ui/fields";
import { toast } from "../../shared/ui/toast";
import { useAvatar, useUpdateProfile } from "./api";

const year = new Date().getFullYear();
const schema = v.object({
  last_name: required("Введите фамилию"), first_name: required("Введите имя"),
  middle_name: v.pipe(v.string(), v.trim(), v.maxLength(100)), city: v.pipe(v.string(), v.trim(), v.maxLength(100)),
  birth_year: v.pipe(v.string(), v.trim(), v.check((s) => s === "" || (/^\d{4}$/.test(s) && Number(s) >= 1900 && Number(s) <= year), `Год от 1900 до ${year}`)),
  gender: v.picklist(["", "m", "f"]),
});

export function ProfileTab() {
  const u = () => user()!;
  const form = createFormState({ last_name: u().last_name, first_name: u().first_name, middle_name: u().middle_name ?? "", city: u().city ?? "", birth_year: u().birth_year?.toString() ?? "", gender: (u().gender ?? "") as "" | "m" | "f" });
  const save = useUpdateProfile();
  const avatar = useAvatar();
  const [avatarError, setAvatarError] = createSignal<string | undefined>();

  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    form.setFormError(null);
    const r = validate(schema, form.values);
    if (!r.ok) return form.setErrors(r.errors);
    const d = r.value;
    save.mutate({ last_name: d.last_name, first_name: d.first_name, middle_name: d.middle_name || null, city: d.city || null, birth_year: d.birth_year ? Number(d.birth_year) : null, gender: d.gender || null },
      { onError: (err) => applyApiError(form, err) });
  };

  return (
    <div class="grid gap-5 lg:grid-cols-[1fr_320px]">
      <Card class="flex flex-col gap-4">
        <h2 class="text-lg">Личные данные</h2>
        <Show when={form.formError()}><Alert tone="danger">{form.formError()}</Alert></Show>
        <form class="flex flex-col gap-4" onSubmit={submit} novalidate>
          <div class="grid gap-4 sm:grid-cols-2">
            <TextField label="Фамилия" required value={form.values.last_name} error={form.error("last_name")} onInput={(x) => form.set("last_name", x)} />
            <TextField label="Имя" required value={form.values.first_name} error={form.error("first_name")} onInput={(x) => form.set("first_name", x)} />
          </div>
          <TextField label="Отчество" value={form.values.middle_name} onInput={(x) => form.set("middle_name", x)} />
          <div class="grid gap-4 sm:grid-cols-3">
            <TextField label="Город" value={form.values.city} onInput={(x) => form.set("city", x)} />
            <TextField label="Год рождения" inputmode="numeric" maxLength={4} value={form.values.birth_year} error={form.error("birth_year")} onInput={(x) => form.set("birth_year", x.replace(/\D/g, ""))} />
            <SelectField label="Пол" value={form.values.gender} onChange={(x) => form.set("gender", x as "" | "m" | "f")} options={[{ value: "", label: "Не указан" }, { value: "m", label: "Мужской" }, { value: "f", label: "Женский" }]} />
          </div>
          <TextField label="E-mail" value={u().email} readOnly hint={u().email_verified ? "Адрес подтверждён" : "Адрес не подтверждён — проверьте почту"} onInput={() => undefined} />
          <Button type="submit" loading={save.isPending} class="self-start">Сохранить</Button>
        </form>
      </Card>
      <div class="flex flex-col gap-5">
        <Card class="flex flex-col gap-3">
          <h2 class="text-lg">Приватность</h2>
          <div class="flex items-start justify-between gap-3">
            <div><p class="text-sm font-medium">Показывать моё имя в списках участников</p><p class="mt-1 text-xs text-muted">Выключено: в публичных списках вы отображаетесь как «Скрытый профиль». В протоколах результатов имя показывается всегда.</p></div>
            <Switch label="Показывать имя в списках участников" checked={u().profile_public} onChange={(on) => save.mutate({ profile_public: on })} />
          </div>
        </Card>
        <Card class="flex flex-col gap-3">
          <h2 class="text-lg">Аватар</h2>
          <Show when={u().avatar_url}><img src={u().avatar_url!} alt="Текущий аватар" width="96" height="96" class="h-24 w-24 rounded-full border border-border object-cover" /></Show>
          <FileDropzone accept="image/jpeg,image/png,image/webp" extensions={[".jpg", ".jpeg", ".png", ".webp"]} maxBytes={5 * 1024 * 1024} label="Перетащите фото или нажмите" hint="JPEG, PNG или WebP до 5 МБ" busy={avatar.isPending} error={avatarError()}
            onReject={setAvatarError} onFile={(f) => { setAvatarError(undefined); avatar.mutate(f, { onError: (e) => setAvatarError(e instanceof Error ? e.message : "Не удалось загрузить") }); }} />
          <Show when={u().avatar_url}><Button variant="ghost" size="sm" class="self-start" onClick={() => avatar.mutate(null, { onError: () => toast.error("Не удалось удалить аватар") })}>Удалить аватар</Button></Show>
        </Card>
      </div>
    </div>
  );
}
