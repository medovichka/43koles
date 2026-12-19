import { For, Show, createMemo, createSignal } from "solid-js";
import { A } from "@solidjs/router";
import { useQueryClient } from "@tanstack/solid-query";
import { api } from "../../shared/api/session";
import { qk } from "../../shared/api/keys";
import type { MyRegistrationItem, RegistrationStatus } from "../../shared/api/types";
import { dateLeafParts, formatDateTime } from "../../shared/lib/format";
import { DateLeaf } from "../../shared/ui/layout";
import { Button, ButtonLink } from "../../shared/ui/button";
import { Badge, Card, Chip, EmptyState, ErrorState, LoadMore, Skeleton, type Tone } from "../../shared/ui/display";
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
      <div class="flex flex-wrap gap-2" role="group" aria-label="Фильтр по статусу"><For each={FILTERS}>{(f) => <Chip selected={status() === f.id} onToggle={() => setStatus(f.id)}>{f.label}</Chip>}</For></div>
      <Show when={!q.isError} fallback={<ErrorState error={q.error} onRetry={() => void q.refetch()} />}>
        <Show when={!q.isPending} fallback={<Skeleton lines={4} />}>
          <Show when={items().length} fallback={<EmptyState icon="calendar" title="Заявок пока нет" description="Выберите событие в календаре и запишитесь на старт." action={<ButtonLink href="/" variant="primary" icon="calendar">Найти старт</ButtonLink>} />}>
            <ul class="flex flex-col gap-3">
              <For each={items()}>
                {(r) => (
                  <li><Card class="row-card flex flex-wrap items-center gap-4">
                    {(() => { const l = dateLeafParts(r.event.start_at, r.event.timezone); return <DateLeaf day={l.day} month={l.month} weekday={l.weekday} muted={r.event.phase === "finished"} />; })()}
                    <div class="min-w-0 flex-1">
                      <A href={`/events/${r.event.slug}`} class="row-link text-base font-bold text-fg no-underline hover:text-accent hover:no-underline">{r.event.title}</A>
                      <p class="mt-0.5 text-sm text-muted">{formatDateTime(r.event.start_at, r.event.timezone, { weekday: true })} · {r.distance_title}</p>
                      <Show when={r.bib_number}><p class="mt-1 text-sm font-bold">Стартовый номер {r.bib_number}</p></Show>
                    </div>
                    <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].text}{r.status === "waitlist" && r.waitlist_position ? ` №${r.waitlist_position}` : ""}</Badge>
                    <Show when={canCancel(r)}><Button size="sm" variant="secondary" onClick={() => setToCancel(r)}>Отменить</Button></Show>
                  </Card></li>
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
