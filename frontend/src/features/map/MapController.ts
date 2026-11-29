/**
 * Фасад над картографическим движком (раздел 7.3): остальной код не знает про Leaflet и работает с интерфейсом MapController —
 * замена на MapLibre GL не потребует правок страниц. Все координаты на границе фасада — [lat, lng] (см. shared/lib/coords).
 */
import type * as Leaflet from "leaflet";
import { boundsToBbox, type LatLng } from "../../shared/lib/coords";
import { debounce } from "../route-editor/latest-runner";
import { iconSvgString, type IconName } from "../../shared/ui/icon";
import { loadLeaflet } from "./leaflet-loader";

export const TILE_URL = (import.meta.env.VITE_TILE_URL as string | undefined) || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const TILE_ATTRIBUTION = (import.meta.env.VITE_TILE_ATTRIBUTION as string | undefined) || "© участники <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a>";
export const KIROV_CENTER: LatLng = [58.6, 49.66];
export const ROUTE_MIN_ZOOM = 9;

import type { MapPoint, MapRoute } from "./layers";
export type { MapPoint, MapRoute } from "./layers";

export interface MapOptions {
  center?: LatLng;
  zoom?: number;
  onSelect?: (id: string) => void;
  onHover?: (id: string | null) => void;
  onViewport?: (bbox: string, zoom: number) => void;
  /** Наведение на трек (null — курсор ушёл с линии): синхронизация с графиком профиля */
  onTrackHover?: (latlng: LatLng | null) => void;
  /** Тайл-слой по умолчанию подключается всегда; false — для тестов/офлайн-режима */
  tiles?: boolean;
  /** Клик по карте (для редактора маршрутов): координата [lat, lon] */
  onMapClick?: (latlng: LatLng) => void;
}

export type PoiKind = "checkpoint" | "feed" | "water" | "danger" | "poi";
export interface MapPoi { id: string; lat: number; lon: number; kind: PoiKind; name: string }

export interface MapController {
  /** Трек маршрута (линия цвета дисциплины) с подгонкой масштаба; null — убрать. `fit: false` — не двигать камеру */
  setTrack(latlngs: readonly LatLng[] | null, discipline: string, opts?: { fit?: boolean }): void;
  setPois(pois: readonly MapPoi[]): void;
  /** Круглый маркер-курсор (позиция на треке, синхронная с графиком профиля) */
  setCursor(latlng: LatLng | null): void;
  /** Подсветка выделенного на графике участка */
  setSegment(latlngs: readonly LatLng[] | null): void;
  fitTrack(): void;
  setPoints(points: readonly MapPoint[]): void;
  setRoutes(routes: readonly MapRoute[]): void;
  highlight(id: string | null): void;
  fitToPoints(): void;
  setView(center: LatLng, zoom: number): void;
  invalidateSize(): void;
  refreshTheme(): void;
  /** Перетаскиваемые маркеры опорных точек редактора маршрутов (порядковые номера 1..N) */
  setEditorWaypoints(waypoints: ReadonlyArray<{ id: string; lat: number; lon: number }>, onDragEnd?: (id: string, latlng: LatLng) => void): void;
  destroy(): void;
}

const DISC_ICON: Record<string, IconName> = { road: "road", mtb: "mountain", gravel: "layers" };
const POI_ICON: Record<PoiKind, IconName> = { checkpoint: "flag", feed: "coffee", water: "droplet", danger: "alert", poi: "star" };
const token = (code: string) => (["road", "mtb", "gravel"].includes(code) ? `--disc-${code}` : "--accent");

/** Значение CSS-токена (RGB-триплет) → строка rgb() для canvas-рендерера (var() в canvas не работает). */
export function resolveColor(cssVar: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
  return v ? `rgb(${v.split(/\s+/).join(",")})` : "#38bdf8";
}

export async function createMapController(el: HTMLElement, opts: MapOptions = {}): Promise<MapController> {
  const L = await loadLeaflet();
  const c = opts.center ?? KIROV_CENTER;
  const map = L.map(el, { center: [c[0], c[1]], zoom: opts.zoom ?? 7, renderer: L.canvas({ padding: 0.5, tolerance: 8 }), worldCopyJump: false, minZoom: 4 });
  if (opts.tiles !== false) L.tileLayer(TILE_URL, { maxZoom: 18, attribution: TILE_ATTRIBUTION, crossOrigin: true }).addTo(map);

  const cluster = L.markerClusterGroup({
    showCoverageOnHover: false, maxClusterRadius: 50, spiderfyOnMaxZoom: true, chunkedLoading: true,
    iconCreateFunction: (c) => L.divIcon({ html: `<div class="kmap-cluster" aria-label="Событий в группе: ${c.getChildCount()}">${c.getChildCount()}</div>`, className: "", iconSize: [40, 40] }),
  });
  map.addLayer(cluster);
  const routeLayer = L.layerGroup().addTo(map);
  const poiLayer = L.layerGroup().addTo(map);
  const editorLayer = L.layerGroup().addTo(map);
  let trackLine: Leaflet.Polyline | null = null;
  let segmentLine: Leaflet.Polyline | null = null;
  let cursorMarker: Leaflet.CircleMarker | null = null;

  if (opts.onMapClick) {
    map.on("click", (e: Leaflet.LeafletMouseEvent) => opts.onMapClick!([e.latlng.lat, e.latlng.lng]));
  }

  const markers = new Map<string, { marker: Leaflet.Marker; point: MapPoint }>();
  let routes: readonly MapRoute[] = [];
  let highlighted: string | null = null;

  const pinIcon = (p: MapPoint, hl: boolean) =>
    L.divIcon({
      className: "", iconSize: [34, 42], iconAnchor: [17, 40],
      html: `<span class="kmap-pin${hl ? " kmap-pin--hl" : ""}" style="--c: var(${token(p.discipline)})">${iconSvgString(DISC_ICON[p.discipline] ?? "bike", 16)}</span>`,
    });

  function drawRoutes(): void {
    routeLayer.clearLayers();
    const zoom = map.getZoom();
    for (const r of routes) {
      if (zoom < ROUTE_MIN_ZOOM && r.id !== highlighted) continue;
      const hl = r.id === highlighted;
      L.polyline(r.latlngs as unknown as Leaflet.LatLngExpression[], { color: resolveColor(token(r.discipline)), weight: hl ? 5 : 3, opacity: hl ? 0.95 : 0.65, interactive: false }).addTo(routeLayer);
    }
  }

  const emitViewport = debounce(() => opts.onViewport?.(boundsToBbox(map.getBounds()), map.getZoom()), 300);
  map.on("moveend", emitViewport);
  map.on("zoomend", drawRoutes);
  map.whenReady(() => emitViewport());

  return {
    setTrack(latlngs, discipline, trackOpts) {
      trackLine?.remove();
      trackLine = null;
      if (!latlngs || latlngs.length < 2) return;
      const line = L.polyline(latlngs as unknown as Leaflet.LatLngExpression[], { color: resolveColor(token(discipline)), weight: 5, opacity: 0.95, lineJoin: "round" }).addTo(map);
      line.on("mousemove", (e: Leaflet.LeafletMouseEvent) => opts.onTrackHover?.([e.latlng.lat, e.latlng.lng]));
      line.on("mouseout", () => opts.onTrackHover?.(null));
      trackLine = line;
      if (trackOpts?.fit !== false) map.fitBounds(line.getBounds(), { padding: [30, 30] });
    },
    fitTrack() { if (trackLine) map.fitBounds(trackLine.getBounds(), { padding: [30, 30] }); },
    setPois(pois) {
      poiLayer.clearLayers();
      for (const p of pois) {
        const icon = L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13], html: `<span class="kmap-cp">${iconSvgString(POI_ICON[p.kind], 14)}</span>` });
        const m = L.marker([p.lat, p.lon], { icon, title: p.name, alt: p.name, keyboard: true });
        const tip = document.createElement("span");
        tip.textContent = p.name;                              // textContent: название не интерпретируется как HTML
        m.bindTooltip(tip, { direction: "top", offset: [0, -10] });
        m.addTo(poiLayer);
      }
    },
    setEditorWaypoints(waypoints, onDragEnd) {
      editorLayer.clearLayers();
      waypoints.forEach((w, i) => {
        const icon = L.divIcon({ className: "", iconSize: [28, 28], iconAnchor: [14, 14], html: `<span class="kmap-wp">${i + 1}</span>` });
        const m = L.marker([w.lat, w.lon], { icon, draggable: !!onDragEnd, keyboard: true });
        if (onDragEnd) m.on("dragend", () => { const p = m.getLatLng(); onDragEnd(w.id, [p.lat, p.lng]); });
        m.addTo(editorLayer);
      });
    },
    setCursor(ll) {
      if (!ll) { cursorMarker?.remove(); cursorMarker = null; return; }
      if (!cursorMarker) cursorMarker = L.circleMarker(ll as unknown as Leaflet.LatLngExpression, { radius: 8, weight: 3, color: resolveColor("--bg"), fillColor: resolveColor("--accent"), fillOpacity: 1, interactive: false }).addTo(map);
      else cursorMarker.setLatLng(ll as unknown as Leaflet.LatLngExpression);
    },
    setSegment(latlngs) {
      segmentLine?.remove();
      segmentLine = null;
      if (latlngs && latlngs.length > 1) segmentLine = L.polyline(latlngs as unknown as Leaflet.LatLngExpression[], { color: resolveColor("--fg"), weight: 9, opacity: 0.9, interactive: false }).addTo(map);
    },
    setPoints(points) {
      cluster.clearLayers();
      markers.clear();
      const layers: Leaflet.Marker[] = [];
      for (const p of points) {
        const marker = L.marker([p.lat, p.lon], { icon: pinIcon(p, p.id === highlighted), title: p.title, alt: p.title, keyboard: true, riseOnHover: true });
        marker.on("click", () => opts.onSelect?.(p.id));
        marker.on("mouseover", () => opts.onHover?.(p.id));
        marker.on("mouseout", () => opts.onHover?.(null));
        markers.set(p.id, { marker, point: p });
        layers.push(marker);
      }
      cluster.addLayers(layers);
    },
    setRoutes(next) { routes = next; drawRoutes(); },
    highlight(id) {
      if (id === highlighted) return;
      const prev = highlighted && markers.get(highlighted);
      highlighted = id;
      if (prev) { prev.marker.setIcon(pinIcon(prev.point, false)); prev.marker.setZIndexOffset(0); }
      const cur = id ? markers.get(id) : undefined;
      if (cur) { cur.marker.setIcon(pinIcon(cur.point, true)); cur.marker.setZIndexOffset(1000); }
      drawRoutes();
    },
    fitToPoints() {
      const pts = [...markers.values()].map((m) => m.marker.getLatLng());
      if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 12 });
    },
    setView(center, zoom) { map.setView(center as unknown as Leaflet.LatLngExpression, zoom); },
    invalidateSize() { map.invalidateSize(); },
    refreshTheme() { drawRoutes(); },
    destroy() { emitViewport.cancel(); map.remove(); markers.clear(); },
  };
}
