/** Поиск по накопленной дистанции: бинарный поиск за O(log N) (раздел 7.3). Чистые функции, без DOM. */
import type { LatLng } from "../../shared/lib/coords.ts";
import { nearestVertex } from "../../shared/lib/geo.ts";

/** Первый индекс i, для которого arr[i] >= x (arr отсортирован по возрастанию). arr.length, если такого нет. */
export function lowerBound(arr: ArrayLike<number>, x: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((arr[mid] as number) < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function nearestIndex(arr: ArrayLike<number>, x: number): number {
  if (arr.length === 0) return -1;
  const i = lowerBound(arr, x);
  if (i === 0) return 0;
  if (i === arr.length) return arr.length - 1;
  return x - (arr[i - 1] as number) <= (arr[i] as number) - x ? i - 1 : i;
}

/** Точка трека на километре `km` (линейная интерполяция между вершинами). */
export function latLngAtKm(points: readonly LatLng[], cum: ArrayLike<number>, km: number): LatLng | null {
  const n = points.length;
  if (n === 0) return null;
  if (n === 1 || km <= (cum[0] as number)) return points[0]!;
  if (km >= (cum[n - 1] as number)) return points[n - 1]!;
  const i = lowerBound(cum, km);
  const a = points[i - 1]!;
  const b = points[i]!;
  const span = (cum[i] as number) - (cum[i - 1] as number);
  const t = span > 0 ? (km - (cum[i - 1] as number)) / span : 0;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Высота профиля на километре `km`; profile — [[km, ele], …]. */
export function eleAtKm(profile: ReadonlyArray<readonly [number, number]>, km: number): number | null {
  const n = profile.length;
  if (n === 0) return null;
  if (km <= profile[0]![0]) return profile[0]![1];
  if (km >= profile[n - 1]![0]) return profile[n - 1]![1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (profile[mid]![0] <= km) lo = mid;
    else hi = mid;
  }
  const [x0, y0] = profile[lo]!;
  const [x1, y1] = profile[hi]!;
  return x1 === x0 ? y0 : y0 + ((y1 - y0) * (km - x0)) / (x1 - x0);
}

/** Наведение на трек → километр на графике: ближайшая вершина (O(N), вызывать из rAF) и её накопленная дистанция. */
export function kmOfNearestVertex(points: readonly LatLng[], cum: ArrayLike<number>, target: LatLng): { km: number; distM: number } | null {
  const { index, distM } = nearestVertex(points, target);
  return index < 0 ? null : { km: cum[index] as number, distM };
}

/** Часть трека между километрами a и b (концы интерполируются) — для подсветки выделенного на графике участка. */
export function sliceTrack(points: readonly LatLng[], cum: ArrayLike<number>, a: number, b: number): LatLng[] {
  if (points.length < 2) return [];
  const from = Math.min(a, b);
  const to = Math.max(a, b);
  const start = latLngAtKm(points, cum, from);
  const end = latLngAtKm(points, cum, to);
  if (!start || !end) return [];
  const i0 = lowerBound(cum, from + 1e-9);
  const i1 = lowerBound(cum, to);
  const inner = points.slice(i0, Math.max(i0, i1));
  return [start, ...inner, end];
}
