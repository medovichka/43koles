import { test } from "node:test";
import assert from "node:assert/strict";
import { History } from "../src/features/route-editor/history.ts";
import { createLatestRunner, debounce } from "../src/features/route-editor/latest-runner.ts";
import {
  MAX_WAYPOINTS, addControlPoint, addWaypoint, canRoute, clearWaypoints, emptyState, loadDraft, moveWaypoint, nextPointName, parseDraft,
  removeControlPoint, removeWaypoint, reverseWaypoints, routeInputKey, saveDraft, serializeDraft, setMode, setName, setProfile, straightLineTrack,
  toSaveBody, updateControlPoint,
} from "../src/features/route-editor/model.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("History: undo/redo, сброс redo-ветки, лимит, игнор идентичного состояния", () => {
  const h = new History<number>(0, 3);
  assert.ok(!h.canUndo && !h.canRedo && h.undo() === undefined);
  h.push(1); h.push(2); h.push(3);
  assert.equal(h.push(3), false);
  assert.equal(h.undo(), 2); assert.equal(h.undo(), 1); assert.ok(h.canRedo);
  assert.equal(h.redo(), 2);
  h.push(9);                                                 // новая правка обнуляет redo
  assert.ok(!h.canRedo); assert.equal(h.state, 9);
  h.push(10); h.push(11); h.push(12);
  assert.equal(h.undoDepth, 3);                              // лимит глубины
  h.reset(0); const finalState: number = h.state; assert.ok(!h.canUndo && finalState === 0);
});

test("модель: добавление/перемещение/удаление опорных точек", () => {
  let s = emptyState();
  assert.ok(!canRoute(s));
  s = addWaypoint(s, 58.6, 49.6).state; s = addWaypoint(s, 58.7, 49.7).state;
  assert.ok(canRoute(s)); assert.equal(s.waypoints.length, 2);
  const mid = addWaypoint(s, 58.65, 49.65, 1).state;
  assert.deepEqual(mid.waypoints.map((w) => w.lat), [58.6, 58.65, 58.7]);          // вставка в сегмент
  const moved = moveWaypoint(mid, mid.waypoints[1]!.id, 58.66, 49.66);
  assert.equal(moved.waypoints[1]!.lat, 58.66); assert.equal(mid.waypoints[1]!.lat, 58.65);   // иммутабельность
  assert.equal(moveWaypoint(mid, "нет-такой", 1, 1), mid);
  assert.equal(removeWaypoint(mid, mid.waypoints[0]!.id).waypoints.length, 2);
  assert.deepEqual(reverseWaypoints(mid).waypoints.map((w) => w.lat), [58.7, 58.65, 58.6]);
  assert.equal(clearWaypoints(mid).waypoints.length, 0);
  assert.equal(addWaypoint(s, 95, 0).rejected, "invalid");
  assert.equal(addWaypoint(s, NaN, 0).rejected, "invalid");
});

test("модель: лимит 25 опорных точек", () => {
  let s = emptyState();
  for (let i = 0; i < MAX_WAYPOINTS; i++) s = addWaypoint(s, 58 + i * 0.01, 49).state;
  const r = addWaypoint(s, 59, 49);
  assert.equal(r.rejected, "limit"); assert.equal(r.state, s);
});

test("модель: КП/POI, автоимена, ключ входных данных расчёта", () => {
  let s = emptyState();
  s = addControlPoint(s, "checkpoint", 58.6, 49.6).state;
  s = addControlPoint(s, "checkpoint", 58.7, 49.7).state;
  s = addControlPoint(s, "feed", 58.8, 49.8).state;
  assert.deepEqual(s.points.map((p) => p.name), ["КП 1", "КП 2", "Питание 1"]);
  assert.equal(nextPointName(s, "water"), "Вода 1");
  const renamed = updateControlPoint(s, s.points[0]!.id, { name: "Старт" });
  assert.equal(renamed.points[0]!.name, "Старт");
  assert.equal(removeControlPoint(renamed, renamed.points[0]!.id).points.length, 2);
  const k1 = routeInputKey(s);
  assert.equal(routeInputKey(setName(s, "Другое имя")), k1);                         // имя и КП не вызывают пересчёт маршрута
  assert.equal(routeInputKey(updateControlPoint(s, s.points[0]!.id, { name: "x" })), k1);
  s = addWaypoint(s, 58.6, 49.6).state;
  assert.notEqual(routeInputKey(s), k1);
  assert.notEqual(routeInputKey(setProfile(s, "gravel")), routeInputKey(s));
  assert.notEqual(routeInputKey(setMode(s, "straight")), routeInputKey(s));
});

test("прямые линии: длина по гаверсинусу", () => {
  let s = setMode(emptyState(), "straight");
  s = addWaypoint(s, 58.0, 49.0).state; s = addWaypoint(s, 58.1, 49.0).state;
  const t = straightLineTrack(s);
  assert.equal(t.latlngs.length, 2); assert.ok(Math.abs(t.distanceKm - 11.12) < 0.01);
});

test("черновик: сериализация, валидация и отказоустойчивость хранилища", () => {
  let s = setName(emptyState("gravel"), "Кубок");
  s = addWaypoint(s, 58.6, 49.6).state; s = addControlPoint(s, "checkpoint", 58.6, 49.6).state;
  assert.deepEqual(parseDraft(serializeDraft(s)), s);
  assert.equal(parseDraft(null), null); assert.equal(parseDraft("{не json"), null); assert.equal(parseDraft('{"v":2,"state":{}}'), null);
  const dirty = JSON.stringify({ v: 1, state: { name: 5, mode: "x", profile: "bike", waypoints: [{ id: "a", lat: 999, lon: 0 }, { id: "b", lat: 1, lon: 2 }], points: [{ id: "p", kind: "evil", lat: 1, lon: 1, name: "n" }] } });
  const clean = parseDraft(dirty)!;
  assert.equal(clean.mode, "road"); assert.equal(clean.profile, "road"); assert.equal(clean.name, "");
  assert.equal(clean.waypoints.length, 1); assert.equal(clean.points.length, 0);
  const store = new Map<string, string>();
  const storage = { setItem: (k: string, v: string) => void store.set(k, v), getItem: (k: string) => store.get(k) ?? null };
  assert.ok(saveDraft(storage, "ev1", s)); assert.deepEqual(loadDraft(storage, "ev1"), s); assert.equal(loadDraft(storage, "other"), null);
  assert.equal(saveDraft({ setItem: () => { throw new Error("quota"); } }, "ev1", s), false);
  assert.equal(loadDraft({ getItem: () => { throw new Error("denied"); } }, "ev1"), null);
});

test("тело сохранения маршрута", () => {
  let s = setName(emptyState("mtb"), "  Лесной круг ");
  s = addWaypoint(s, 58.6, 49.6).state; s = addControlPoint(s, "checkpoint", 58.61, 49.61).state;
  const body = toSaveBody(s, [[49.6, 58.6], [49.7, 58.7]], { previousRouteId: "r0", computeAcp: true });
  assert.equal(body.name, "Лесной круг"); assert.equal(body.source, "valhalla");
  assert.deepEqual(body.coordinates, [[49.6, 58.6], [49.7, 58.7]]);          // [lon, lat]
  assert.deepEqual(body.routing_profile, { profile: "mtb", mode: "road" });
  assert.equal(body.previous_route_id, "r0"); assert.ok(body.compute_acp);
  assert.equal(toSaveBody(setMode(s, "straight"), [[1, 2], [3, 4]]).source, "manual");
  assert.equal("previous_route_id" in toSaveBody(s, [[1, 2], [3, 4]]), false);
});

test("LatestRunner: дебаунс, отмена устаревшего запроса, применяется только последний результат", async () => {
  const results: number[] = []; const errors: unknown[] = []; const aborted: number[] = []; let n = 0;
  const runner = createLatestRunner(async (signal) => {
    const my = ++n;
    signal.addEventListener("abort", () => aborted.push(my));
    await sleep(my === 2 ? 80 : 5);
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    return my;
  }, 20, { onResult: (v) => results.push(v), onError: (e) => errors.push(e) });
  runner.trigger(); runner.trigger(); runner.trigger();                       // три быстрых изменения → один запрос
  await sleep(60);
  assert.equal(n, 1); assert.deepEqual(results, [1]);
  runner.trigger(); await sleep(30);                                         // запрос №2 уже в полёте
  runner.trigger(); await sleep(120);                                        // новое изменение отменяет №2
  assert.deepEqual(results, [1, 3]); assert.ok(aborted.includes(2)); assert.deepEqual(errors, []);
  runner.trigger(); runner.cancel(); await sleep(50);
  assert.deepEqual(results, [1, 3]); assert.equal(runner.pending, false);
});

test("debounce", async () => {
  let calls = 0; const d = debounce(() => { calls++; }, 15);
  d(); d(); d(); await sleep(40); assert.equal(calls, 1);
  d(); d.cancel(); await sleep(40); assert.equal(calls, 1);
});
