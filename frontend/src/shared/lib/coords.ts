/**
 * ЕДИНСТВЕННОЕ место преобразования координат: GeoJSON/API — [lon, lat], Leaflet — [lat, lng] (раздел 7.3).
 * Никакой другой код не должен переставлять оси вручную.
 */
export type LonLat = readonly [lon: number, lat: number];
export type LatLng = readonly [lat: number, lng: number];

export const lonLatToLatLng = (p: LonLat): LatLng => [p[1], p[0]];
export const latLngToLonLat = (p: LatLng): LonLat => [p[1], p[0]];
export const lonLatsToLatLngs = (ps: readonly LonLat[]): LatLng[] => ps.map(lonLatToLatLng);
export const latLngsToLonLats = (ps: readonly LatLng[]): LonLat[] => ps.map(latLngToLonLat);

/** {lat, lon} (форматы API start_point/waypoints) ↔ Leaflet */
export const objToLatLng = (p: { lat: number; lon: number }): LatLng => [p.lat, p.lon];
export const latLngToObj = (p: LatLng): { lat: number; lon: number } => ({ lat: p[0], lon: p[1] });

export interface BoundsLike {
  getWest(): number;
  getSouth(): number;
  getEast(): number;
  getNorth(): number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, d: number) => Number(v.toFixed(d));

/** Границы карты → параметр `bbox=west,south,east,north` для GET /events/map (с зажимом в допустимые диапазоны). */
export function boundsToBbox(b: BoundsLike, precision = 4): string {
  let west = b.getWest();
  let east = b.getEast();
  if (east - west >= 360) {
    west = -180;
    east = 180;
  } else {
    west = clamp(west, -180, 180);
    east = clamp(east, -180, 180);
  }
  const south = clamp(b.getSouth(), -90, 90);
  const north = clamp(b.getNorth(), -90, 90);
  const eps = 10 ** -precision;
  if (east <= west) east = Math.min(180, west + eps);
  if (north <= south) return [west, south, east, Math.min(90, south + eps)].map((v) => round(v, precision)).join(",");
  return [west, south, east, north].map((v) => round(v, precision)).join(",");
}

export function inBbox(lat: number, lon: number, bbox: readonly [number, number, number, number]): boolean {
  const [w, s, e, n] = bbox;
  return lon >= w && lon <= e && lat >= s && lat <= n;
}

export function parseBbox(raw: string): [number, number, number, number] | null {
  const parts = raw.split(",").map(Number);
  if (parts.length !== 4 || parts.some((x) => !Number.isFinite(x))) return null;
  return parts as [number, number, number, number];
}
