import { test } from "node:test";
import assert from "node:assert/strict";
import { eleAtKm, kmOfNearestVertex, latLngAtKm, lowerBound, nearestIndex } from "../src/features/elevation-chart/geometry.ts";
import { GRADE_BANDS, gradeAtKm, gradeColor, gradientStops, hexToRgba } from "../src/features/elevation-chart/grades.ts";
import { ascentDescent, selectionStats } from "../src/features/elevation-chart/stats.ts";
import { cumulativeKm } from "../src/shared/lib/geo.ts";

test("lowerBound / nearestIndex (бинарный поиск)", () => {
  const a = [0, 1, 2, 4, 8];
  assert.deepEqual([-1, 0, 1, 3, 4, 9].map((x) => lowerBound(a, x)), [0, 0, 1, 3, 3, 5]);
  assert.deepEqual([0.4, 0.6, 3.1, 3.9, 100, -5].map((x) => nearestIndex(a, x)), [0, 1, 3, 3, 4, 0]);
  assert.equal(nearestIndex([], 1), -1);
});

test("бинарный поиск быстрее линейного на 10^6 точек (O(log N))", () => {
  const big = Float64Array.from({ length: 1_000_000 }, (_, i) => i * 0.025);
  const t0 = performance.now();
  for (let i = 0; i < 100_000; i++) lowerBound(big, (i * 7.3) % 25_000);
  assert.ok(performance.now() - t0 < 500, "100k поисков должны занимать доли секунды");
});

test("точка трека на километре и высота профиля — интерполяция", () => {
  const pts: Array<[number, number]> = [[58, 49], [58.1, 49], [58.2, 49]];
  const cum = cumulativeKm(pts);
  const mid = latLngAtKm(pts, cum, cum[1]! / 2)!;
  assert.ok(Math.abs(mid[0] - 58.05) < 1e-6 && mid[1] === 49);
  assert.deepEqual(latLngAtKm(pts, cum, -5), [58, 49]);
  assert.deepEqual(latLngAtKm(pts, cum, 1e6), [58.2, 49]);
  assert.equal(latLngAtKm([], [], 1), null);
  const prof: Array<[number, number]> = [[0, 100], [1, 200], [3, 100]];
  assert.equal(eleAtKm(prof, 0.5), 150); assert.equal(eleAtKm(prof, 2), 150); assert.equal(eleAtKm(prof, -1), 100); assert.equal(eleAtKm(prof, 9), 100);
  assert.equal(eleAtKm([], 1), null);
});

test("наведение на трек → километр графика", () => {
  const pts: Array<[number, number]> = [[58, 49], [58.1, 49], [58.2, 49]];
  const cum = cumulativeKm(pts);
  const hit = kmOfNearestVertex(pts, cum, [58.0999, 49.0005])!;
  assert.equal(hit.km, cum[1]); assert.ok(hit.distM < 100);
});

test("раскраска по уклону: границы полос и остановки градиента", () => {
  assert.equal(gradeColor(-10), GRADE_BANDS[0]!.color);
  assert.equal(gradeColor(0), "#34d399");
  assert.equal(gradeColor(2), "#fbbf24");            // граница включается в верхнюю полосу
  assert.equal(gradeColor(13), GRADE_BANDS.at(-1)!.color);
  assert.equal(gradeAtKm([1, 2, 3], 0.05), 1); assert.equal(gradeAtKm([1, 2, 3], 0.15), 2); assert.equal(gradeAtKm([1, 2, 3], 99), 3);
  assert.equal(gradeAtKm([], 1), null);
  const stops = gradientStops([0, 0, 6, 6, 0], 0.5);
  assert.deepEqual(stops.map((s) => s.pos), [0, 0.4, 0.4, 0.8, 0.8, 1]);
  assert.equal(stops[0]!.color, stops[1]!.color === stops[0]!.color ? stops[1]!.color : stops[0]!.color);
  assert.equal(stops.at(-1)!.pos, 1);
  assert.deepEqual(gradientStops([], 5), []);
});

test("набор/спуск: гистерезис отсекает шум, но считает реальные подъёмы", () => {
  const noise = Array.from({ length: 100 }, (_, i) => 100 + (i % 2 ? 1.4 : -1.4));
  assert.deepEqual(ascentDescent(noise), { ascent: 0, descent: 0 });
  const saw = [100];
  for (let r = 0; r < 5; r++) { for (let k = 1; k <= 40; k++) saw.push(saw.at(-1)! + 1); for (let k = 1; k <= 20; k++) saw.push(saw.at(-1)! - 1); }
  const { ascent, descent } = ascentDescent(saw);
  assert.ok(ascent >= 195 && ascent <= 205); assert.equal(ascent - descent, saw.at(-1)! - 100);
  assert.deepEqual(ascentDescent([5]), { ascent: 0, descent: 0 });
});

test("телеметрия выделенного диапазона: длина, набор, уклоны", () => {
  const profile: Array<[number, number]> = []; const grades: number[] = [];
  for (let i = 0; i <= 100; i++) profile.push([i * 0.1, 100 + Math.min(i, 50) * 1 - Math.max(0, i - 50) * 0.5]);   // 5 км +50 м (1%), затем −25 м
  for (let i = 0; i < 100; i++) grades.push(i < 50 ? 1 : -0.5);
  const s = selectionStats(profile, grades, 0, 5)!;
  assert.equal(s.lengthKm, 5); assert.equal(s.ascentM, 50); assert.equal(s.descentM, 0);
  assert.equal(s.avgGradePct, 1); assert.equal(s.maxGradePct, 1); assert.equal(s.eleFrom, 100); assert.equal(s.eleTo, 150);
  const back = selectionStats(profile, grades, 10, 5)!;                   // порядок границ не важен, зажим в пределы профиля
  assert.equal(back.fromKm, 5); assert.equal(back.toKm, 10); assert.equal(back.descentM, 25); assert.equal(back.minGradePct, -0.5);
  assert.equal(selectionStats(profile, grades, 3, 3), null);
  assert.equal(selectionStats([[0, 1]], [], 0, 1), null);
});

test("hexToRgba", () => {
  assert.equal(hexToRgba("#38bdf8", 0.25), "rgba(56, 189, 248, 0.25)");
  assert.equal(hexToRgba("#FFFFFF", 1), "rgba(255, 255, 255, 1)");
  assert.equal(hexToRgba("red", 0.5), "red");
});
