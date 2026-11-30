/**
 * Форма события организатора: разбор дат и проверки до отправки на сервер.
 * Правила повторяют бэкенд (app/modules/events/domain.py: validate_dates, service.submit, схемы) — что
 * сервер отклонит, форма должна объяснить на месте и до отправки. Чистые функции, без DOM.
 *
 * Даты хранятся в интерфейсе как «YYYY-MM-DD» + «HH:MM» (настенное время в зоне события), парсятся и
 * собираются в UTC ISO именно по зоне события: исходный код использовал DEFAULT_TZ и сдвигал время
 * событий в других странах.
 */
import { zonedToUtcIso } from "../../shared/lib/format.ts";

const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

/** Поле формы → сообщение об ошибке */
export type FormErrors = Record<string, string>;

/** Дата как вводят люди: «25.01.2026» → «2026-01-25», и то же для «YYYY-MM-DD». null — не дата. */
export function parseRuDate(text: string): string | null {
  const s = text.trim();
  const m = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})$/.exec(s);
  const iso = m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  if (!iso) return null;
  const [y, mo, d] = iso.split("-").map(Number) as [number, number, number];
  if (mo < 1 || mo > 12 || d < 1) return null;
  return d <= daysInMonth(y, mo) ? iso : null;   // «31.02» не превращается в март
}

/** Время вводят как «9:5», «09:05», «9.05», «905» → «09:05». null — некорректно. */
export function parseRuTime(text: string): string | null {
  const s = text.trim();
  const m = /^(\d{1,2})[:.,]?(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h <= 23 && mi <= 59 ? `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}` : null;
}

/** Маска на ввод, ДД.ММ.ГГГГ: только цифры в шаблон, лишние символы отбрасываются. */
export function maskRuDate(text: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  const out: string[] = [];
  for (let i = 0; i < digits.length; i++) {
    if (i === 2 || i === 4) out.push(".");
    out.push(digits[i]!);
  }
  return out.join("");
}

/**
 * Маска на ввод, ЧЧ:ММ. Цифры уже набранных часов не сдвигаются: «17:» + «0» даёт «17:0», а не «01:70».
 * Двоеточие ставит сам человек (иначе автоподстановка путается с двузначными часами); проверка формата
 * и подсказки при этом работают в любом случае.
 */
export function maskRuTime(text: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 4);
  if (!text.includes(":")) return digits;
  const h = text.slice(0, text.indexOf(":")).replace(/\D/g, "").slice(0, 2);
  const rest = digits.slice(Math.min(digits.length, h.length)).slice(0, 2);
  return `${String(Math.min(23, Number(h || digits[0]))).padStart(h.length || 1, "0")}:${rest}`;
}

/** «вс, 25 января 2026 · 10:00» — живая подпись под полем, чтобы не расшифровывать шаблон ввода. */
export function humanRuDate(dateIso: string, time?: string): string | null {
  const iso = parseRuDate(dateIso);
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const weekday = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const t = time && parseRuTime(time);
  return `${weekday}, ${d} ${MONTHS_GEN[m - 1]} ${y}${t ? ` · ${t}` : ""}`;
}

/** «2026-01-25» + «10:00» в зоне tz → ISO UTC. Если введено не всё/ошибочно — null. */
export function toIso(dateIso: string, time: string, tz: string): string | null {
  const d = parseRuDate(dateIso);
  const t = parseRuTime(time);
  return d && t ? zonedToUtcIso(d, t, tz) : null;
}

/** Дней в месяце (1–12); нужен календарю и проверке «31.02». */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Дата в зоне tz → yyyy-mm-dd / hh:mm для полей формы (без перевода в местное время браузера). */
export function isoToParts(iso: string | null | undefined, tz: string): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const at = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${at("year")}-${at("month")}-${at("day")}`, time: `${at("hour")}:${at("minute")}` };
}

/** Переход на летнее/зимнее время в эту дату: в обычные сутки между 00:00 и 23:00 ровно 23 часа. */
export function isDstDay(dateIso: string, tz: string): boolean {
  const at = (h: string) => new Date(zonedToUtcIso(dateIso, h, tz)).getTime();
  return at("23:00") - at("00:00") !== 23 * 3_600_000;
}

export interface EventDraft {
  title: string;
  summary: string;
  descriptionMd: string;
  /** Текущий часовой пояс события */
  timezone: string;
  /** Проверяем ли на «старт в прошлом» (черновик может готовиться задним числом — только при отправке) */
  checkPast: boolean;
  start: { date: string; time: string };
  end: { date: string; time: string };
  registrationMode: string;
  regOpens: { date: string; time: string };
  regDeadline: { date: string; time: string };
  /** строка в поле — пустая значит «не указана» */
  lat: string;
  lon: string;
  externalUrl: string;
  now?: Date;
}

const MAX_URL = 500;
const URL_RE = /^https?:\/\/\S+$/;
const MAX_TITLE = 200;
const MIN_TITLE = 3;
const MAX_SUMMARY = 500;
const MAX_DESC = 20_000;

/** Все расхождения формы с правилами сервера: ключ — поле, значение — что именно не так. */
export function eventFormErrors(d: EventDraft): FormErrors {
  const e: FormErrors = {};
  const now = d.now ?? new Date();

  const title = d.title.trim();
  if (!title) e.title = "Укажите название события";
  else if (title.length < MIN_TITLE) e.title = `Название короче ${MIN_TITLE} символов`;
  else if (title.length > MAX_TITLE) e.title = `Не длиннее ${MAX_TITLE} символов`;
  if (d.summary.trim().length > MAX_SUMMARY) e.summary = `Не длиннее ${MAX_SUMMARY} символов`;
  if (d.descriptionMd.length > MAX_DESC) e.description = `Не длиннее ${MAX_DESC.toLocaleString("ru-RU")} символов`;

  const start = hasValue(d.start) ? toIso(d.start.date, d.start.time, d.timezone) : null;
  const end = hasValue(d.end) ? toIso(d.end.date, d.end.time, d.timezone) : null;
  if (!d.start.date) e.start_date = "Укажите дату старта";
  else if (!parseRuDate(d.start.date)) e.start_date = "Такой даты нет: формат ДД.ММ.ГГГГ";
  else if (!d.start.time) e.start_time = "Укажите время старта";
  else if (!parseRuTime(d.start.time)) e.start_time = "Время в формате ЧЧ:ММ, например 10:00";
  else if (!start) e.start_date = "Дата и время старта некорректны";

  if (!d.end.date) e.end_date = "Укажите дату финиша";
  else if (!parseRuDate(d.end.date)) e.end_date = "Такой даты нет: формат ДД.ММ.ГГГГ";
  else if (!d.end.time) e.end_time = "Укажите время финиша";
  else if (!parseRuTime(d.end.time)) e.end_time = "Время в формате ЧЧ:ММ, например 15:00";
  else if (!end) e.end_date = "Дата и время финиша некорректны";

  if (start && end && new Date(end) <= new Date(start)) {
    e.end_date = "Финиш должен быть позже старта — проверьте дату и время";
  }
  if (start && d.checkPast && new Date(start) <= now) e.start_date = "Дата старта уже прошла";

  const opens = hasValue(d.regOpens) ? toIso(d.regOpens.date, d.regOpens.time, d.timezone) : null;
  const deadline = hasValue(d.regDeadline) ? toIso(d.regDeadline.date, d.regDeadline.time, d.timezone) : null;
  // Необязательные даты: ошибка только если что-то введено, но не складывается в дату+время
  if (hasValue(d.regOpens) && !opens) {
    if (!parseRuTime(d.regOpens.time)) e.reg_opens_time = "Время в формате ЧЧ:ММ, например 09:00";
    else e.reg_opens = "Дата открытия регистрации некорректна";
  }
  if (hasValue(d.regDeadline) && !deadline) {
    if (!parseRuTime(d.regDeadline.time)) e.reg_deadline_time = "Время в формате ЧЧ:ММ, например 23:59";
    else e.reg_deadline = "Дедлайн регистрации некорректен";
  }
  if (hasValue(d.regOpens) && !hasValue(d.regDeadline) && parseRuDate(d.regOpens.date) && parseRuTime(d.regOpens.time)) {
    e.reg_deadline = "Если указано открытие регистрации, укажите и дедлайн";
  }
  if (deadline && start && new Date(deadline) > new Date(start)) {
    e.reg_deadline = "Дедлайн не может быть позже старта — закройте приём до начала";
  }
  if (opens && deadline && new Date(opens) >= new Date(deadline)) {
    e.reg_opens = "Открытие регистрации должно быть раньше дедлайна";
  }

  const lat = d.lat.trim();
  const lon = d.lon.trim();
  if (lat !== "" || lon !== "") {
    const latN = Number(lat);
    const lonN = Number(lon);
    if (lat === "" || lon === "" || Number.isNaN(latN) || Number.isNaN(lonN)) e.start_point = "Укажите обе координаты старта";
    else if (latN < -90 || latN > 90) e.start_point = "Широта — от −90 до 90";
    else if (lonN < -180 || lonN > 180) e.start_point = "Долгота — от −180 до 180";
  }

  const url = d.externalUrl.trim();
  if (url && !(url.length <= MAX_URL && URL_RE.test(url))) e.external_url = "Ссылка должна начинаться с https:// (без пробелов)";
  if (d.registrationMode === "external" && !url) e.external_url = "Для регистрации на внешней площадке нужна ссылка";

  return e;
}

export function hasValue(v: { date: string; time: string }): boolean {
  return v.date.trim() !== "" || v.time.trim() !== "";
}

/** Поля шага «Основное» в порядке документа — для ошибки-сводки и фокуса на первом невалидном. */
export const BASIC_FIELD_ORDER = [
  "title", "summary", "start_date", "end_date", "reg_opens", "reg_deadline", "start_point", "external_url", "description",
] as const;
export type BasicField = (typeof BASIC_FIELD_ORDER)[number];

/** Сообщения сервера (RFC 9457 `errors[]`) → ошибки формы. Имена полей бэкенда → ключи формы. */
export function serverErrors(fields: { field: string; message: string }[]): FormErrors {
  const out: FormErrors = {};
  const map: Record<string, string> = {
    start_at: "start_date", end_at: "end_date", registration_opens_at: "reg_opens", registration_deadline: "reg_deadline",
    start_point: "start_point", external_url: "external_url", title: "title", summary: "summary", description_md: "description",
  };
  for (const f of fields) out[map[f.field] ?? f.field] = f.message;
  return out;
}
