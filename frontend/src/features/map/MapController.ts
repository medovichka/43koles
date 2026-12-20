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
import { trackArrowGeoJson, type TrackAnchor } from "./layers";
import { loadMapLibre } from "./maplibre-loader";

/**
 * Самодельные векторные тайлы «Киров + 7 км» (tileserver-gl, контейнер «tiles»): стиль
 * собран из PBF с удалёнными военными объектами (military=*, landuse=military,
 * building=military/bunker). VITE_MAP_STYLE — переопределение URL стиля (например, при
 * другом хосте тайлов).
 */
export const KIROV_CENTER: LatLng = [58.6035, 49.6679];
/** Кировская область ([south, west], [north, east]): дальше области карту нельзя ни сдвинуть, ни отдалить. */
/**
 * 4 точки = bbox сборки тайлов (44.0,54.5,56.0,61.7) в порядке MapLibre [lat, lon]:
 * [[S,W],[N,E]]. Должны совпадать с BBOX в scripts/up.sh и с metadata.bounds MBTiles.
 */
export const KIROV_BOUNDS: [[number, number], [number, number]] = [[54.5, 44.0], [61.7, 56.0]];
export const ROUTE_MIN_ZOOM = 6;
const DEFAULT_ZOOM = 12;
/** В формате [lng, lat] для MapLibre LngLatBounds. */
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [KIROV_BOUNDS[0][1], KIROV_BOUNDS[0][0]],
  [KIROV_BOUNDS[1][1], KIROV_BOUNDS[1][0]],
];

const isDarkTheme = () => document.documentElement.getAttribute("data-theme") !== "light";

/**
 * Принудительно ставим текущий origin (https://…) и префикс /tiles/.
 * tileserver-gl за handle_path не знает про префикс и внешний TLS и отдаёт источники как
 * http://…/data/… → Mixed Content или SPA-fallback (HTML вместо TileJSON) → чёрная карта.
 */
export function fixTileUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl, location.origin);
    const sameHost = u.hostname === location.hostname;
    if (sameHost && (u.pathname.startsWith("/data/") || u.pathname.startsWith("/styles/"))) {
      return `${location.origin}/tiles${u.pathname}${u.search}`;
    }
    if (sameHost && u.protocol !== location.protocol) {
      return `${location.origin}${u.pathname}${u.search}`;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

/** Локальный векторный стиль на случай, если tileserver-gl не отдал style JSON (но отдаёт .pbf). */
function fallbackVectorStyle(dark: boolean): MapLibreGL.StyleSpecification {
  const c = dark
    ? { bg: "#0f1722", wood: "#132920", water: "#102a43", roadMinor: "#2b3749", roadMajor: "#475569", roadMain: "#64748b", bld: "#1e293b" }
    : { bg: "#f4f5f7", wood: "#d9ead3", water: "#b8d9f0", roadMinor: "#ffffff", roadMajor: "#fca5a5", roadMain: "#cbd5e1", bld: "#dde1e7" };
  return {
    version: 8,
    sources: {
      kirov: {
        type: "vector",
        tiles: [`${location.origin}/tiles/data/kirov/{z}/{x}/{y}.pbf`],
        minzoom: 5,
        maxzoom: 14,
      },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": c.bg } },
      { id: "wood", type: "fill", source: "kirov", "source-layer": "landcover", filter: ["==", "class", "wood"], paint: { "fill-color": c.wood } },
      { id: "water", type: "fill", source: "kirov", "source-layer": "water", paint: { "fill-color": c.water } },
      { id: "waterway", type: "line", source: "kirov", "source-layer": "waterway", paint: { "line-color": c.water, "line-width": 2 } },
      { id: "building", type: "fill", source: "kirov", "source-layer": "building", minzoom: 13, paint: { "fill-color": c.bld } },
      { id: "road-minor", type: "line", source: "kirov", "source-layer": "transportation", filter: ["in", "class", "residential", "unclassified", "living_street", "service"], paint: { "line-color": c.roadMinor, "line-width": 1.5 } },
      { id: "road-major", type: "line", source: "kirov", "source-layer": "transportation", filter: ["in", "class", "secondary", "tertiary"], paint: { "line-color": c.roadMajor, "line-width": 2.5 } },
      { id: "road-main", type: "line", source: "kirov", "source-layer": "transportation", filter: ["in", "class", "motorway", "trunk", "primary"], paint: { "line-color": c.roadMain, "line-width": 3.5 } },
    ],
  } as MapLibreGL.StyleSpecification;
}

/**
 * Загружает стиль tileserver-gl и нормализует источники. Для vector-источников TileJSON больше не
 * используется вовсе: подставляем прямые тайлы /tiles/data/kirov/{z}/{x}/{y}.pbf — так ни http://,
 * ни отсутствующий префикс не могут сломать карту.
 */
async function resolveStyle(): Promise<MapLibreGL.StyleSpecification | string> {
  if (import.meta.env.VITE_MAP_STYLE) return styleUrl();     // явное переопределение — как есть
  try {
    const res = await fetch(styleUrl(), { cache: "no-cache" });
    const ct = res.headers.get("content-type") ?? "";
    if (!res.ok || !ct.includes("json")) return fallbackVectorStyle(isDarkTheme());
    const spec = (await res.json()) as MapLibreGL.StyleSpecification;
    for (const src of Object.values(spec.sources ?? {})) {
      const s = src as { type?: string; url?: string; tiles?: string[]; minzoom?: number; maxzoom?: number };
      if (s.type === "vector") {
        delete s.url;                                                     // без TileJSON
        s.tiles = [`${location.origin}/tiles/data/kirov/{z}/{x}/{y}.pbf`];
        s.minzoom ??= 5;
        s.maxzoom ??= 14;
      } else {
        if (s.url) s.url = fixTileUrl(s.url);
        if (Array.isArray(s.tiles)) s.tiles = s.tiles.map(fixTileUrl);
      }
    }
    return spec;
  } catch {
    return fallbackVectorStyle(isDarkTheme());
  }
}

const styleUrl = (): string => {
  const env = import.meta.env.VITE_MAP_STYLE as string | undefined;
  if (env) return env;
  // style.json, а не kirov-dark.json: по .json tileserver-gl отдаёт СВОЙ растровый TileJSON
  // (format:"png"), который без GPU рендерится чёрным. Наш vector-стиль лежит на .../style.json.
  return `/tiles/styles/${isDarkTheme() ? "kirov-dark" : "kirov-light"}/style.json`;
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
  /** Опорные точки трека: между соседними парой рисуются две стрелки на 1/3 и 2/3 пути. */
  setTrackAnchors(anchors: readonly TrackAnchor[]): void;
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
    minZoom: 11,                      // весь Киров в кадре; глубже не отдаляем
    maxZoom: 18,
    renderWorldCopies: false,         // без копий мира по горизонтали
    transformRequest: (reqUrl: string) => ({ url: fixTileUrl(reqUrl) }),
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
  let trackArrowsData: GeoJSON.FeatureCollection = emptyFC();
  let trackLatLngs: readonly LatLng[] = [];
  let trackAnchors: readonly TrackAnchor[] = [];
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
    if (!map.getSource("track-arrows")) map.addSource("track-arrows", { type: "geojson", data: trackArrowsData });
    else (map.getSource("track-arrows") as MapLibreGL.GeoJSONSource).setData(trackArrowsData);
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
    if (!map.hasImage("track-arrow")) {
      const canvas = document.createElement("canvas");
      canvas.width = 32; canvas.height = 32;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.moveTo(16, 3); ctx.lineTo(28, 27); ctx.lineTo(16, 21); ctx.lineTo(4, 27);
        ctx.closePath(); ctx.fill();
        map.addImage("track-arrow", ctx.getImageData(0, 0, 32, 32), { sdf: true, pixelRatio: 2 });
      }
    }
    if (!map.getLayer("track-arrows")) {
      map.addLayer({
        id: "track-arrows", type: "symbol", source: "track-arrows",
        layout: {
          "icon-image": "track-arrow",
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-pitch-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.7, 14, 1, 17, 1.25],
        },
        paint: { "icon-color": fgC, "icon-halo-color": bgC, "icon-halo-width": 1.2, "icon-halo-blur": 0.3 },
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
    // Первая опорная точка — старт события: отдельный вид и подпись, чтобы это было видно на карте
    el.className = idx === 0 ? "kmap-wp kmap-wp--start" : "kmap-wp";
    el.textContent = idx === 0 ? "С" : String(idx + 1);
    el.title = idx === 0 ? "Старт" : `Точка ${idx + 1}`;
    return el;
  }

  function updateTrackArrows(): void {
    trackArrowsData = trackLatLngs.length >= 2
      ? trackArrowGeoJson(trackLatLngs, { anchors: trackAnchors })
      : emptyFC();
    (map.getSource("track-arrows") as MapLibreGL.GeoJSONSource | undefined)?.setData(trackArrowsData);
  }

  return {
    setTrack(latlngs, discipline, trackOpts) {
      trackLatLngs = latlngs ?? [];
      trackData = (latlngs && latlngs.length >= 2)
        ? { type: "FeatureCollection", features: [{ type: "Feature", properties: { discipline }, geometry: { type: "LineString", coordinates: latlngs.map(toLngLat) } }] }
        : emptyFC();
      const src = map.getSource("track") as MapLibreGL.GeoJSONSource | undefined;
      if (src) src.setData(trackData);
      updateTrackArrows();
      if (trackOpts?.fit !== false && latlngs && latlngs.length >= 2) {
        const coords = latlngs.map(toLngLat);
        const b = new ml.LngLatBounds(coords[0], coords[0]);
        for (const c of coords) b.extend(c);
        map.fitBounds(b, { padding: 30 });
      }
    },
    setTrackAnchors(anchors) {
      trackAnchors = anchors;
      updateTrackArrows();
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
