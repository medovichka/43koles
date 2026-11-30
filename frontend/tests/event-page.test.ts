import { test } from "node:test";
import assert from "node:assert/strict";
import { deadlineNote, distanceAvailability, registrationUiState, submitLabel } from "../src/features/registration/state.ts";
import { latLngAtKm, sliceTrack } from "../src/features/elevation-chart/geometry.ts";
import { trackFromGeoJson } from "../src/features/map/layers.ts";
import { avgSpeed, gapToLeader, leaderTime, placeLabel } from "../src/features/results/format.ts";
import { cumulativeKm } from "../src/shared/lib/geo.ts";

const base = { phase: "registration_open", mode: "auto", authed: true, emailVerified: true, myStatus: null } as const;

test("состояние блока регистрации: приоритеты", () => {
  const s = (o: object) => registrationUiState({ ...base, ...o } as never);
  assert.equal(s({}), "form");
  assert.equal(s({ authed: false }), "guest");
  assert.equal(s({ emailVerified: false }), "unverified");
  assert.equal(s({ myStatus: "confirmed" }), "my");
  assert.equal(s({ myStatus: "waitlist", phase: "finished" }), "my");                  // своя заявка видна даже после старта
  assert.equal(s({ myStatus: "cancelled" }), "form");                                  // отменённая — можно подать заново
  assert.equal(s({ mode: "external", authed: false }), "external");                    // внешняя регистрация — без входа
  assert.equal(s({ phase: "registration_soon" }), "soon");
  assert.equal(s({ phase: "registration_closed" }), "closed");
  assert.equal(s({ phase: "in_progress" }), "in_progress");
  assert.equal(s({ phase: "finished" }), "finished");
  assert.equal(s({ phase: "cancelled", mode: "external" }), "cancelled");
});

test("доступность дистанции и подпись кнопки", () => {
  assert.deepEqual(distanceAvailability({ capacity: null, free_slots: null }, false), { state: "open", label: "Без лимита мест", selectable: true });
  assert.deepEqual(distanceAvailability({ capacity: 100, free_slots: 12 }, false), { state: "open", label: "Свободно 12 из 100", selectable: true });
  assert.deepEqual(distanceAvailability({ capacity: 100, free_slots: 0 }, true), { state: "full_waitlist", label: "Мест нет · лист ожидания", selectable: true });
  assert.deepEqual(distanceAvailability({ capacity: 100, free_slots: 0 }, false), { state: "full", label: "Мест нет", selectable: false });
  assert.equal(submitLabel("auto", distanceAvailability({ capacity: 1, free_slots: 0 }, true)), "Встать в лист ожидания");
  assert.equal(submitLabel("manual", undefined), "Отправить заявку");
  assert.equal(submitLabel("auto", undefined), "Записаться");
});

test("срез трека по выделенному диапазону", () => {
  const pts: Array<[number, number]> = Array.from({ length: 11 }, (_, i) => [58 + i * 0.01, 49] as [number, number]);   // ~11 км
  const cum = cumulativeKm(pts);
  const seg = sliceTrack(pts, cum, cum[2]! + 0.1, cum[5]! - 0.1);
  assert.equal(seg.length, 2 + 2);                          // два интерполированных конца + вершины 3 и 4... (3,4,5 → внутри строго между)
  assert.deepEqual(seg[0], latLngAtKm(pts, cum, cum[2]! + 0.1));
  assert.deepEqual(seg.at(-1), latLngAtKm(pts, cum, cum[5]! - 0.1));
  for (const p of seg) assert.ok(p[0] >= 58.02 && p[0] <= 58.05);
  assert.deepEqual(sliceTrack(pts, cum, cum[6]!, cum[3]!).length, sliceTrack(pts, cum, cum[3]!, cum[6]!).length);   // порядок границ не важен
  assert.deepEqual(sliceTrack([[1, 1]], [0], 0, 1), []);
});

test("GeoJSON маршрута → вершины трека", () => {
  const geo = { type: "FeatureCollection", features: [
    { type: "Feature", id: "r", properties: {}, geometry: { type: "LineString", coordinates: [[49.6, 58.6], [49.7, 58.7]] } },
    { type: "Feature", id: "p", properties: {}, geometry: { type: "Point", coordinates: [49.6, 58.6] } }] } as never;
  assert.deepEqual(trackFromGeoJson(geo), [[58.6, 49.6], [58.7, 49.7]]);
  assert.deepEqual(trackFromGeoJson(undefined), []);
});

test("таблица результатов: лидер, отставание, скорость, место", () => {
  const rows = [{ finish_time_ms: 5_025_600, status: "finished" as const }, { finish_time_ms: 5_100_000, status: "finished" as const }, { finish_time_ms: null, status: "dnf" as const }];
  const leader = leaderTime(rows);
  assert.equal(leader, 5_025_600);
  assert.deepEqual(rows.map((r) => gapToLeader(r, leader)), ["—", "+1:14.4", ""]);
  assert.equal(avgSpeed(100, 3 * 3_600_000), 33.3);
  assert.equal(avgSpeed(null, 1000), null);
  assert.equal(avgSpeed(100, 0), null);
  assert.equal(placeLabel({ rank_overall: 3, status: "finished" }), "3");
  assert.equal(placeLabel({ rank_overall: null, status: "dnf" }), "—");
  assert.equal(leaderTime([{ finish_time_ms: null, status: "dnf" }]), null);
});

test("срок приёма заявок: остаток до дедлайна и его срочность", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  const note = (iso: string | null) => deadlineNote(iso, now);
  assert.equal(note(null), null);
  assert.equal(note("не дата"), null);
  assert.deepEqual(note("2026-06-10T12:00:00Z"), { remaining: "осталось 9 дней", urgency: "calm" });
  assert.deepEqual(note("2026-06-02T12:00:00Z"), { remaining: "остался последний день", urgency: "soon" });
  assert.deepEqual(note("2026-06-01T16:30:00Z"), { remaining: "осталось 4 часа", urgency: "urgent" });
  assert.deepEqual(note("2026-06-01T12:20:00Z"), { remaining: "осталось 20 минут", urgency: "urgent" });
  assert.deepEqual(note("2026-05-31T12:00:00Z"), { remaining: "приём заявок завершён", urgency: "urgent" });
  assert.equal(note("2026-06-22T12:00:00Z")?.remaining, "осталось 21 день");   // склонение
  assert.equal(note("2026-06-03T11:00:00Z")?.remaining, "осталось 1 день");
});
