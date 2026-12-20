import type { Component } from "solid-js";
import { Show, createEffect, createSignal, on, onCleanup, onMount } from "solid-js";
import { Spinner } from "../../shared/ui/button";
import { Alert } from "../../shared/ui/display";
import { cn } from "../../shared/ui/cn";
import { theme } from "../../app/theme";
import type { LatLng } from "../../shared/lib/coords";
import type { MapController, MapPoi, MapPoint, MapRoute } from "./MapController";

export interface MapViewProps {
  points: readonly MapPoint[];
  routes?: readonly MapRoute[];
  highlightId?: string | null;
  onSelect?: (id: string) => void;
  onHover?: (id: string | null) => void;
  onViewport?: (bbox: string, zoom: number) => void;
  fitOnFirstPoints?: boolean;
  /** Режим просмотра маршрута */
  track?: readonly LatLng[] | null;
  trackDiscipline?: string;
  pois?: readonly MapPoi[];
  /** Точка старта события — рисуется круглым маркером «1», как первая опорная точка в редакторе */
  startPoint?: LatLng | null;
  /** Опорные точки маршрута (редактор): нумерованные маркеры 1..N */
  waypoints?: ReadonlyArray<{ lat: number; lon: number }>;
  cursor?: LatLng | null;
  segment?: readonly LatLng[] | null;
  onTrackHover?: (latlng: LatLng | null) => void;
  /** Начальный масштаб (по умолчанию — область Киров + ~20 км) */
  zoom?: number;
  class?: string;
  label?: string;
}

/** Решение об отрисовке карты принимает страница; сам движок грузится лениво при монтировании (чанк map-engine). */
export const MapView: Component<MapViewProps> = (props) => {
  let el!: HTMLDivElement;
  const [ctrl, setCtrl] = createSignal<MapController | null>(null);
  const [failed, setFailed] = createSignal(false);
  let fitted = false;

  onMount(async () => {
    try {
      const { createMapController } = await import("./MapController");
      const c = await createMapController(el, { onSelect: props.onSelect, onHover: props.onHover, onViewport: props.onViewport, onTrackHover: props.onTrackHover, zoom: props.zoom });
      setCtrl(c);
      const ro = new ResizeObserver(() => c.invalidateSize());   // переключение вкладок «Список/Карта», сворачивание панелей
      ro.observe(el);
      onCleanup(() => { ro.disconnect(); c.destroy(); });
    } catch {
      setFailed(true);
    }
  });

  createEffect(() => {
    const c = ctrl();
    if (!c) return;
    c.setPoints(props.points);
    if (props.fitOnFirstPoints && !fitted && props.points.length) { fitted = true; c.fitToPoints(); }
  });
  createEffect(() => { ctrl()?.setRoutes(props.routes ?? []); });
  createEffect(() => { ctrl()?.setTrack(props.track ?? null, props.trackDiscipline ?? "road"); });
  createEffect(() => { ctrl()?.setPois(props.pois ?? []); });
  createEffect(() => {
    const wps = props.waypoints && props.waypoints.length
      ? props.waypoints.map((w, i) => ({ id: `wp-${i}`, lat: w.lat, lon: w.lon }))
      : props.startPoint ? [{ id: "start", lat: props.startPoint[0], lon: props.startPoint[1] }] : [];
    ctrl()?.setEditorWaypoints(wps);
    ctrl()?.setTrackAnchors(wps.map(({ lat, lon }) => ({ lat, lon })));
  });
  createEffect(() => { ctrl()?.setCursor(props.cursor ?? null); });
  createEffect(() => { ctrl()?.setSegment(props.segment ?? null); });
  createEffect(() => { ctrl()?.highlight(props.highlightId ?? null); });
  createEffect(on(theme, () => ctrl()?.refreshTheme(), { defer: true }));

  return (
    <div class={cn("relative isolate overflow-hidden rounded-xl border border-border bg-surface", props.class)}>
      <div ref={el} role="application" aria-label={props.label ?? "Карта событий. Те же события доступны списком."} class="h-full min-h-[320px] w-full" />
      <Show when={!ctrl() && !failed()}>
        <div class="absolute inset-0 z-10 flex items-center justify-center bg-surface text-muted" role="status"><Spinner size={28} /><span class="visually-hidden">Загрузка карты</span></div>
      </Show>
      <Show when={failed()}>
        <div class="absolute inset-0 z-10 flex items-center justify-center bg-surface p-6"><Alert tone="warning" title="Карта недоступна">Не удалось загрузить картографический модуль. Список событий работает как обычно.</Alert></div>
      </Show>
    </div>
  );
};
