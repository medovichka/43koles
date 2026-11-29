import type { Component } from "solid-js";
import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import type { EventDetail, ResultRow } from "../../shared/api/types";
import { formatRaceTime, formatSpeedKmh } from "../../shared/lib/format";
import { Badge, Chip, EmptyState, ErrorState, Skeleton } from "../../shared/ui/display";
import { ButtonLink } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/fields";
import { DataTable, type Column } from "../../shared/ui/table";
import { useProtocolQuery, useResultsQuery } from "../event-page/api";
import { STATUS_LABEL, gapToLeader, leaderTime, placeLabel } from "./format";

export const ResultsTab: Component<{ event: EventDetail }> = (props) => {
  const [distanceId, setDistanceId] = createSignal<string | null>(null);
  const [text, setText] = createSignal("");
  const [q, setQ] = createSignal("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  const onText = (v: string) => { setText(v); clearTimeout(timer); timer = setTimeout(() => setQ(v.trim()), 300); };

  const res = useResultsQuery(() => props.event.id, () => true, distanceId, q);
  const protocols = useProtocolQuery(() => props.event.id, () => true);
  const rows = createMemo(() => res.data?.items ?? []);
  const kind = () => res.data?.result_kind ?? props.event.format.result_kind ?? "ranked";
  const dist = () => res.data?.distances.find((d) => d.id === (distanceId() ?? res.data?.distances[0]?.id));
  const leader = createMemo(() => leaderTime(rows()));
  const km = () => props.event.distances.find((d) => d.id === dist()?.id)?.route_summary?.distance_km ?? dist()?.distance_km ?? null;

  const ranked = (): Column<ResultRow>[] => [
    { key: "place", header: "Место", cell: (r) => <b class="tabular-nums">{placeLabel(r)}</b>, class: "w-16" },
    { key: "bib", header: "№", cell: (r) => r.bib_number ?? "—", class: "w-14 tabular-nums" },
    { key: "name", header: "Участник", cell: (r) => <span><b>{r.participant_name}</b><Show when={r.category}><span class="ml-2 text-xs text-muted">{r.category}</span></Show></span> },
    { key: "time", header: "Время", align: "right", class: "tabular-nums", cell: (r) => (r.status === "finished" ? <b>{formatRaceTime(r.finish_time_ms)}</b> : <Badge tone="warning">{STATUS_LABEL[r.status]}</Badge>) },
    { key: "gap", header: "Отставание", align: "right", hideBelow: "md", class: "tabular-nums text-muted", cell: (r) => gapToLeader(r, leader()) },
    { key: "speed", header: "Ср. скорость", align: "right", hideBelow: "lg", class: "tabular-nums", cell: (r) => (r.status === "finished" && r.finish_time_ms && km() ? formatSpeedKmh(km()!, r.finish_time_ms) : "—") },
    { key: "gender", header: "М/Ж", align: "right", hideBelow: "lg", class: "tabular-nums text-muted", cell: (r) => (r.rank_gender ? r.rank_gender : "—") },
  ];
  const passFail = (): Column<ResultRow>[] => [
    { key: "name", header: "Участник", cell: (r) => <b>{r.participant_name}</b> },
    { key: "status", header: "Результат", cell: (r) => (r.status === "finished" ? <Badge tone="success" icon="check">Зачёт</Badge> : <Badge tone="warning">{STATUS_LABEL[r.status]}</Badge>) },
    { key: "time", header: "Время", align: "right", class: "tabular-nums", cell: (r) => formatRaceTime(r.finish_time_ms) },
  ];
  const participation = (): Column<ResultRow>[] => [
    { key: "name", header: "Участник", cell: (r) => <b>{r.participant_name}</b> },
    { key: "status", header: "Участие", cell: (r) => (r.status === "finished" ? <Badge tone="success" icon="check">Участвовал</Badge> : <Badge>{STATUS_LABEL[r.status]}</Badge>) },
  ];
  const columns = () => (kind() === "ranked" ? ranked() : kind() === "pass_fail" ? passFail() : participation());

  return (
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-2">
        <Show when={res.data?.protocol_status}><Badge tone={res.data!.protocol_status === "final" ? "success" : "warning"} icon="trophy">{res.data!.protocol_status === "final" ? "Финальный протокол" : "Предварительные результаты"}</Badge></Show>
        <For each={protocols.data ?? []}>{(p) => <ButtonLink href={p.url} external icon="download" variant="secondary" size="sm">Протокол ({p.kind === "final" ? "финал" : "предв."}, CSV)</ButtonLink>}</For>
      </div>
      <Show when={(res.data?.distances.length ?? 0) > 1}>
        <div class="flex flex-wrap gap-2" role="group" aria-label="Дистанция">
          <Chip selected={distanceId() === null} onToggle={() => setDistanceId(null)}>Все</Chip>
          <For each={res.data!.distances}>{(d) => <Chip selected={distanceId() === d.id} onToggle={() => setDistanceId(d.id)}>{d.title} · {d.finishers}</Chip>}</For>
        </div>
      </Show>
      <TextField type="search" label="Поиск по имени или номеру" class="max-w-sm" value={text()} onInput={onText} placeholder="Фамилия или номер" />
      <Show when={!res.isError} fallback={<ErrorState error={res.error} onRetry={() => void res.refetch()} />}>
        <Show when={!res.isPending} fallback={<Skeleton lines={6} />}>
          <DataTable caption="Протокол результатов" rows={rows()} rowKey={(r) => r.id} columns={columns()}
            empty={<EmptyState icon="trophy" title={props.event.protocol_pending ? "Протокол ожидается" : "Результатов нет"} description={props.event.protocol_pending ? "Организатор опубликует результаты после обработки хронометража." : "По выбранным условиям ничего не найдено."} />} />
        </Show>
      </Show>
    </div>
  );
};
