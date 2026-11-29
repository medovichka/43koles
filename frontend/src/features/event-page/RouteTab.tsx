import type { Component } from "solid-js";
import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import type { EventDetail, RoutePointOut } from "../../shared/api/types";
import { cumulativeKm } from "../../shared/lib/geo";
import { formatKm, formatMeters, formatOffsetMinutes, formatTime } from "../../shared/lib/format";
import type { LatLng } from "../../shared/lib/coords";
import { ButtonLink } from "../../shared/ui/button";
import { Chip, ErrorState, Skeleton } from "../../shared/ui/display";
import { Card } from "../../shared/ui/display";
import { DataTable, type Column } from "../../shared/ui/table";
import { ElevationChart } from "../elevation-chart/ElevationChart";
import { kmOfNearestVertex, latLngAtKm, sliceTrack } from "../elevation-chart/geometry";
import { trackFromGeoJson } from "../map/layers";
import { MapView } from "../map/MapView";
import { POINT_KIND_LABEL } from "../route-editor/model";
import { useElevationQuery, useRouteGeoQuery, useRouteQuery } from "./api";
import { SurfaceBar } from "./SurfaceBar";

const Stat: Component<{ label: string; value: string }> = (props) => (
  <div class="rounded-xl bg-surface-2 px-3 py-2"><dt class="text-xs text-muted">{props.label}</dt><dd class="text-lg font-bold">{props.value}</dd></div>
);

export const RouteTab: Component<{ event: EventDetail }> = (props) => {
  const routed = () => props.event.distances.filter((d) => d.route_id);
  const [selId, setSelId] = createSignal<string | null>(routed()[0]?.route_id ?? null);
  const dist = () => routed().find((d) => d.route_id === selId());
  const route = useRouteQuery(selId);
  const geo = useRouteGeoQuery(selId);
  const elev = useElevationQuery(selId);

  const latlngs = createMemo(() => trackFromGeoJson(geo.data));
  const cum = createMemo(() => cumulativeKm(latlngs()));
  const pois = createMemo(() => (route.data?.points ?? []).map((p) => ({ id: p.id, lat: p.lat, lon: p.lon, kind: p.kind, name: p.name })));

  // синхронизация карта ⇄ график
  const [chartKm, setChartKm] = createSignal<number | null>(null);      // график → маркер на карте
  const [mapKm, setMapKm] = createSignal<number | null>(null);          // трек карты → линия на графике
  const [segment, setSegment] = createSignal<[number, number] | null>(null);
  const cursor = createMemo<LatLng | null>(() => (chartKm() == null ? null : latLngAtKm(latlngs(), cum(), chartKm()!)));
  const segLatLngs = createMemo(() => { const s = segment(); return s ? sliceTrack(latlngs(), cum(), s[0], s[1]) : null; });
  let raf = 0;
  const onTrackHover = (ll: LatLng | null) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => setMapKm(ll ? (kmOfNearestVertex(latlngs(), cum(), ll)?.km ?? null) : null));   // не чаще кадра
  };
  onCleanup(() => cancelAnimationFrame(raf));

  const startAt = () => dist()?.start_at ?? props.event.start_at;
  const hasWindows = () => (route.data?.points ?? []).some((p) => p.open_offset_min != null || p.close_offset_min != null);
  const abs = (min: number | null) => (min == null ? "—" : formatTime(new Date(new Date(startAt()).getTime() + min * 60_000).toISOString(), props.event.timezone));
  const columns = (): Column<RoutePointOut>[] => [
    { key: "kind", header: "Тип", cell: (p) => POINT_KIND_LABEL[p.kind] },
    { key: "name", header: "Название", cell: (p) => <b>{p.name}</b> },
    { key: "km", header: "Км", align: "right", cell: (p) => (p.distance_km != null ? formatKm(p.distance_km, 1) : "—") },
    ...(hasWindows() ? ([
      { key: "open", header: "Открытие КП", align: "right", cell: (p) => <span>{formatOffsetMinutes(p.open_offset_min)} <span class="text-muted">({abs(p.open_offset_min)})</span></span> },
      { key: "close", header: "Закрытие КП", align: "right", cell: (p) => <span>{formatOffsetMinutes(p.close_offset_min)} <span class="text-muted">({abs(p.close_offset_min)})</span></span> },
    ] as Column<RoutePointOut>[]) : []),
  ];

  return (
    <div class="flex flex-col gap-5">
      <Show when={routed().length > 1}>
        <div class="flex flex-wrap gap-2" role="group" aria-label="Маршрут дистанции">
          <For each={routed()}>{(d) => <Chip selected={d.route_id === selId()} onToggle={() => { setSelId(d.route_id); setSegment(null); setChartKm(null); }}>{d.title}{d.route_summary ? ` · ${formatKm(d.route_summary.distance_km, 0)}` : ""}</Chip>}</For>
        </div>
      </Show>
      <Show when={!route.isError} fallback={<ErrorState error={route.error} onRetry={() => void route.refetch()} />}>
        <Show when={route.data} fallback={<Skeleton class="h-24 w-full" />}>
          {(r) => (<>
            <dl class="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              <Stat label="Дистанция" value={formatKm(r().distance_km, 1)} />
              <Stat label="Набор высоты" value={formatMeters(r().ascent_m)} />
              <Stat label="Спуск" value={formatMeters(r().descent_m)} />
              <Stat label="Мин. / макс. высота" value={`${r().ele_min_m ?? "—"} / ${r().ele_max_m ?? "—"} м`} />
              <Stat label="Макс. уклон" value={r().max_grade_pct != null ? `${r().max_grade_pct}%` : "—"} />
              <div class="flex items-end"><ButtonLink href={r().gpx_url} external icon="download" variant="secondary" fullWidth>Скачать GPX</ButtonLink></div>
            </dl>
            <Card class="flex flex-col gap-2"><h3>Покрытие</h3><SurfaceBar surface={r().surface_breakdown} />
              <Show when={r().elevation_source}><p class="text-xs text-muted">Высоты: {r().elevation_source === "gpx" ? "из файла организатора" : "модель рельефа SRTM"}.</p></Show></Card>
          </>)}
        </Show>
      </Show>

      <div class="grid gap-4 lg:grid-cols-[1fr]">
        <MapView class="h-[380px] md:h-[460px]" points={[]} track={latlngs()} trackDiscipline={props.event.discipline.code} pois={pois()} cursor={cursor()} segment={segLatLngs()}
          onTrackHover={onTrackHover} label="Карта маршрута. Профиль высот и таблица точек доступны ниже." />
        <Show when={geo.isPending && selId()}><p class="text-sm text-muted" role="status">Загрузка трека…</p></Show>
        <Show when={elev.data && elev.data.profile.length > 1} fallback={<Show when={elev.isPending}><Skeleton class="h-56 w-full" /></Show>}>
          <ElevationChart data={elev.data!} hoverKm={mapKm()} onHoverKm={setChartKm} onSelect={setSegment} />
        </Show>
        <Show when={elev.data && elev.data.profile.length <= 1 && !elev.isPending}><p class="text-sm text-muted">Профиль высот для этого маршрута недоступен.</p></Show>
      </div>

      <Show when={(route.data?.points.length ?? 0) > 0}>
        <section class="flex flex-col gap-2" aria-labelledby="pts-h">
          <h3 id="pts-h">Контрольные точки и объекты на трассе</h3>
          <DataTable caption="Контрольные точки маршрута" rows={route.data!.points} rowKey={(p) => p.id} columns={columns()} />
        </section>
      </Show>
    </div>
  );
};
