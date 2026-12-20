import { test } from "node:test";
import assert from "node:assert/strict";
import { mapOutToLayers, trackArrowGeoJson } from "../src/features/map/layers.ts";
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

test("стрелки направления трека: азимут по сегменту, шаг по дистанции", () => {
  const north = trackArrowGeoJson([[58.6, 49.6], [58.7, 49.6]], { spacingKm: 2.5 });
  assert.ok(north.features.length >= 3);
  for (const f of north.features) {
    const bearing = (f.properties as { bearing: number }).bearing;
    assert.ok(bearing < 1 || bearing > 359, `север: ${bearing}`);
  }
  const east = trackArrowGeoJson([[58.6, 49.6], [58.6, 49.7]], { spacingKm: 2.5 });
  assert.ok(east.features.length >= 2);
  for (const f of east.features) {
    const bearing = (f.properties as { bearing: number }).bearing;
    assert.ok(Math.abs(bearing - 90) < 2, `восток: ${bearing}`);
  }
  assert.equal(trackArrowGeoJson([[58.6, 49.6]]).features.length, 0);
});

test("стрелки между опорными точками: ровно две на 1/3 и 2/3 пути", () => {
  const line = [[58.6, 49.6], [58.7, 49.6]] as Array<[number, number]>;
  const arrows = trackArrowGeoJson(line, { anchors: [{ lat: 58.6, lon: 49.6 }, { lat: 58.7, lon: 49.6 }] });
  assert.equal(arrows.features.length, 2);
  assert.ok(Math.abs((arrows.features[0]!.geometry as GeoJSON.Point).coordinates[1]! - 58.6333) < 0.005);
  assert.ok(Math.abs((arrows.features[1]!.geometry as GeoJSON.Point).coordinates[1]! - 58.6667) < 0.005);
  for (const f of arrows.features) assert.ok(Math.abs((f.properties as { bearing: number }).bearing) < 1);

  const three = trackArrowGeoJson([[58.6, 49.6], [58.65, 49.6], [58.7, 49.6]], {
    anchors: [{ lat: 58.6, lon: 49.6 }, { lat: 58.65, lon: 49.6 }, { lat: 58.7, lon: 49.6 }],
  });
  assert.equal(three.features.length, 4);
});
