import type { GeoJsonRoute, MapOut } from "../../shared/api/types.ts";
import { lonLatsToLatLngs, type LatLng } from "../../shared/lib/coords.ts";
import { cumulativeKm, haversineKm } from "../../shared/lib/geo.ts";
import { latLngAtKm } from "../elevation-chart/geometry.ts";

export interface MapPoint { id: string; lat: number; lon: number; title: string; discipline: string }
export interface MapRoute { id: string; latlngs: LatLng[]; discipline: string }

/** GeoJSON ответа → доменные точки/маршруты карты (единственное место перестановки [lon,lat] → [lat,lng]). */
export function mapOutToLayers(out: MapOut | undefined): { points: MapPoint[]; routes: MapRoute[] } {
  if (!out) return { points: [], routes: [] };
  const disc = new Map<string, string>();
  const points = out.features.map((f) => {
    disc.set(f.id, f.properties.discipline);
    return { id: f.id, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], title: f.properties.title, discipline: f.properties.discipline };
  });
  const routes = Object.entries(out.preview_routes).map(([id, g]) => ({ id, latlngs: lonLatsToLatLngs(g.coordinates), discipline: disc.get(id) ?? "road" }));
  return { points, routes };
}

/** GeoJSON маршрута (`/routes/{id}/geojson`) → вершины трека [lat,lng]. Берётся первая линия (feature с kind=track). */
export function trackFromGeoJson(geo: GeoJsonRoute | undefined): LatLng[] {
  const f = geo?.features.find((x) => x.geometry.type === "LineString");
  return f ? lonLatsToLatLngs(f.geometry.coordinates as Array<[number, number]>) : [];
}

/** Азимут касательной, градусы по часовой стрелке от севера (для icon-rotate MapLibre). */
function bearingDeg(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const lat1 = rad(a[0]), lat2 = rad(b[0]), dLon = rad(b[1] - a[1]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export interface TrackAnchor { lat: number; lon: number }
export interface TrackArrowOptions { spacingKm?: number; anchors?: readonly TrackAnchor[] }

/** Проекция точки на трек: ближайший километр и индекс сегмента (поиск только вперёд — порядок точек маршрута). */
function nearestKmOnTrack(points: readonly LatLng[], cum: readonly number[], target: LatLng, fromIdx: number): { km: number; idx: number } {
  const kx = Math.cos((target[0] * Math.PI) / 180) * 111.32;
  const ky = 110.54;
  let best = Infinity, bestKm = cum[Math.min(fromIdx, cum.length - 1)] ?? 0, bestIdx = Math.min(fromIdx, Math.max(0, points.length - 2));
  for (let i = Math.max(0, fromIdx); i < points.length - 1; i++) {
    const a = points[i]!, b = points[i + 1]!;
    const ax = (a[1] - target[1]) * kx, ay = (a[0] - target[0]) * ky;
    const bx = (b[1] - target[1]) * kx, by = (b[0] - target[0]) * ky;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const cx = ax + t * dx, cy = ay + t * dy, d2 = cx * cx + cy * cy;
    if (d2 < best) {
      best = d2;
      bestIdx = i;
      const c0 = cum[i] ?? 0, c1 = cum[i + 1] ?? c0;
      bestKm = c0 + t * (c1 - c0);
    }
  }
  return { km: bestKm, idx: bestIdx };
}

/** Стрелки направления вдоль трека: по две между каждой парой опорных точек либо с равным шагом по дистанции. */
export function trackArrowGeoJson(latlngs: readonly LatLng[], opts: TrackArrowOptions = {}): GeoJSON.FeatureCollection {
  if (latlngs.length < 2) return { type: "FeatureCollection", features: [] };
  const cum = cumulativeKm(latlngs);
  const total = cum[cum.length - 1] ?? 0;
  if (total <= 0) return { type: "FeatureCollection", features: [] };
  const arrowKms: number[] = [];
  if (opts.anchors && opts.anchors.length >= 2) {
    const anchorKms: number[] = [];
    let fromIdx = 0;
    for (const a of opts.anchors) {
      const r = nearestKmOnTrack(latlngs, cum, [a.lat, a.lon], fromIdx);
      anchorKms.push(r.km);
      fromIdx = r.idx;
    }
    for (let i = 0; i < anchorKms.length - 1; i++) {
      const a = anchorKms[i]!, b = anchorKms[i + 1]!;
      if (b - a > 1e-6) { arrowKms.push(a + (b - a) / 3, a + (2 * (b - a)) / 3); }
    }
  } else {
    const step = opts.spacingKm ?? Math.min(5, Math.max(1.2, total / 35));
    for (let km = step / 2; km < total; km += step) arrowKms.push(km);
  }
  const features: GeoJSON.Feature[] = [];
  for (const km of arrowKms) {
    const p = latLngAtKm(latlngs, cum, km);
    const a = latLngAtKm(latlngs, cum, Math.max(0, km - 0.05));
    const b = latLngAtKm(latlngs, cum, Math.min(total, km + 0.05));
    if (!p || !a || !b || haversineKm(a, b) < 1e-6) continue;
    features.push({
      type: "Feature",
      properties: { bearing: Math.round(bearingDeg(a, b) * 10) / 10 },
      geometry: { type: "Point", coordinates: [p[1], p[0]] },
    });
  }
  return { type: "FeatureCollection", features };
}
