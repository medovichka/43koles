/**
 * Форматирование дат, времени и единиц (ru-RU). Часовые пояса — через Intl (IANA, в т.ч. Europe/Kirov), без внешних зависимостей.
 * Даты события всегда показываются в его собственном часовом поясе (`event.timezone`).
 */
export const DEFAULT_TZ = "Europe/Kirov";

const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const MONTHS_NOM = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

export interface ZonedParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = вс
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function zonedParts(input: string | number | Date, tz: string = DEFAULT_TZ): ZonedParts {
  const date = input instanceof Date ? input : new Date(input);
  const map: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(date)) if (p.type !== "literal") map[p.type] = Number(p.value);
  const year = map.year!, month = map.month!, day = map.day!;
  return { year, month, day, hour: map.hour! % 24, minute: map.minute!, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}

const pad = (n: number) => String(n).padStart(2, "0");

export const formatTime = (iso: string, tz = DEFAULT_TZ): string => {
  const p = zonedParts(iso, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
};

/** «4 июля 2026» (год опускается для текущего года при omitCurrentYear) */
export function formatDate(iso: string, tz = DEFAULT_TZ, opts: { weekday?: boolean; omitCurrentYear?: boolean; now?: Date } = {}): string {
  const p = zonedParts(iso, tz);
  const nowYear = zonedParts(opts.now ?? new Date(), tz).year;
  const base = `${p.day} ${MONTHS_GEN[p.month - 1]}${opts.omitCurrentYear && p.year === nowYear ? "" : ` ${p.year}`}`;
  return opts.weekday ? `${WEEKDAYS[p.weekday]}, ${base}` : base;
}

export const formatDateTime = (iso: string, tz = DEFAULT_TZ, opts: { weekday?: boolean; omitCurrentYear?: boolean; now?: Date } = {}): string =>
  `${formatDate(iso, tz, opts)}, ${formatTime(iso, tz)}`;

export function dateKey(iso: string, tz = DEFAULT_TZ): string {
  const p = zonedParts(iso, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Диапазон события: «сб, 4 июля 2026, 10:00–15:00» или «4 июля, 10:00 — 5 июля, 12:00» */
export function formatDateRange(startIso: string, endIso: string, tz = DEFAULT_TZ, now: Date = new Date()): string {
  if (dateKey(startIso, tz) === dateKey(endIso, tz)) {
    return `${formatDate(startIso, tz, { weekday: true })}, ${formatTime(startIso, tz)}–${formatTime(endIso, tz)}`;
  }
  return `${formatDateTime(startIso, tz, { omitCurrentYear: true, now })} — ${formatDateTime(endIso, tz, { omitCurrentYear: true, now })}`;
}

/** Ключ месяца для липких заголовков доски: «2026-07» → «Июль 2026» */
export const monthKey = (iso: string, tz = DEFAULT_TZ): string => {
  const p = zonedParts(iso, tz);
  return `${p.year}-${pad(p.month)}`;
};
export function monthTitle(key: string): string {
  const [y, m] = key.split("-");
  return `${MONTHS_NOM[Number(m) - 1] ?? key} ${y}`;
}

/** Локальная дата-время в поясе tz → UTC ISO (`2026-07-04`, `10:00`, Europe/Kirov → `2026-07-04T07:00:00.000Z`). */
export function zonedToUtcIso(date: string, time: string, tz = DEFAULT_TZ): string {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  let guess = asUtc;
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(guess, tz);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const diff = shown - asUtc;
    if (diff === 0) break;
    guess -= diff;
  }
  return new Date(guess).toISOString();
}

/** Значение для <input type="datetime-local"> в часовом поясе tz */
export function utcToZonedInput(iso: string | null | undefined, tz = DEFAULT_TZ): string {
  if (!iso) return "";
  const p = zonedParts(iso, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

export function zonedInputToUtcIso(value: string, tz = DEFAULT_TZ): string | null {
  if (!value) return null;
  const [date, time] = value.split("T");
  return date && time ? zonedToUtcIso(date, time.slice(0, 5), tz) : null;
}

export function pluralRu(n: number, forms: readonly [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  return b === 1 ? forms[0] : forms[2];
}

/** Обратный отсчёт до даты: «через 3 дня», «завтра», «через 5 ч», «через 20 мин», «идёт», «прошло» */
export function countdown(startIso: string, endIso: string, now: Date = new Date()): string {
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  const t = now.getTime();
  if (t >= e) return "завершено";
  if (t >= s) return "идёт сейчас";
  const mins = Math.round((s - t) / 60_000);
  if (mins < 60) return `через ${mins} мин`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `через ${hours} ч`;
  const days = Math.round(hours / 24);
  if (days === 1) return "завтра";
  return `через ${days} ${pluralRu(days, ["день", "дня", "дней"])}`;
}

const nf = (digits: number) => new Intl.NumberFormat("ru-RU", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const nfCache = new Map<number, Intl.NumberFormat>();
const num = (v: number, digits: number) => {
  let f = nfCache.get(digits);
  if (!f) nfCache.set(digits, (f = nf(digits)));
  return f.format(v);
};

export const formatKm = (v: number | null | undefined, digits = 1): string => (v == null ? "—" : `${num(v, digits)} км`);
export const formatMeters = (v: number | null | undefined): string => (v == null ? "—" : `${num(Math.round(v), 0)} м`);
export const formatPercent = (v: number | null | undefined, digits = 0): string => (v == null ? "—" : `${num(v, digits)}%`);
export const formatShare = (v: number): string => `${num(Math.round(v * 100), 0)}%`;

/** Время результата: 1:23:45.6 / 23:45.6 */
export function formatRaceTime(ms: number | null | undefined, withTenths = true): string {
  if (ms == null) return "—";
  const tenths = Math.floor((ms % 1000) / 100);
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const base = h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  return withTenths ? `${base}.${tenths}` : base;
}

/** Разбор введённого времени «1:23:45.6» / «23:45» / «83:45» → мс. null — некорректно. */
export function parseRaceTime(input: string): number | null {
  const m = /^\s*(?:(\d{1,3}):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?\s*$/.exec(input);
  if (!m) return null;
  const h = m[1] ? Number(m[1]) : 0;
  const mins = Number(m[2]);
  const secs = Number(m[3]);
  if (secs > 59 || (m[1] && mins > 59)) return null;
  const frac = m[4] ? Number(m[4].padEnd(3, "0")) : 0;
  return ((h * 60 + mins) * 60 + secs) * 1000 + frac;
}

export const formatSpeedKmh = (km: number, ms: number): string => (ms > 0 ? `${num(km / (ms / 3_600_000), 1)} км/ч` : "—");

/** Смещение окна КП (минуты от старта) → «5:53» */
export const formatOffsetMinutes = (min: number | null | undefined): string => (min == null ? "—" : `${Math.floor(min / 60)}:${pad(min % 60)}`);

export function formatWind(speed: number | null | undefined, dir?: string | null): string {
  if (speed == null) return "—";
  return `${num(speed, 0)} м/с${dir ? `, ${dir}` : ""}`;
}
export const formatTemp = (t: number | null | undefined): string => (t == null ? "—" : `${t > 0 ? "+" : t < 0 ? "−" : ""}${Math.abs(Math.round(t))}°`);

/** Сдвиг календарной даты `YYYY-MM-DD` на n дней (без часовых поясов: чистая календарная арифметика). */
export function addDays(dateKeyStr: string, n: number): string {
  const d = new Date(`${dateKeyStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function lastDayOfMonth(dateKeyStr: string): string {
  const [y, m] = dateKeyStr.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

const MONTH_SHORT = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"] as const;
const WEEKDAY_SHORT = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"] as const;

/** Части для «листка календаря» карточки события (в часовом поясе события) */
export function dateLeafParts(iso: string, tz = DEFAULT_TZ): { day: string; month: string; weekday: string; time: string } {
  const p = zonedParts(iso, tz);
  return { day: String(p.day), month: MONTH_SHORT[p.month - 1]!, weekday: WEEKDAY_SHORT[p.weekday]!, time: `${pad(p.hour)}:${pad(p.minute)}` };
}
