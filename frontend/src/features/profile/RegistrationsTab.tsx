import { For, Show, createMemo, createSignal } from "solid-js";
import { A } from "@solidjs/router";
import { useQueryClient } from "@tanstack/solid-query";
import { api } from "../../shared/api/session";
import { qk } from "../../shared/api/keys";
import type { MyRegistrationItem, RegistrationStatus } from "../../shared/api/types";
import { dateLeafParts } from "../../shared/lib/format";
import { DateLeaf } from "../../shared/ui/layout";
import { Button, ButtonLink } from "../../shared/ui/button";
import { Badge, EmptyState, ErrorState, LoadMore, Skeleton, type Tone } from "../../shared/ui/display";
import { SelectField } from "../../shared/ui/fields";
import { ConfirmDialog } from "../../shared/ui/overlays";
import { toast } from "../../shared/ui/toast";
import { useMyRegistrations } from "./api";

const STATUS: Record<RegistrationStatus, { text: string; tone: Tone }> = {
  confirmed: { text: "Подтверждена", tone: "success" }, pending: { text: "На рассмотрении", tone: "warning" }, waitlist: { text: "Лист ожидания", tone: "warning" },
  cancelled: { text: "Отменена", tone: "neutral" }, rejected: { text: "Отклонена", tone: "danger" },
};
const FILTERS: Array<{ id: RegistrationStatus | null; label: string }> = [{ id: null, label: "Все" }, { id: "confirmed", label: "Подтверждённые" }, { id: "pending", label: "На рассмотрении" }, { id: "waitlist", label: "Лист ожидания" }, { id: "cancelled", label: "Отменённые" }];

export function RegistrationsTab() {
  const qc = useQueryClient();
  const [status, setStatus] = createSignal<RegistrationStatus | null>(null);
  const q = useMyRegistrations(status);
  const items = createMemo(() => q.data?.pages.flatMap((p) => p.items) ?? []);
  const [toCancel, setToCancel] = createSignal<MyRegistrationItem | null>(null);
  const [busy, setBusy] = createSignal(false);

  const cancel = async () => {
    const r = toCancel();
    if (!r) return;
    setBusy(true);
    try {
      await api.delete(`/events/${r.event_id}/registrations/me`);
      toast.success("Заявка отменена");
      setToCancel(null);
      void qc.invalidateQueries({ queryKey: qk.me.all });
      void qc.invalidateQueries({ queryKey: ["events"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Не удалось отменить заявку"); }
    finally { setBusy(false); }
  };
  const canCancel = (r: MyRegistrationItem) => ["pending", "confirmed", "waitlist"].includes(r.status) && r.event.phase !== "finished" && r.event.phase !== "in_progress";

  return (
    <div class="flex flex-col gap-4">
      {/* Один список вместо пяти кнопок: на узком экране ряд кнопок занимал полэкрана */}
      <SelectField label="Статус заявки" class="w-full sm:w-64" value={status() ?? ""} onChange={(v) => setStatus((v || null) as RegistrationStatus | null)}
        options={FILTERS.map((f) => ({ value: f.id ?? "", label: f.label }))} />
      <Show when={!q.isError} fallback={<ErrorState error={q.error} onRetry={() => void q.refetch()} />}>
        <Show when={!q.isPending} fallback={<Skeleton lines={4} />}>
          <Show when={items().length} fallback={<EmptyState icon="calendar" title="Заявок пока нет" description="Выберите событие в календаре и запишитесь на старт." action={<ButtonLink href="/" variant="primary" icon="calendar">Найти старт</ButtonLink>} />}>
            {/* Строки, а не карточки: дата слева, справа название, дистанция, статус и действие — переносятся, а не сжимаются */}
            <ul class="flex flex-col divide-y divide-border border-y border-border">
              <For each={items()}>
                {(r) => (
                  <li class="row-card relative flex gap-4 py-4">
                    {(() => { const l = dateLeafParts(r.event.start_at, r.event.timezone); return <DateLeaf day={l.day} month={l.month} weekday={l.weekday} muted={r.event.phase === "finished"} />; })()}
                    <div class="flex min-w-0 flex-1 flex-col gap-1">
                      <A href={`/events/${r.event.slug}`} class="row-link font-semibold text-fg hover:underline">{r.event.title}</A>
                      <p class="text-sm text-muted">{r.distance_title}</p>
                      <p class="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].text}{r.status === "waitlist" && r.waitlist_position ? `, место ${r.waitlist_position}` : ""}</Badge>
                        <Show when={r.bib_number}><span class="text-sm">Номер <b class="font-display text-base font-semibold tabular-nums">{r.bib_number}</b></span></Show>
                      </p>
                      <Show when={canCancel(r)}><div class="pt-1"><Button size="sm" variant="secondary" onClick={() => setToCancel(r)}>Отменить участие</Button></div></Show>
                    </div>
                  </li>
                )}
              </For>
            </ul>
            <LoadMore hasMore={!!q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} />
          </Show>
        </Show>
      </Show>
      <ConfirmDialog open={!!toCancel()} onOpenChange={(o) => !o && setToCancel(null)} title="Отменить участие?" tone="danger" confirmLabel="Отменить участие" cancelLabel="Остаться" loading={busy()} onConfirm={cancel}
        description={<>Заявка на «{toCancel()?.event.title}» будет отменена, место освободится для других.</>} />
    </div>
  );
}
