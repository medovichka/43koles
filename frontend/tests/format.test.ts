import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countdown, dateKey, formatDate, formatDateRange, formatDateTime, formatKm, formatMeters, formatOffsetMinutes, formatRaceTime,
  formatSpeedKmh, formatTemp, formatTime, monthKey, monthTitle, parseRaceTime, pluralRu, utcToZonedInput, zonedInputToUtcIso, zonedToUtcIso,
} from "../src/shared/lib/format.ts";

const flat = (s: string) => s.replace(/\s/g, " ");

test("время события показывается в часовом поясе события (Europe/Kirov = UTC+3)", () => {
  assert.equal(formatTime("2026-07-04T07:00:00Z", "Europe/Kirov"), "10:00");
  assert.equal(formatTime("2026-07-04T07:00:00Z", "UTC"), "07:00");
  assert.equal(formatTime("2026-07-04T21:30:00Z", "Europe/Kirov"), "00:30");        // переход через полночь
  assert.equal(dateKey("2026-07-04T21:30:00Z", "Europe/Kirov"), "2026-07-05");
});

test("форматы даты", () => {
  assert.equal(formatDate("2026-07-04T07:00:00Z", "Europe/Kirov"), "4 июля 2026");
  assert.equal(formatDate("2026-07-04T07:00:00Z", "Europe/Kirov", { weekday: true }), "сб, 4 июля 2026");
  assert.equal(formatDate("2026-07-04T07:00:00Z", "Europe/Kirov", { omitCurrentYear: true, now: new Date("2026-01-01") }), "4 июля");
  assert.equal(formatDateTime("2026-12-31T20:59:00Z", "Europe/Kirov"), "31 декабря 2026, 23:59");
  assert.equal(formatDateRange("2026-07-04T07:00:00Z", "2026-07-04T12:00:00Z", "Europe/Kirov"), "сб, 4 июля 2026, 10:00–15:00");
  assert.equal(formatDateRange("2026-07-04T07:00:00Z", "2026-07-05T09:00:00Z", "Europe/Kirov", new Date("2025-01-01")), "4 июля 2026, 10:00 — 5 июля 2026, 12:00");
  assert.equal(formatDateRange("2026-07-04T07:00:00Z", "2026-07-05T09:00:00Z", "Europe/Kirov", new Date("2026-03-01")), "4 июля, 10:00 — 5 июля, 12:00");
});

test("ключи и заголовки месяцев", () => {
  assert.equal(monthKey("2026-07-31T22:00:00Z", "Europe/Kirov"), "2026-08");       // 1 августа по Кирову
  assert.equal(monthTitle("2026-07"), "Июль 2026");
});

test("локальное время ↔ UTC (поле datetime-local)", () => {
  assert.equal(zonedToUtcIso("2026-07-04", "10:00", "Europe/Kirov"), "2026-07-04T07:00:00.000Z");
  assert.equal(zonedToUtcIso("2026-07-04", "00:00", "Europe/Kirov"), "2026-07-03T21:00:00.000Z");
  assert.equal(zonedToUtcIso("2026-01-15", "12:00", "Europe/Moscow"), "2026-01-15T09:00:00.000Z");
  assert.equal(utcToZonedInput("2026-07-04T07:00:00Z", "Europe/Kirov"), "2026-07-04T10:00");
  assert.equal(zonedInputToUtcIso("2026-07-04T10:00", "Europe/Kirov"), "2026-07-04T07:00:00.000Z");
  assert.equal(zonedInputToUtcIso("", "Europe/Kirov"), null);
  assert.equal(utcToZonedInput(null), "");
  // летнее время (Europe/Berlin): март — смещение меняется
  assert.equal(zonedToUtcIso("2026-07-01", "12:00", "Europe/Berlin"), "2026-07-01T10:00:00.000Z");
  assert.equal(zonedToUtcIso("2026-01-01", "12:00", "Europe/Berlin"), "2026-01-01T11:00:00.000Z");
});

test("склонения и обратный отсчёт", () => {
  assert.deepEqual([1, 2, 5, 11, 21, 22, 25, 111].map((n) => pluralRu(n, ["день", "дня", "дней"])), ["день", "дня", "дней", "дней", "день", "дня", "дней", "дней"]);
  const now = new Date("2026-07-01T12:00:00Z");
  assert.equal(countdown("2026-07-01T12:20:00Z", "2026-07-01T15:00:00Z", now), "через 20 мин");
  assert.equal(countdown("2026-07-01T17:00:00Z", "2026-07-01T20:00:00Z", now), "через 5 ч");
  assert.equal(countdown("2026-07-02T12:00:00Z", "2026-07-02T15:00:00Z", now), "завтра");
  assert.equal(countdown("2026-07-04T12:00:00Z", "2026-07-04T15:00:00Z", now), "через 3 дня");
  assert.equal(countdown("2026-07-01T10:00:00Z", "2026-07-01T15:00:00Z", now), "идёт сейчас");
  assert.equal(countdown("2026-06-30T10:00:00Z", "2026-06-30T15:00:00Z", now), "завершено");
});

test("единицы", () => {
  assert.equal(flat(formatKm(142.34)), "142,3 км");
  assert.equal(formatKm(null), "—");
  assert.equal(flat(formatMeters(1250.4)), "1 250 м");
  assert.equal(formatOffsetMinutes(353), "5:53");
  assert.equal(formatOffsetMinutes(60), "1:00");
  assert.equal(formatTemp(-3.4), "−3°");
  assert.equal(formatTemp(12.6), "+13°");
  assert.equal(formatTemp(0), "0°");
  assert.equal(flat(formatSpeedKmh(100, 3 * 3_600_000)), "33,3 км/ч");
});

test("время результата: формат и разбор взаимно обратимы", () => {
  assert.equal(formatRaceTime(5025600), "1:23:45.6");
  assert.equal(formatRaceTime(1425000), "23:45.0");
  assert.equal(formatRaceTime(null), "—");
  assert.equal(parseRaceTime("1:23:45.6"), 5025600);
  assert.equal(parseRaceTime("23:45"), 1425000);
  assert.equal(parseRaceTime("83:45"), 5025000);
  assert.equal(parseRaceTime("1:75:00"), null);
  assert.equal(parseRaceTime("1:23:61"), null);
  assert.equal(parseRaceTime("abc"), null);
  assert.equal(parseRaceTime("12"), null);
  for (const ms of [0, 59_900, 3_600_000, 5_025_600]) assert.equal(parseRaceTime(formatRaceTime(ms)), ms);
});
