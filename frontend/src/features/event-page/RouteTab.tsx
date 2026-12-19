import type { Component } from "solid-js";
import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import type { EventDetail, RoutePointOut } from "../../shared/api/types";
import { cumulativeKm } from "../../shared/lib/geo";
import { formatKm, formatMeters, formatOffsetMinutes, formatPercent, formatTime } from "../../shared/lib/format";
import { useMediaQuery } from "../../shared/lib/media";
import type { LatLng } from "../../shared/lib/coords";
import { Button } from "../../shared/ui/button";
import { downloadAuthFile } from "../../shared/api/session";
import { Chip, ErrorState, Skeleton } from "../../shared/ui/display";
import { Card } from "../../shared/ui/display";
import { Segmented } from "../../shared/ui/fields";
import { Icon } from "../../shared/ui/icon";
import { DataTable, type Column } from "../../shared/ui/table";
import { ElevationChart } from "../elevation-chart/ElevationChart";
import { kmOfNearestVertex, latLngAtKm, sliceTrack } from "../elevation-chart/geometry";
import { trackFromGeoJson } from "../map/layers";
import { MapView } from "../map/MapView";
import { POINT_KIND_LABEL } from "../route-editor/model";
import { useElevationQuery, useRouteGeoQuery, useRouteQuery } from "./api";
import { SurfaceBar } from "./SurfaceBar";

const Stat: Component<{ label: string; value: string }> = (props) => (
  <div class="rounded-xl bg-surface-2 px-3 py-2"><dt class="text-xs text-muted">{props.label}</dt><dd class="text-lg font-semibold tabular-nums">{props.value}</dd></div>
);

/** Высота (< 1 м в обе стороны) → «—» вместо «187 / 187 м»: плоский трек не должен выглядеть как ошибка. */
const elevRange = (min: number | null, max: number | null): string =>
  min == null || max == null ? "—" : min === max ? `${formatMeters(min)}` : `${min} / ${max} м`;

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

  /*
   * На узком экране карта и профиль — два режима одного видоустройства: вместе они не помещаются,
   * а смотреть на них попеременно (то трек, то высоты) на телефоне неудобно.
   */
  const narrow = useMediaQuery("(max-width: 767px)");
  const [pane, setPane] = createSignal<"map" | "profile">("map");
  const showMap = () => !narrow() || pane() === "map";
  const showProfile = () => !narrow() || pane() === "profile";

  const startAt = () => dist()?.start_at ?? props.event.start_at;
  const hasWindows = () => (route.data?.points ?? []).some((p) => p.open_offset_min != null || p.close_offset_min != null);
  const abs = (min: number | null) => (min == null ? "—" : formatTime(new Date(new Date(startAt()).getTime() + min * 60_000).toISOString(), props.event.timezone));
  const columns = (): Column<RoutePointOut>[] => [
    { key: "kind", header: "Тип", cell: (p) => POINT_KIND_LABEL[p.kind] },
    { key: "name", header: "Название", cell: (p) => <b>{p.name}</b> },
    { key: "km", header: "Км", align: "right", cell: (p) => (p.distance_km != null ? formatKm(p.distance_km, 1) : "—") },
    ...(hasWindows() ? ([
      { key: "open", header: "Открытие КП", align: "right", cell: (p: RoutePointOut) => <span class="tabular-nums">{formatOffsetMinutes(p.open_offset_min)} <span class="text-muted">({abs(p.open_offset_min)})</span></span> },
      { key: "close", header: "Закрытие КП", align: "right", cell: (p: RoutePointOut) => <span class="tabular-nums">{formatOffsetMinutes(p.close_offset_min)} <span class="text-muted">({abs(p.close_offset_min)})</span></span> },
    ] as Column<RoutePointOut>[]) : []),
  ];

  return (
    <div class="flex flex-col gap-5">
      <div class="flex flex-wrap items-center gap-2">
        <Show when={routed().length > 1}>
          <div class="flex flex-wrap gap-2" role="group" aria-label="Маршрут дистанции">
            <For each={routed()}>
              {(d) => <Chip selected={d.route_id === selId()} onToggle={() => { setSelId(d.route_id); setSegment(null); setChartKm(null); }}>{d.title}{d.route_summary ? ` · ${formatKm(d.route_summary.distance_km, 0)}` : ""}</Chip>}
            </For>
          </div>
        </Show>
        {/* GPX — главное действие вкладки: скачивают перед стартом, часто без сети */}
        <Show when={route.data?.gpx_url}>
          {/* Через API-клиент: обычная ссылка не отправляет Authorization, и неопубликованный маршрут отдаёт 404 */}
          <Button icon="download" variant="secondary" size="sm" class="ml-auto"
            onClick={() => void downloadAuthFile(route.data!.gpx_url, `route-${route.data!.id}.gpx`)}>
            Скачать GPX
          </Button>
        </Show>
      </div>

      <Show when={!route.isError} fallback={<ErrorState error={route.error} onRetry={() => void route.refetch()} />}>
        <Show when={route.data} fallback={<Skeleton class="h-24 w-full" />}>
          {(r) => (<>
            <dl class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              <Stat label="Дистанция" value={formatKm(r().distance_km, 1)} />
              <Stat label="Набор высоты" value={formatMeters(r().ascent_m)} />
              <Stat label="Спуск" value={formatMeters(r().descent_m)} />
              <Stat label="Мин. / макс. высота" value={elevRange(r().ele_min_m, r().ele_max_m)} />
              <Stat label="Макс. уклон" value={formatPercent(r().max_grade_pct, 1)} />
            </dl>
            <Card class="flex flex-col gap-2"><h3>Покрытие</h3><SurfaceBar surface={r().surface_breakdown} />
              <Show when={r().elevation_source}><p class="text-xs text-muted">Высоты: {r().elevation_source === "gpx" ? "из файла организатора" : "модель рельефа SRTM"}.</p></Show>
            </Card>
          </>)}
        </Show>
      </Show>

      <div class="md:hidden">
        <Segmented label="Вид маршрута" value={pane()} onChange={setPane} class="w-full"
          options={[{ value: "map", label: "Карта", icon: <Icon name="map" size={16} /> }, { value: "profile", label: "Профиль", icon: <Icon name="mountain" size={16} /> }]} />
      </div>
      <Show when={narrow() && chartKm() != null}>
        <p class="flex items-center gap-1.5 text-xs text-muted"><Icon name="crosshair" size={14} />Км {formatKm(chartKm(), 1)} — точка отмечена на карте</p>
      </Show>

      <div class="flex flex-col gap-4">
        <Show when={showMap()}>
          <MapView class="h-[44dvh] md:h-[460px]" points={[]} track={latlngs()} trackDiscipline={props.event.discipline.code} pois={pois()} waypoints={route.data?.waypoints ?? undefined} startPoint={props.event.start_point ? [props.event.start_point.lat, props.event.start_point.lon] : null} cursor={cursor()} segment={segLatLngs()}
            onTrackHover={onTrackHover} label="Карта маршрута. Профиль высот и таблица точек доступны ниже." />
          <Show when={geo.isFetching && selId() && !geo.data}><p class="text-sm text-muted" role="status">Загрузка трека…</p></Show>
        </Show>
        <Show when={showProfile()}>
          <Show when={elev.data && elev.data.profile.length > 1} fallback={<Show when={elev.isPending}><Skeleton class="h-56 w-full" /></Show>}>
            <ElevationChart data={elev.data!} hoverKm={mapKm()} onHoverKm={setChartKm} onSelect={setSegment} />
          </Show>
          <Show when={elev.data && elev.data.profile.length <= 1 && !elev.isPending}>
            <p class="text-sm text-muted">Профиль высот для этого маршрута недоступен.</p>
          </Show>
        </Show>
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
