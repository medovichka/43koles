/**
 * Фасад над картографическим движком (раздел 7.3): остальной код не знает про MapLibre GL
 * и работает с интерфейсом MapController. Все координаты на границе фасада — [lat, lng]
 * (см. shared/lib/coords); внутри конвертируются в [lng, lat] (GeoJSON/MapLibre).
 *
 * Замена Leaflet: MapLibre GL рендерит векторные тайлы через WebGL, что задействует GPU
 * сервера (GTX 750). Никаких публичных OSM-тайлов и атрибуций Leaflet — тайлы self-hosted
 * (tileserver-gl, контейнер «tiles»), военные объекты вырезаны на этапе сборки PBF.
 */
import type * as MapLibreGL from "maplibre-gl";
import type { LatLng } from "../../shared/lib/coords";
import { debounce } from "../route-editor/latest-runner";
import { loadMapLibre } from "./maplibre-loader";

/**
 * Самодельные векторные тайлы «Киров + 7 км» (tileserver-gl, контейнер «tiles»): стиль
 * собран из PBF с удалёнными военными объектами (military=*, landuse=military,
 * building=military/bunker). VITE_MAP_STYLE — переопределение URL стиля (например, при
 * другом хосте тайлов).
 */
export const KIROV_CENTER: LatLng = [58.6035, 49.6679];
/**
 * Границы камеры — Киров + ~7 км ([south, west], [north, east]). Должны совпадать с BBOX во всех
 * скриптах (setup-map.sh / build-tiles.sh / valhalla-up.sh / init-valhalla.sh): тайлы и граф Valhalla
 * строятся ровно по этому прямоугольнику, за его краем карта была бы пустой.
 */
export const KIROV_BOUNDS: [[number, number], [number, number]] = [[58.540, 49.551], [58.667, 49.789]];
export const ROUTE_MIN_ZOOM = 9;
const DEFAULT_ZOOM = 12;
/** Весь город помещается на zoom 11; ниже не отдаляем (тайлы города на z5–10 не нужны). */
const MIN_ZOOM = 11;
/** В формате [lng, lat] для MapLibre LngLatBounds. */
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [KIROV_BOUNDS[0][1], KIROV_BOUNDS[0][0]],
  [KIROV_BOUNDS[1][1], KIROV_BOUNDS[1][0]],
];

/**
 * Tiles/tileserver-gl живёт за прокси по префиксу /tiles/ (Caddy handle_path снимает его перед
 * tileserver-gl). Если какой-то URL в стиле придёт без префикса (/data/..., /styles/...), тайлы
 * попадут в SPA-fallback и карта останется пустой — дописываем префикс на клиенте.
 */
export function withTilesPrefix(rawUrl: string): string {
  try {
    const u = new URL(rawUrl, location.origin);
    if (u.origin !== location.origin) return rawUrl;                 // внешний TileJSON/тайлы не трогаем
    if (u.pathname.startsWith("/data/")) return `${u.origin}/tiles${u.pathname}${u.search}`;      // /tiles/data/…
    if (u.pathname.startsWith("/styles/")) return `${u.origin}/tiles${u.pathname}${u.search}`;    // /tiles/styles/…
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

/** Загружает стиль и правит URL источников; недоступный/не-JSON стиль → пустая подложка + оверлеи. */
async function resolveStyle(): Promise<MapLibreGL.StyleSpecification | string> {
  const url = styleUrl();
  try {
    const res = await fetch(url, { cache: "no-cache" });
    const ct = res.headers.get("content-type") ?? "";
    if (!res.ok || !ct.includes("json")) return BLANK_STYLE;   // прокси отдал index.html — не стиль
    const spec = (await res.json()) as MapLibreGL.StyleSpecification;
    for (const src of Object.values(spec.sources ?? {})) {
      const s = src as { url?: string; tiles?: string[] };
      if (s.url && !s.url.startsWith("mbtiles://")) s.url = withTilesPrefix(s.url);
      if (Array.isArray(s.tiles)) s.tiles = s.tiles.map(withTilesPrefix);
    }
    return spec;
  } catch {
    return BLANK_STYLE;
  }
}

const styleUrl = (): string => {
  const env = import.meta.env.VITE_MAP_STYLE as string | undefined;
  if (env) return env;
  const isDark = document.documentElement.getAttribute("data-theme") !== "light";
  return `/tiles/styles/${isDark ? "kirov-dark" : "kirov-light"}.json`;
};

/** Пустой стиль для тестов/офлайн-режима (opts.tiles === false). */
const BLANK_STYLE: MapLibreGL.StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "bg", type: "background", paint: { "background-color": "#0f1722" } }],
};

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
  /** Векторный стиль по умолчанию подключается всегда; false — для тестов/офлайн-режима */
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

const token = (code: string) => (["road", "mtb", "gravel"].includes(code) ? `--disc-${code}` : "--accent");

/** Значение CSS-токена (RGB-триплет) → строка rgb() для paint-выражений (var() в GL-стиле не читается). */
export function resolveColor(cssVar: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
  return v ? `rgb(${v.split(/\s+/).join(",")})` : "#38bdf8";
}

type AnyMap = MapLibreGL.Map & { painter?: { context?: { gl?: WebGLRenderingContext } } };

/** [lat, lng] → [lng, lat] для GeoJSON/MapLibre. */
const toLngLat = (p: LatLng): [number, number] => [p[1], p[0]];

/** Доступен ли WebGL (MapLibre 5 удалил isSupported из публичного API). */
function hasWebGL(): boolean {
  try {
    const probe = document.createElement("canvas");
    return !!(probe.getContext("webgl2") || probe.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Пустая GeoJSON FeatureCollection. */
const emptyFC = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [] });

export async function createMapController(el: HTMLElement, opts: MapOptions = {}): Promise<MapController> {
  const ml = await loadMapLibre();
  // В maplibre-gl 5 нет isSupported: проверяем доступность WebGL сами (создаём временный canvas)
  if (!hasWebGL()) {
    throw new Error("WebGL недоступен — MapLibre GL не может инициализироваться (проверьте GPU/драйвер)");
  }
  const c = opts.center ?? KIROV_CENTER;
  const initialStyle = opts.tiles !== false ? await resolveStyle() : BLANK_STYLE;
  const map = new ml.Map({
    container: el,
    style: initialStyle,
    center: toLngLat(c),
    zoom: opts.zoom ?? DEFAULT_ZOOM,
    minZoom: MIN_ZOOM,               // на этом зуме видна вся область тайлов; глубже не отдаляем
    maxZoom: 18,
    renderWorldCopies: false,        // без копий мира по горизонтали
    transformRequest: (reqUrl: string) => ({ url: withTilesPrefix(reqUrl) }),
    maxBounds: MAX_BOUNDS,
    attributionControl: false,        // без плашек Leaflet/MapLibre: тайлы self-hosted, атрибуция — в README
    // В MapLibre 5 контекстные опции переехали в canvasContextAttributes
    canvasContextAttributes: { antialias: true, failIfMajorPerformanceCaveat: false },
  }) as AnyMap;

  // Диагностика GPU: выводит строку рендерера, чтобы убедиться, что задействован GTX 750,
  // а не софтверный растеризатор. Для аппаратного ускорения браузер должен запускаться с
  // включённой WebGL (Chrome/Chromium: --enable-webgl --use-gl=desktop --ignore-gpu-blocklist).
  map.on("load", () => {
    try {
      const gl = map.painter?.context?.gl;
      if (gl) {
        const dbg = gl.getExtension("WEBGL_debug_renderer_info");
        const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        // eslint-disable-next-line no-console
        console.info(`[map] WebGL renderer: ${renderer}`);
      }
    } catch { /* диагностика не критична */ }
  });

  // ---- Динамическое состояние оверлеев (переживает смену стиля) ----
  let pointsData: GeoJSON.FeatureCollection = emptyFC();
  let routesData: GeoJSON.FeatureCollection = emptyFC();
  let trackData: GeoJSON.FeatureCollection = emptyFC();
  let segmentData: GeoJSON.FeatureCollection = emptyFC();
  let cursorData: GeoJSON.FeatureCollection = emptyFC();
  let poisData: GeoJSON.FeatureCollection = emptyFC();
  let highlighted: string | null = null;

  // DOM-маркеры (POI, опорные точки) — живут поверх canvas, смену стиля переживают.
  const poiMarkers: MapLibreGL.Marker[] = [];
  const wpMarkers: MapLibreGL.Marker[] = [];
  const hoverPopup = new ml.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: "kmap-tip" });
  let trackHoverOn = false;

  /** Добавляет источники и слои оверлеев. Идемпотентно: вызывается после style.load. */
  function applyOverlays(): void {
    if (!map.getSource("events")) {
      map.addSource("events", { type: "geojson", data: pointsData, cluster: true, clusterMaxZoom: 16, clusterRadius: 50 });
    } else {
      (map.getSource("events") as MapLibreGL.GeoJSONSource).setData(pointsData);
    }
    if (!map.getSource("routes")) map.addSource("routes", { type: "geojson", data: routesData });
    else (map.getSource("routes") as MapLibreGL.GeoJSONSource).setData(routesData);
    if (!map.getSource("track")) map.addSource("track", { type: "geojson", data: trackData });
    else (map.getSource("track") as MapLibreGL.GeoJSONSource).setData(trackData);
    if (!map.getSource("segment")) map.addSource("segment", { type: "geojson", data: segmentData });
    else (map.getSource("segment") as MapLibreGL.GeoJSONSource).setData(segmentData);
    if (!map.getSource("cursor")) map.addSource("cursor", { type: "geojson", data: cursorData });
    else (map.getSource("cursor") as MapLibreGL.GeoJSONSource).setData(cursorData);
    if (!map.getSource("pois")) map.addSource("pois", { type: "geojson", data: poisData });
    else (map.getSource("pois") as MapLibreGL.GeoJSONSource).setData(poisData);

    const roadC = resolveColor("--disc-road");
    const mtbC = resolveColor("--disc-mtb");
    const gravelC = resolveColor("--disc-gravel");
    const accentC = resolveColor("--accent");
    const discMatch: MapLibreGL.ExpressionSpecification = ["match", ["get", "discipline"], "road", roadC, "mtb", mtbC, "gravel", gravelC, accentC];
    const fgC = resolveColor("--fg");
    const bgC = resolveColor("--bg");

    // --- События: кластеры + точки ---
    if (!map.getLayer("events-clusters")) {
      map.addLayer({
        id: "events-clusters", type: "circle", source: "events", filter: ["has", "cluster_id"],
        paint: {
          "circle-color": accentC, "circle-radius": ["step", ["get", "point_count"], 16, 50, 22, 100, 28],
          "circle-stroke-color": bgC, "circle-stroke-width": 2, "circle-opacity": 0.85,
        },
      });
      // Число в кластере не показываем: это потребовало бы glyph-сервер (внешняя зависимость).
      // Плотность передаётся радиусом круга (step по point_count).
    }
    if (!map.getLayer("events-unclustered")) {
      map.addLayer({
        id: "events-unclustered", type: "circle", source: "events", filter: ["!", ["has", "cluster_id"]],
        paint: {
          "circle-color": discMatch, "circle-radius": 7,
          "circle-stroke-color": bgC, "circle-stroke-width": 1.5, "circle-opacity": 0.95,
        },
      });
      // Halo для выделенного события (фильтр обновляется в highlight()).
      map.addLayer({
        id: "events-highlight", type: "circle", source: "events", filter: ["!", ["has", "cluster_id"]],
        paint: {
          "circle-radius": 13, "circle-color": accentC, "circle-opacity": 0.0,
          "circle-stroke-color": accentC, "circle-stroke-width": ["match", ["get", "__hl"], 1, 3, 0],
        },
      });
    }

    // --- Маршруты (превью): линии с зум-гейтингом + выделение поверх ---
    if (!map.getLayer("routes")) {
      map.addLayer({
        id: "routes", type: "line", source: "routes", minzoom: ROUTE_MIN_ZOOM,
        layout: { "line-join": "round" },
        paint: { "line-color": discMatch, "line-width": 3, "line-opacity": 0.65 },
      });
    }
    if (!map.getLayer("routes-highlight")) {
      map.addLayer({
        id: "routes-highlight", type: "line", source: "routes",
        layout: { "line-join": "round" },
        paint: { "line-color": discMatch, "line-width": 5, "line-opacity": 0.95 },
      });
    }

    // --- Трек + сегмент + курсор ---
    if (!map.getLayer("track")) {
      map.addLayer({
        id: "track", type: "line", source: "track",
        layout: { "line-join": "round" },
        paint: { "line-color": discMatch, "line-width": 5, "line-opacity": 0.95 },
      });
    }
    if (!map.getLayer("segment")) {
      map.addLayer({
        id: "segment", type: "line", source: "segment",
        layout: { "line-join": "round" },
        paint: { "line-color": fgC, "line-width": 9, "line-opacity": 0.9 },
      });
    }
    if (!map.getLayer("cursor")) {
      map.addLayer({
        id: "cursor", type: "circle", source: "cursor",
        paint: { "circle-radius": 8, "circle-stroke-color": bgC, "circle-stroke-width": 3, "circle-color": accentC, "circle-opacity": 1 },
      });
    }

    // Перевешиваем обработчики трека (слои пересоздаются при смене стиля).
    bindTrackHover();
    // Заново применяем текущее выделение к фильтрам/данным.
    applyHighlightFilters();
  }

  function bindTrackHover(): void {
    if (trackHoverOn) return;
    if (!map.getLayer("track")) return;
    trackHoverOn = true;
    map.on("mousemove", "track", (e: MapLibreGL.MapMouseEvent & { features?: MapLibreGL.MapGeoJSONFeature[] }) => {
      if (e.lngLat) opts.onTrackHover?.([e.lngLat.lat, e.lngLat.lng]);
    });
    map.on("mouseleave", "track", () => opts.onTrackHover?.(null));
  }

  /** Обновляет фильтры выделения маршрутов и маркер-«__hl» у событий. */
  function applyHighlightFilters(): void {
    if (!map.getLayer("routes-highlight")) return;
    const id = highlighted ?? "";
    map.setFilter("routes-highlight", ["==", ["get", "id"], id]);
    // Для событий: проставляем флаг __hl в данных и обновляем источник.
    for (const f of pointsData.features) (f.properties as Record<string, unknown>)["__hl"] = f.id === id ? 1 : 0;
    (map.getSource("events") as MapLibreGL.GeoJSONSource | undefined)?.setData(pointsData);
  }

  map.on("style.load", applyOverlays);

  // Стиль/тайлы недоступны (tileserver-gl не поднят, kirov.mbtiles не собран, прокси отдаёт HTML):
  // без этого style.load не срабатывает и не рисуется даже собственные оверлеи (маркеры, треки).
  let fellBack = false;
  map.on("error", (ev: MapLibreGL.ErrorEvent) => {
    const msg = String((ev as { error?: { message?: string } })?.error?.message ?? "");
    const src = (ev as { sourceId?: string }).sourceId;
    if (fellBack || src !== undefined) return;      // ошибки отдельных тайлов не трогаем
    if (/style|json|fetch|404|Failed to load/i.test(msg)) {
      fellBack = true;
      // eslint-disable-next-line no-console
      console.warn(`[map] стиль недоступен (${msg}) — переключаюсь на пустую подложку`);
      map.setStyle(BLANK_STYLE);                    // style.load → applyOverlays
    }
  });

  // --- Интеракция с событиями ---
  map.on("click", "events-unclustered", (e) => {
    const f = e.features?.[0];
    if (f && f.id != null) opts.onSelect?.(String(f.id));
  });
  map.on("mouseenter", "events-unclustered", () => { map.getCanvas().style.cursor = "pointer"; });
  map.on("mouseleave", "events-unclustered", () => { map.getCanvas().style.cursor = ""; });
  map.on("mousemove", "events-unclustered", (e) => {
    const f = e.features?.[0];
    if (!f || e.lngLat == null) return;
    hoverPopup.setLngLat(e.lngLat).setHTML(String((f.properties as { title?: string })?.title ?? "")).addTo(map);
    if (f.id != null) opts.onHover?.(String(f.id));
  });
  map.on("mouseleave", "events-unclustered", () => { hoverPopup.remove(); opts.onHover?.(null); });

  map.on("click", "events-clusters", (e) => {
    const f = e.features?.[0];
    const clusterId = f?.properties?.cluster_id as number | undefined;
    if (clusterId == null || e.lngLat == null) return;
    const src = map.getSource("events") as MapLibreGL.GeoJSONSource | undefined;
    const center = e.lngLat;
    void src?.getClusterExpansionZoom(clusterId).then(
      (zoom) => map.easeTo({ center, zoom }),
      () => { /* кластер уже раскрыт/устарел — ничего не делаем */ },
    );
  });

  if (opts.onMapClick) {
    map.on("click", (e) => { if (e.lngLat) opts.onMapClick!([e.lngLat.lat, e.lngLat.lng]); });
  }

  const emitViewport = debounce(() => {
    const b = map.getBounds();
    opts.onViewport?.(`${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`, map.getZoom());
  }, 300);
  map.on("moveend", emitViewport);
  map.on("load", () => emitViewport());

  // --- DOM-маркеры POI (SVG-иконки + тултип, как в Leaflet-версии) ---
  function buildPoiEl(p: MapPoi): HTMLElement {
    const el = document.createElement("span");
    el.className = "kmap-cp";
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", p.name);
    el.textContent = poiGlyph(p.kind);
    return el;
  }
  // Глифы Unicode вместо SVG-спрайта: не требуют async-загрузки изображения в стиль.
  function poiGlyph(k: PoiKind): string {
    return { checkpoint: "⚑", feed: "☕", water: "💧", danger: "⚠", poi: "★" }[k];
  }

  function buildWaypointEl(idx: number): HTMLElement {
    const el = document.createElement("span");
    el.className = "kmap-wp";
    el.textContent = String(idx + 1);
    return el;
  }

  return {
    setTrack(latlngs, discipline, trackOpts) {
      trackData = (latlngs && latlngs.length >= 2)
        ? { type: "FeatureCollection", features: [{ type: "Feature", properties: { discipline }, geometry: { type: "LineString", coordinates: latlngs.map(toLngLat) } }] }
        : emptyFC();
      const src = map.getSource("track") as MapLibreGL.GeoJSONSource | undefined;
      if (src) src.setData(trackData);
      if (trackOpts?.fit !== false && latlngs && latlngs.length >= 2) {
        const coords = latlngs.map(toLngLat);
        const b = new ml.LngLatBounds(coords[0], coords[0]);
        for (const c of coords) b.extend(c);
        map.fitBounds(b, { padding: 30 });
      }
    },
    fitTrack() {
      const f = trackData.features[0];
      if (!f) return;
      const coords = (f.geometry as GeoJSON.LineString).coordinates as [number, number][];
      if (coords.length < 2) return;
      const b = new ml.LngLatBounds(coords[0], coords[0]);
      for (const c of coords) b.extend(c);
      map.fitBounds(b, { padding: 30 });
    },
    setPois(pois) {
      poisData = { type: "FeatureCollection", features: pois.map((p) => ({ type: "Feature", properties: { kind: p.kind, name: p.name }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } })) };
      for (const m of poiMarkers) m.remove();
      poiMarkers.length = 0;
      for (const p of pois) {
        const m = new ml.Marker({ element: buildPoiEl(p) }).setLngLat([p.lon, p.lat]).addTo(map);
        const tip = document.createElement("span");
        tip.textContent = p.name;
        m.setPopup(new ml.Popup({ offset: 16 }).setDOMContent(tip));
        poiMarkers.push(m);
      }
    },
    setEditorWaypoints(waypoints, onDragEnd) {
      for (const m of wpMarkers) m.remove();
      wpMarkers.length = 0;
      waypoints.forEach((w, i) => {
        const m = new ml.Marker({ element: buildWaypointEl(i), draggable: !!onDragEnd }).setLngLat([w.lon, w.lat]).addTo(map);
        if (onDragEnd) m.on("dragend", () => { const ll = m.getLngLat(); onDragEnd(w.id, [ll.lat, ll.lng]); });
        wpMarkers.push(m);
      });
    },
    setCursor(ll) {
      cursorData = ll ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: toLngLat(ll) } }] } : emptyFC();
      (map.getSource("cursor") as MapLibreGL.GeoJSONSource | undefined)?.setData(cursorData);
    },
    setSegment(latlngs) {
      segmentData = (latlngs && latlngs.length > 1)
        ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: latlngs.map(toLngLat) } }] }
        : emptyFC();
      (map.getSource("segment") as MapLibreGL.GeoJSONSource | undefined)?.setData(segmentData);
    },
    setPoints(points) {
      pointsData = {
        type: "FeatureCollection",
        features: points.map((p) => ({
          type: "Feature" as const,
          id: p.id,
          properties: { discipline: p.discipline, title: p.title, __hl: p.id === highlighted ? 1 : 0 },
          geometry: { type: "Point" as const, coordinates: [p.lon, p.lat] },
        })),
      };
      (map.getSource("events") as MapLibreGL.GeoJSONSource | undefined)?.setData(pointsData);
    },
    setRoutes(next) {
      routesData = {
        type: "FeatureCollection",
        features: next.map((r) => ({
          type: "Feature" as const,
          id: r.id,
          properties: { discipline: r.discipline, id: r.id },
          geometry: { type: "LineString" as const, coordinates: r.latlngs.map(toLngLat) },
        })),
      };
      (map.getSource("routes") as MapLibreGL.GeoJSONSource | undefined)?.setData(routesData);
      applyHighlightFilters();
    },
    highlight(id) {
      if (id === highlighted) return;
      highlighted = id;
      applyHighlightFilters();
    },
    fitToPoints() {
      const pts = pointsData.features;
      if (!pts.length) return;
      const c0 = (pts[0]!.geometry as GeoJSON.Point).coordinates as [number, number];
      const b = new ml.LngLatBounds(c0, c0);
      for (const f of pts) { const c = (f.geometry as GeoJSON.Point).coordinates as [number, number]; b.extend(c); }
      map.fitBounds(b, { padding: 40, maxZoom: 12 });
    },
    setView(center, zoom) { map.jumpTo({ center: toLngLat(center), zoom }); },
    invalidateSize() { map.resize(); },
    refreshTheme() {
      if (opts.tiles !== false && !import.meta.env.VITE_MAP_STYLE) {
        // style.load → applyOverlays пересоздаст оверлеи с новыми цветами
        void resolveStyle().then((s) => map.setStyle(s));
      } else {
        applyOverlays();            // только перекрасить (стиль фиксирован env-переменной)
      }
    },
    destroy() { emitViewport.cancel(); hoverPopup.remove(); for (const m of poiMarkers) m.remove(); for (const m of wpMarkers) m.remove(); map.remove(); },
  };
}
