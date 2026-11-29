import type { LatLng } from "./coords.ts";

export const EARTH_RADIUS_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Накопленная дистанция вдоль ломаной, км; cum[0] = 0. */
export function cumulativeKm(points: readonly LatLng[]): number[] {
  const out: number[] = [];
  let acc = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) acc += haversineKm(points[i - 1]!, points[i]!);
    out.push(acc);
  }
  return out;
}

/** Режим «прямые линии»: трек = опорные точки, соединённые отрезками. */
export function straightTrack(waypoints: readonly LatLng[]): { latlngs: LatLng[]; distanceKm: number } {
  const latlngs = waypoints.map((p) => [p[0], p[1]] as LatLng);
  const cum = cumulativeKm(latlngs);
  return { latlngs, distanceKm: cum.length ? cum[cum.length - 1]! : 0 };
}

/** Ближайшая вершина ломаной (равнопромежуточная проекция, метры). O(N): вызывать не чаще кадра. */
export function nearestVertex(points: readonly LatLng[], target: LatLng): { index: number; distM: number } {
  if (points.length === 0) return { index: -1, distM: Infinity };
  const kx = Math.cos(rad(target[0])) * 111_320;
  const ky = 110_540;
  let best = Infinity;
  let idx = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const dx = (p[1] - target[1]) * kx;
    const dy = (p[0] - target[0]) * ky;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) {
      best = d2;
      idx = i;
    }
  }
  return { index: idx, distM: Math.sqrt(best) };
}
