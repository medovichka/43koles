/**
 * Состояние фильтров доски живёт в URL (раздел 7.2): ссылку на выборку можно скопировать, кнопка «Назад» работает.
 * parse → валидирует и отбрасывает мусор; toSearchParams → пишет только отличия от значений по умолчанию.
 */
import type { QueryValue } from "../../shared/api/query-string.ts";
import { addDays, dateKey, lastDayOfMonth, zonedParts, zonedToUtcIso } from "../../shared/lib/format.ts";

export type Surface = "asphalt" | "compacted" | "gravel";
export type Sort = "start_asc" | "start_desc";

export interface BoardFilters {
  disciplines: string[];
  formats: string[];
  phases: string[];
  q: string;
  from?: string; // YYYY-MM-DD
  to?: string;
  distanceMin?: number;
  distanceMax?: number;
  ascentMin?: number;
  ascentMax?: number;
  surface?: Surface;
  registrationOpen: boolean;
  hasFreeSlots: boolean;
  favoritesOnly: boolean;
  archived: boolean;
  sort: Sort;
}

export const PHASES = ["registration_soon", "registration_open", "registration_closed", "in_progress", "finished", "cancelled"] as const;
export const PHASE_LABEL: Record<string, string> = {
  registration_soon: "Скоро откроется регистрация", registration_open: "Регистрация открыта", registration_closed: "Регистрация закрыта",
  in_progress: "Идёт сейчас", finished: "Завершено", cancelled: "Отменено",
};
export const SURFACE_LABEL: Record<Surface, string> = { asphalt: "Асфальт", compacted: "Грунтовка", gravel: "Гравий" };

export const defaultFilters = (archived = false): BoardFilters => ({
  disciplines: [], formats: [], phases: [], q: "", registrationOpen: false, hasFreeSlots: false, favoritesOnly: false, archived,
  sort: archived ? "start_desc" : "start_asc",
});

const CODE = /^[a-z][a-z0-9_]{0,30}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const uniq = (xs: string[]) => [...new Set(xs)].sort();
const pickCodes = (sp: URLSearchParams, key: string) => uniq(sp.getAll(key).filter((c) => CODE.test(c)));
const pickNum = (sp: URLSearchParams, key: string, max: number): number | undefined => {
  const raw = sp.get(key);
  if (raw === null || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;
};
const pickDate = (sp: URLSearchParams, key: string): string | undefined => {
  const v = sp.get(key);
  if (!v || !DATE.test(v)) return undefined;
  return Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? undefined : v;
};

export function parseFilters(sp: URLSearchParams, archived = false): BoardFilters {
  const base = defaultFilters(archived);
  const surface = sp.get("surface");
  const sort = sp.get("sort");
  return {
    ...base,
    disciplines: pickCodes(sp, "discipline"),
    formats: pickCodes(sp, "format"),
    phases: pickCodes(sp, "phase").filter((p) => (PHASES as readonly string[]).includes(p)),
    q: (sp.get("q") ?? "").trim().slice(0, 100),
    from: pickDate(sp, "from"),
    to: pickDate(sp, "to"),
    distanceMin: pickNum(sp, "dmin", 5000),
    distanceMax: pickNum(sp, "dmax", 5000),
    ascentMin: pickNum(sp, "amin", 50000),
    ascentMax: pickNum(sp, "amax", 50000),
    surface: surface === "asphalt" || surface === "compacted" || surface === "gravel" ? surface : undefined,
    registrationOpen: sp.get("reg") === "1",
    hasFreeSlots: sp.get("free") === "1",
    favoritesOnly: sp.get("fav") === "1",
    sort: sort === "start_asc" || sort === "start_desc" ? sort : base.sort,
  };
}

export function toSearchParams(f: BoardFilters, archived = false): URLSearchParams {
  const sp = new URLSearchParams();
  for (const d of uniq(f.disciplines)) sp.append("discipline", d);
  for (const x of uniq(f.formats)) sp.append("format", x);
  for (const x of uniq(f.phases)) sp.append("phase", x);
  if (f.q.trim()) sp.set("q", f.q.trim());
  if (f.from) sp.set("from", f.from);
  if (f.to) sp.set("to", f.to);
  if (f.distanceMin !== undefined) sp.set("dmin", String(f.distanceMin));
  if (f.distanceMax !== undefined) sp.set("dmax", String(f.distanceMax));
  if (f.ascentMin !== undefined) sp.set("amin", String(f.ascentMin));
  if (f.ascentMax !== undefined) sp.set("amax", String(f.ascentMax));
  if (f.surface) sp.set("surface", f.surface);
  if (f.registrationOpen) sp.set("reg", "1");
  if (f.hasFreeSlots) sp.set("free", "1");
  if (f.favoritesOnly) sp.set("fav", "1");
  if (f.sort !== defaultFilters(archived).sort) sp.set("sort", f.sort);
  return sp;
}

/** Параметры запроса GET /events и GET /events/map (имена — как в OpenAPI backend). */
export function toApiQuery(f: BoardFilters, tz = "Europe/Kirov"): Record<string, QueryValue> {
  return {
    "discipline[]": f.disciplines, "format[]": f.formats, "phase[]": f.phases,
    archived: f.archived, q: f.q.trim() || undefined,
    from: f.from ? zonedToUtcIso(f.from, "00:00", tz) : undefined,
    to: f.to ? zonedToUtcIso(addDay(f.to), "00:00", tz) : undefined,   // «по» включает весь выбранный день
    distance_min: f.distanceMin, distance_max: f.distanceMax, ascent_min: f.ascentMin, ascent_max: f.ascentMax,
    surface: f.surface, registration_open: f.registrationOpen || undefined, has_free_slots: f.hasFreeSlots || undefined,
    favorites_only: f.favoritesOnly || undefined, sort: f.sort,
  };
}

function addDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function activeFilterCount(f: BoardFilters): number {
  return f.disciplines.length + f.formats.length + f.phases.length + (f.q.trim() ? 1 : 0) + (f.from || f.to ? 1 : 0)
    + (f.distanceMin !== undefined || f.distanceMax !== undefined ? 1 : 0) + (f.ascentMin !== undefined || f.ascentMax !== undefined ? 1 : 0)
    + (f.surface ? 1 : 0) + +f.registrationOpen + +f.hasFreeSlots + +f.favoritesOnly;
}

export function toggle(list: readonly string[], value: string): string[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

// ───────────── быстрые периоды ─────────────
export type Preset = "today" | "weekend" | "month";
export interface DateSpan { from: string; to: string }

/** Диапазон дат быстрого фильтра в часовом поясе tz. «Выходные» — ближайшие сб–вс (в выходной — остаток выходных). */
export function presetRange(preset: Preset, now: Date, tz = "Europe/Kirov"): DateSpan {
  const today = dateKey(now.toISOString(), tz);
  if (preset === "today") return { from: today, to: today };
  if (preset === "month") return { from: today, to: lastDayOfMonth(today) };
  const wd = zonedParts(now, tz).weekday;                 // 0 = вс … 6 = сб
  if (wd === 6) return { from: today, to: addDays(today, 1) };
  if (wd === 0) return { from: today, to: today };
  return { from: addDays(today, 6 - wd), to: addDays(today, 7 - wd) };
}

export function activePreset(f: Pick<BoardFilters, "from" | "to">, now: Date, tz = "Europe/Kirov"): Preset | null {
  if (!f.from || !f.to) return null;
  for (const p of ["today", "weekend", "month"] as const) {
    const r = presetRange(p, now, tz);
    if (r.from === f.from && r.to === f.to) return p;
  }
  return null;
}

export const yearSpan = (year: number): DateSpan => ({ from: `${year}-01-01`, to: `${year}-12-31` });
export const activeYear = (f: Pick<BoardFilters, "from" | "to">): number | null => {
  const m = f.from && f.to && /^(\d{4})-01-01$/.exec(f.from);
  return m && f.to === `${m[1]}-12-31` ? Number(m[1]) : null;
};
