import { test } from "node:test";
import assert from "node:assert/strict";
import { mapOutToLayers } from "../src/features/map/layers.ts";
import type { MapOut } from "../src/shared/api/types.ts";

const feature = (id: string, lon: number, lat: number, discipline: string) => ({
  type: "Feature" as const, id, geometry: { type: "Point" as const, coordinates: [lon, lat] as [number, number] },
  properties: { slug: id, title: `Событие ${id}`, discipline, format: "race", color_token: null, start_at: "2026-07-04T07:00:00Z", phase: "registration_open" as const, status: "published" as const },
});

test("GeoJSON карты → точки и маршруты Leaflet: оси переставляются ровно один раз", () => {
  const out: MapOut = {
    type: "FeatureCollection", truncated: false,
    features: [feature("a", 49.66, 58.6, "road"), feature("b", 50.1, 58.9, "mtb")],
    preview_routes: { a: { type: "LineString", coordinates: [[49.66, 58.6], [49.7, 58.65]] } },
  };
  const { points, routes } = mapOutToLayers(out);
  assert.deepEqual(points.map((p) => [p.id, p.lat, p.lon]), [["a", 58.6, 49.66], ["b", 58.9, 50.1]]);
  assert.equal(routes.length, 1);
  assert.deepEqual(routes[0]!.latlngs, [[58.6, 49.66], [58.65, 49.7]]);       // [lon,lat] → [lat,lng]
  assert.equal(routes[0]!.discipline, "road");                                  // цвет маршрута берётся у его события
});

test("пустой/отсутствующий ответ", () => {
  assert.deepEqual(mapOutToLayers(undefined), { points: [], routes: [] });
  assert.deepEqual(mapOutToLayers({ type: "FeatureCollection", features: [], preview_routes: {}, truncated: false }), { points: [], routes: [] });
});
