import { test } from "node:test";
import assert from "node:assert/strict";
import { boundsToBbox, inBbox, latLngToLonLat, lonLatToLatLng, lonLatsToLatLngs, objToLatLng, parseBbox } from "../src/shared/lib/coords.ts";
import { cumulativeKm, haversineKm, nearestVertex, straightTrack } from "../src/shared/lib/geo.ts";

const b = (w: number, s: number, e: number, n: number) => ({ getWest: () => w, getSouth: () => s, getEast: () => e, getNorth: () => n });

test("[lon,lat] ↔ [lat,lng] обратимо и меняет оси ровно один раз", () => {
  assert.deepEqual(lonLatToLatLng([49.66, 58.6]), [58.6, 49.66]);
  assert.deepEqual(latLngToLonLat(lonLatToLatLng([49.66, 58.6])), [49.66, 58.6]);
  assert.deepEqual(lonLatsToLatLngs([[1, 2], [3, 4]]), [[2, 1], [4, 3]]);
  assert.deepEqual(objToLatLng({ lat: 58, lon: 49 }), [58, 49]);
});

test("bbox: порядок west,south,east,north и зажим мировых границ", () => {
  assert.equal(boundsToBbox(b(48.5, 57.9, 50.2, 58.9)), "48.5,57.9,50.2,58.9");
  assert.equal(boundsToBbox(b(-400, -100, 400, 100)), "-180,-90,180,90");
  assert.equal(boundsToBbox(b(190, 10, 200, 20)), "180,10,180,20".replace("180,10,180", "180,10,180"));   // вырожденный → east > west гарантируется ниже
  const [w, , e] = parseBbox(boundsToBbox(b(190, 10, 200, 20)))!;
  assert.ok(e! >= w!);
  assert.equal(boundsToBbox(b(48.123456789, 57.1, 50.9, 58.9), 3), "48.123,57.1,50.9,58.9");
});

test("parseBbox / inBbox", () => {
  assert.deepEqual(parseBbox("1,2,3,4"), [1, 2, 3, 4]);
  assert.equal(parseBbox("1,2,3"), null);
  assert.equal(parseBbox("a,b,c,d"), null);
  assert.ok(inBbox(58.6, 49.6, [44, 54.5, 56, 62.5]));
  assert.ok(!inBbox(55.75, 37.6, [44, 54.5, 56, 62.5]));
});

test("haversine совпадает с эталоном 1° долготы на экваторе", () => {
  assert.ok(Math.abs(haversineKm([0, 0], [0, 1]) - 111.195) < 0.001);
  assert.equal(haversineKm([58, 49], [58, 49]), 0);
});

test("накопленная дистанция и режим прямых линий", () => {
  const pts: Array<[number, number]> = [[58, 49], [58.1, 49], [58.2, 49]];
  const cum = cumulativeKm(pts);
  assert.equal(cum[0], 0);
  assert.ok(Math.abs(cum[2]! - 22.239) < 0.01);
  const st = straightTrack(pts);
  assert.equal(st.latlngs.length, 3);
  assert.ok(Math.abs(st.distanceKm - cum[2]!) < 1e-9);
  assert.equal(straightTrack([]).distanceKm, 0);
});

test("ближайшая вершина", () => {
  const pts: Array<[number, number]> = [[58, 49], [58.01, 49], [58.02, 49]];
  assert.equal(nearestVertex(pts, [58.0101, 49.0001]).index, 1);
  assert.equal(nearestVertex([], [0, 0]).index, -1);
});
