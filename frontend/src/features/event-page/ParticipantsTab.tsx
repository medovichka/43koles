import type { Component } from "solid-js";
import { Show, createMemo, createSignal } from "solid-js";
import type { EventDetail, ParticipantItem } from "../../shared/api/types";
import { Badge, EmptyState, ErrorState, LoadMore, Skeleton } from "../../shared/ui/display";
import { SelectField } from "../../shared/ui/fields";
import { DataTable, type Column } from "../../shared/ui/table";
import { useParticipantsQuery } from "./api";

export const ParticipantsTab: Component<{ event: EventDetail }> = (props) => {
  const q = useParticipantsQuery(() => props.event.id, () => true);
  const [distance, setDistance] = createSignal("");
  const all = createMemo(() => q.data?.pages.flatMap((p) => p.items) ?? []);
  const rows = createMemo(() => all().filter((p) => !distance() || p.distance_id === distance()));
  const head = () => q.data?.pages[0];
  const cols: Column<ParticipantItem>[] = [
    { key: "bib", header: "№", cell: (p) => p.bib_number ?? "—", class: "w-14 tabular-nums" },
    { key: "name", header: "Участник", cell: (p) => (p.hidden ? <i class="text-muted">Скрытый профиль</i> : <b>{p.name}</b>) },
    { key: "city", header: "Город", cell: (p) => p.city ?? "—", hideBelow: "sm" },
    { key: "dist", header: "Дистанция", cell: (p) => p.distance_title },
  ];
  return (
    <div class="flex flex-col gap-4">
      <Show when={head()}>
        <div class="flex flex-wrap items-center gap-2"><Badge tone="success" icon="users">Подтверждено: {head()!.total_confirmed}</Badge><Show when={head()!.total_waitlist > 0}><Badge tone="warning" icon="clock">Лист ожидания: {head()!.total_waitlist}</Badge></Show></div>
      </Show>
      <Show when={props.event.distances.length > 1}>
        <SelectField label="Дистанция" class="max-w-xs" value={distance()} onChange={setDistance} options={[{ value: "", label: "Все дистанции" }, ...props.event.distances.map((d) => ({ value: d.id, label: d.title }))]} />
      </Show>
      <Show when={!q.isError} fallback={<ErrorState error={q.error} onRetry={() => void q.refetch()} />}>
        <Show when={!q.isPending} fallback={<Skeleton lines={5} />}>
          <DataTable caption="Список подтверждённых участников" rows={rows()} rowKey={(p) => `${p.distance_id}-${p.bib_number}-${p.name}-${p.city}`} columns={cols}
            empty={<EmptyState icon="users" title="Пока нет подтверждённых участников" description="Список появится после подтверждения первых заявок. Участники со скрытым профилем показываются без имени." />} />
          <LoadMore hasMore={!!q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} />
        </Show>
      </Show>
    </div>
  );
};
