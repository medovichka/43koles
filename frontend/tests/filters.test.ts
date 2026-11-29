import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQuery } from "../src/shared/api/query-string.ts";
import { activeFilterCount, activePreset, activeYear, defaultFilters, parseFilters, presetRange, toApiQuery, toSearchParams, toggle, yearSpan } from "../src/features/events-board/filters.ts";

test("buildQuery: массивы повторяют ключ, пустые значения пропускаются, ключи сортируются", () => {
  assert.equal(buildQuery({ "discipline[]": ["road", "mtb"], q: "кубок вятки", limit: 20, empty: "", nil: null, undef: undefined }),
    "?discipline[]=road&discipline[]=mtb&limit=20&q=%D0%BA%D1%83%D0%B1%D0%BE%D0%BA%20%D0%B2%D1%8F%D1%82%D0%BA%D0%B8");
  assert.equal(buildQuery({ archived: false, flag: true }), "?archived=false&flag=true");
  assert.equal(buildQuery({ d: new Date("2026-07-01T00:00:00Z") }), "?d=2026-07-01T00%3A00%3A00.000Z");
  assert.equal(buildQuery({ a: [] }), "");
  assert.equal(buildQuery(undefined), "");
});

test("фильтры: URL → состояние → URL без потерь", () => {
  const sp = new URLSearchParams("discipline=road&discipline=mtb&format=race&phase=registration_open&q=%D0%BA%D1%83%D0%B1%D0%BE%D0%BA&from=2026-07-01&to=2026-08-31&dmin=50&dmax=120&surface=gravel&reg=1&free=1&sort=start_desc");
  const f = parseFilters(sp);
  assert.deepEqual(f.disciplines, ["mtb", "road"]);
  assert.equal(f.q, "кубок"); assert.equal(f.distanceMin, 50); assert.equal(f.surface, "gravel");
  assert.ok(f.registrationOpen && f.hasFreeSlots && !f.favoritesOnly);
  const again = parseFilters(toSearchParams(f));
  assert.deepEqual(again, f);
});

test("фильтры: мусор в URL отбрасывается, значения по умолчанию не пишутся в URL", () => {
  const f = parseFilters(new URLSearchParams("discipline=ROAD&discipline=<script>&phase=hack&dmin=-5&dmax=abc&from=2026-13-99&surface=lava&sort=random&q=" + "x".repeat(300)));
  assert.deepEqual(f.disciplines, []); assert.deepEqual(f.phases, []);
  assert.equal(f.distanceMin, undefined); assert.equal(f.distanceMax, undefined); assert.equal(f.from, undefined);
  assert.equal(f.surface, undefined); assert.equal(f.sort, "start_asc"); assert.equal(f.q.length, 100);
  assert.equal(toSearchParams(defaultFilters()).toString(), "");
  assert.equal(toSearchParams(defaultFilters(true), true).toString(), "");        // архив: sort=start_desc — по умолчанию
  assert.equal(toSearchParams({ ...defaultFilters(true), sort: "start_asc" }, true).toString(), "sort=start_asc");
});

test("API-запрос: имена параметров как в OpenAPI, даты — tz-aware UTC, «по» включает весь день", () => {
  const f = { ...defaultFilters(), disciplines: ["road"], from: "2026-07-01", to: "2026-07-31", distanceMin: 50, registrationOpen: true, q: " кубок " };
  const q = toApiQuery(f, "Europe/Kirov");
  assert.deepEqual(q["discipline[]"], ["road"]);
  assert.equal(q.from, "2026-06-30T21:00:00.000Z");
  assert.equal(q.to, "2026-07-31T21:00:00.000Z");            // 1 августа 00:00 по Кирову
  assert.equal(q.distance_min, 50); assert.equal(q.registration_open, true); assert.equal(q.q, "кубок");
  assert.equal(q.favorites_only, undefined); assert.equal(q.has_free_slots, undefined); assert.equal(q.archived, false);
});

test("счётчик активных фильтров и toggle", () => {
  assert.equal(activeFilterCount(defaultFilters()), 0);
  assert.equal(activeFilterCount({ ...defaultFilters(), disciplines: ["road", "mtb"], from: "2026-01-01", to: "2026-02-01", q: "x", surface: "gravel", hasFreeSlots: true }), 6);
  assert.deepEqual(toggle(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggle(["a", "b"], "a"), ["b"]);
});

test("быстрые периоды в часовом поясе Кирова", () => {
  const at = (iso: string) => new Date(iso);
  assert.deepEqual(presetRange("today", at("2026-07-01T10:00:00Z")), { from: "2026-07-01", to: "2026-07-01" });
  assert.deepEqual(presetRange("today", at("2026-07-01T22:30:00Z")), { from: "2026-07-02", to: "2026-07-02" });   // уже 02.07 по Кирову
  assert.deepEqual(presetRange("weekend", at("2026-07-01T10:00:00Z")), { from: "2026-07-04", to: "2026-07-05" });   // среда → сб–вс
  assert.deepEqual(presetRange("weekend", at("2026-07-04T10:00:00Z")), { from: "2026-07-04", to: "2026-07-05" });   // суббота
  assert.deepEqual(presetRange("weekend", at("2026-07-05T10:00:00Z")), { from: "2026-07-05", to: "2026-07-05" });   // воскресенье
  assert.deepEqual(presetRange("weekend", at("2026-07-03T10:00:00Z")), { from: "2026-07-04", to: "2026-07-05" });   // пятница
  assert.deepEqual(presetRange("month", at("2026-02-10T10:00:00Z")), { from: "2026-02-10", to: "2026-02-28" });
  assert.deepEqual(presetRange("month", at("2028-02-10T10:00:00Z")), { from: "2028-02-10", to: "2028-02-29" });     // високосный
  assert.deepEqual(presetRange("weekend", at("2026-12-30T10:00:00Z")), { from: "2027-01-02", to: "2027-01-03" });   // переход через год
});

test("подсветка активного периода и года архива", () => {
  const now = new Date("2026-07-01T10:00:00Z");
  assert.equal(activePreset({ from: "2026-07-04", to: "2026-07-05" }, now), "weekend");
  assert.equal(activePreset({ from: "2026-07-01", to: "2026-07-31" }, now), "month");
  assert.equal(activePreset({ from: "2026-07-02", to: "2026-07-05" }, now), null);
  assert.equal(activePreset({}, now), null);
  assert.deepEqual(yearSpan(2025), { from: "2025-01-01", to: "2025-12-31" });
  assert.equal(activeYear(yearSpan(2025)), 2025);
  assert.equal(activeYear({ from: "2025-01-01", to: "2025-06-30" }), null);
  assert.equal(activeYear({}), null);
});
