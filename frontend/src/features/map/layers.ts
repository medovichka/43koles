import type { GeoJsonRoute, MapOut } from "../../shared/api/types.ts";
import { lonLatsToLatLngs, type LatLng } from "../../shared/lib/coords.ts";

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
