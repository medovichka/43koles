import { Show, createSignal } from "solid-js";
import { api, user } from "../../shared/api/session";
import { ApiError } from "../../shared/api/client";
import { Button } from "../../shared/ui/button";
import { Card } from "../../shared/ui/display";
import { TextArea } from "../../shared/ui/fields";
import { Dialog } from "../../shared/ui/overlays";
import { toast } from "../../shared/ui/toast";

/** Заявка на статус организатора (POST /organizer-applications): мотивация 20–2000 символов, одна активная заявка. */
export function OrganizerApplyCard() {
  const [open, setOpen] = createSignal(false);
  const [text, setText] = createSignal("");
  const [error, setError] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);
  const [sent, setSent] = createSignal(false);

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    const t = text().trim();
    if (t.length < 20) return setError("Опишите подробнее (не менее 20 символов): какие события планируете, какой у вас опыт.");
    setBusy(true);
    try {
      await api.post("/organizer-applications", { motivation: t });
      setSent(true); setOpen(false); toast.success("Заявка отправлена. Администратор рассмотрит её в ближайшее время.");
    } catch (err) {
      if (err instanceof ApiError && err.code === "organizer_application_pending") { setSent(true); setOpen(false); toast.info("Ваша заявка уже на рассмотрении."); }
      else setError(err instanceof Error ? err.message : "Не удалось отправить заявку");
    } finally { setBusy(false); }
  };

  // Заявка — только участнику (athlete): admin и organizer её не подают
  return (
    <Show when={user()?.role === "athlete"}>
      <Card class="flex flex-wrap items-center gap-4 border-accent/40 bg-accent-soft">
        <div class="min-w-0 flex-1"><h2 class="text-lg">Хотите проводить свои события?</h2><p class="text-sm text-muted">Станьте организатором: публикуйте старты, стройте маршруты, принимайте заявки и публикуйте протоколы.</p></div>
        <Show when={!sent()} fallback={<span class="text-sm font-medium text-accent">Заявка на рассмотрении</span>}><Button onClick={() => setOpen(true)} icon="flag">Подать заявку</Button></Show>
      </Card>
      <Dialog open={open()} onOpenChange={setOpen} title="Заявка на статус организатора" description="Расскажите о своих планах — это поможет модератору принять решение.">
        <form class="flex flex-col gap-4" onSubmit={submit} novalidate>
          <TextArea label="Мотивация и опыт" required rows={6} maxLength={2000} value={text()} error={error()} onInput={(v) => { setText(v); setError(undefined); }} placeholder="Например: клуб «Вятские колёса», проводим любительские заезды с 2021 года…" />
          <div class="flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(false)}>Отмена</Button><Button type="submit" loading={busy()}>Отправить</Button></div>
        </form>
      </Dialog>
    </Show>
  );
}
