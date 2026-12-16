import type { Component } from "solid-js";
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";
import { Icon } from "../../shared/ui/icon";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/fields";
import { cn } from "../../shared/ui/cn";
import { daysInMonth, humanRuDate, isDstDay, maskRuDate, maskRuTime, parseRuDate, parseRuTime } from "./event-form";

/*
 * Выбор даты и времени на русском.
 *
 * Одна кнопка «Выбрать дату и время» открывает панель: месяцы, неделя пн–вс, быстрые переходы
 * («Сегодня», «Завтра», «+7 дней», «+30 дней») и выбор времени. На телефоне панель — нижним листом
 * на всю ширину, на десктопе — рядом с кнопкой.
 * Нативный `datetime-local` не подходит: формат ГГГГ-ММ-ДДTЧЧ:ММ, порядок полей и подписи задаёт браузер,
 * а неверный ввод молча сбрасывает значение.
 */

const MONTHS_NOM = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const pad = (n: number) => String(n).padStart(2, "0");
/** Две независимые шкалы вокруг выбранного времени: часы (+/-2 ч, минуты сохраняются) и минуты (+/-10). */
const HOUR_OFFSETS = [-2, -1, 0, 1, 2] as const;
const MINUTE_OFFSETS = [-10, -5, 0, 5, 10] as const;

/** Локальная «сегодняшняя» дата в формате YYYY-MM-DD (для быстрых кнопок пикера). */
export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

interface PickResult { date: string; time: string }

interface DatePickerProps {
  title: string;
  /** Текущие значения (YYYY-MM-DD и ЧЧ:ММ) */
  value: { date: string; time: string };
  onPick: (r: PickResult) => void;
  anchor: () => HTMLElement | undefined;
  onClose: () => void;
  /** Нужна ли строка времени: у чистых дат (регистрация) — нет */
  withTime?: boolean;
}

/**
 * Панель выбора даты. Открывается как немодальный диалог верхнего слоя (`<dialog popover>`):
 * страница остаётся доступной, Esc и клик снаружи закрывают, фокус при закрытии возвращает браузер.
 * На десктопе выравнивается по полю, на телефоне становится нижним листом.
 */
export const DatePicker: Component<DatePickerProps> = (props) => {
  let host!: HTMLDialogElement;
  const withTime = () => props.withTime !== false;
  const initDate = props.value.date && parseRuDate(props.value.date) ? props.value.date : "";
  const initTime = maskRuTime(props.value.time || "10:00");
  const [date, setDate] = createSignal(initDate);
  const [time, setTime] = createSignal(initTime || "10:00");
  const [view, setView] = createSignal((() => {
    const base = props.value.date && parseRuDate(props.value.date) ? props.value.date : todayIso();
    const [y, m] = base.split("-").map(Number) as [number, number];
    return { year: y, month: m };
  })());
  const [focusDay, setFocusDay] = createSignal(initDate ? Number(initDate.slice(8, 10)) || 1 : 1);
  let grid: HTMLDivElement | undefined;

  /* Позиция панели: под полем, справа выровнена по полю, с откатом вверх при нехватке места. */
  const place = () => {
    if (window.matchMedia("(max-width: 767px)").matches) return;   // на телефоне — нижний лист (CSS)
    const anchor = props.anchor();
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const h = host.offsetHeight || 420;
    const above = window.innerHeight - r.bottom < h + 12 && r.top > h + 12;
    host.style.position = "fixed";
    host.style.margin = "0";
    host.style.left = `${Math.max(8, Math.min(window.innerWidth - 352, r.left))}px`;   // по левому краю поля, 8px от края окна
    host.style.top = above ? `${r.top - h - 6}px` : `${r.bottom + 6}px`;
  };

  onMount(() => {
    // Верхний слой есть в Chrome 114+, Firefox 125+, Safari 17+; без него панель всё равно нужна
    if (typeof host.showPopover === "function") host.showPopover();
    else host.setAttribute("open", "fallback");
    place();
    window.addEventListener("resize", place);
    onCleanup(() => window.removeEventListener("resize", place));
    queueMicrotask(() => grid?.querySelector<HTMLButtonElement>(`[data-day="${focusDay()}"]`)?.focus());
    // Закрытие по Esc/клику снаружи закрывает и сам popover — тоже считаем панель закрытой
    const onClick = (e: MouseEvent) => { if (typeof host.showPopover !== "function" && !host.contains(e.target as Node)) props.onClose(); };
    document.addEventListener("mousedown", onClick);
    onCleanup(() => document.removeEventListener("mousedown", onClick));
  });

  // Пишущие события проверяют «светское закрытие» сами: клик по дням не должен закрывать панель
  const onLightDismiss = (e: Event) => { if ((e as ToggleEvent).newState === "closed") props.onClose(); };

  const days = createMemo(() => {
    const v = view();
    const firstWeekday = (new Date(Date.UTC(v.year, v.month - 1, 1)).getUTCDay() + 6) % 7;   // 0 = понедельник
    const cells: Array<number | null> = Array.from({ length: firstWeekday }, () => null);
    for (let d = 1; d <= daysInMonth(v.year, v.month); d++) cells.push(d);
    return cells;
  });
  const shift = (delta: number) => setView((v) => {
    const m = v.month + delta;
    return m < 1 ? { month: 12, year: v.year - 1 } : m > 12 ? { month: 1, year: v.year + 1 } : { month: m, year: v.year };
  });
  const isoOf = (d: number) => `${view().year}-${pad(view().month)}-${pad(d)}`;
  const today = todayIso();

  const choose = (iso: string) => setDate(iso);
  const quick = (daysAhead: number) => { const iso = addDaysIso(today, daysAhead); setDate(iso); const [y, m] = iso.split("-").map(Number) as [number, number]; setView({ year: y, month: m }); };

  const currentHM = createMemo(() => {
    const parsed = parseRuTime(time()) ?? "10:00";
    const [h, m] = parsed.split(":").map(Number) as [number, number];
    return { hour: h, minute: m };
  });
  const hourScale = createMemo(() => HOUR_OFFSETS.map((d) => (currentHM().hour + d + 24) % 24));
  const minuteScale = createMemo(() => MINUTE_OFFSETS.map((d) => (currentHM().minute + d + 60) % 60));
  const setHourOnly = (h: number) => setTime(`${pad(h)}:${pad(currentHM().minute)}`);
  // Минуты меняются по модулю 60 без переключения часа
  const setMinuteOnly = (m: number) => setTime(`${pad(currentHM().hour)}:${pad(m)}`);

  const onKey = (e: KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const delta = step[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    const cur = focusDay();
    const total = daysInMonth(view().year, view().month);
    const next = cur + delta;
    if (next < 1) { shift(-1); setFocusDay(daysInMonth(view().year, view().month)); }
    else if (next > total) { shift(1); setFocusDay(next - total); }
    else setFocusDay(next);
    queueMicrotask(() => grid?.querySelector<HTMLButtonElement>(`[data-day="${focusDay()}"]`)?.focus());
  };

  const apply = () => { props.onPick({ date: date(), time: withTime() ? (parseRuTime(time()) ?? "10:00") : "" }); props.onClose(); };

  return (
    <dialog ref={host} {...{ popover: "manual" }} aria-labelledby="date-picker-title" onToggle={onLightDismiss}
      class="date-picker m-0 w-auto max-w-none overflow-visible border-0 bg-transparent p-0 text-fg" onKeyDown={(e) => { if (e.key === "Escape") props.onClose(); }}>
      {/* На десктопе календарь и время рядом — панель шире поля, но остаётся в пределах экрана */}
      <div class="picker-panel flex w-[21rem] flex-col gap-3 rounded-2xl border border-border bg-surface p-3 shadow-card sm:w-[23.5rem]">
        <div class="flex items-center justify-between gap-2">
          <h2 id="date-picker-title" class="text-sm font-semibold">{props.title}</h2>
          <button type="button" aria-label="Закрыть выбор даты" onClick={props.onClose}
            class="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg">
            <Icon name="x" size={18} />
          </button>
        </div>

        <div class="flex items-center gap-0.5">
          <button type="button" aria-label="Год назад" onClick={() => shift(-12)} class="inline-flex h-9 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg">
            <Icon name="chevron-left" size={15} class="opacity-70" />
          </button>
          <button type="button" aria-label="Предыдущий месяц" onClick={() => shift(-1)} class="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg">
            <Icon name="chevron-left" size={18} />
          </button>
          <span aria-live="polite" class="flex-1 text-center text-sm font-semibold">{MONTHS_NOM[view().month - 1]} {view().year}</span>
          <button type="button" aria-label="Следующий месяц" onClick={() => shift(1)} class="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg">
            <Icon name="chevron-right" size={18} />
          </button>
          <button type="button" aria-label="Год вперёд" onClick={() => shift(12)} class="inline-flex h-9 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg">
            <Icon name="chevron-right" size={15} class="opacity-70" />
          </button>
        </div>

        <div role="grid" aria-label="Календарь" ref={grid} class="grid grid-cols-7 gap-0.5 text-center" onKeyDown={onKey}>
          <For each={WEEKDAYS}>{(w) => <span role="columnheader" class="py-1 text-xs font-medium text-muted">{w}</span>}</For>
          <For each={days()}>
            {(d) => d === null ? <span role="gridcell" /> : (
              <button type="button" role="gridcell" data-day={d} aria-selected={date() === isoOf(d)} tabIndex={focusDay() === d ? 0 : -1}
                class={cn("h-10 w-full rounded-lg text-sm tabular-nums hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 md:h-9",
                  date() === isoOf(d) && "bg-accent font-semibold text-accent-fg hover:bg-accent",
                  isoOf(d) === today && date() !== isoOf(d) && "font-bold text-accent")}
                onClick={() => choose(isoOf(d))} onDblClick={withTime() ? undefined : apply}>{d}</button>
            )}
          </For>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <For each={[["Сегодня", 0], ["Завтра", 1], ["Через неделю", 7], ["Через 30 дней", 30]] as const}>
            {([label, n]) => (
              <button type="button" onClick={() => quick(n)}
                class={cn("min-h-9 rounded-full border px-3 text-xs font-medium", date() === addDaysIso(today, n) ? "border-accent bg-accent-soft text-accent" : "border-border-strong text-fg hover:bg-surface-2")}>{label}</button>
            )}
          </For>
        </div>

        <Show when={withTime()}>
          <div class="flex flex-col gap-2 rounded-xl bg-surface-2 p-2">
            <div class="flex items-center gap-2">
              <Icon name="clock" size={16} class="text-muted" />
              <label for="date-picker-time" class="text-sm font-medium">Время</label>
              <input id="date-picker-time" type="text" inputMode="numeric" autocomplete="off" placeholder="ЧЧ:ММ" value={time()}
                class="ml-auto w-20 rounded-lg border border-border-strong bg-surface px-2 py-1.5 text-center text-sm tabular-nums"
                onInput={(e) => setTime(maskRuTime(e.currentTarget.value))}
                onBlur={() => setTime(parseRuTime(time()) ?? "10:00")} />
            </div>
            <div class="flex flex-col gap-1">
              <span class="text-[11px] text-muted">Часы</span>
              <div class="grid grid-cols-5 gap-1" role="group" aria-label="Выбор часа">
                <For each={hourScale()}>
                  {(h, idx) => (
                    <button type="button" aria-pressed={idx() === 2} onClick={() => setHourOnly(h)}
                      class={cn("h-10 rounded-md text-xs tabular-nums md:h-9", idx() === 2 ? "bg-accent font-semibold text-accent-fg" : "bg-surface text-muted hover:text-fg")}>
                      {pad(h)}
                    </button>
                  )}
                </For>
              </div>
              <span class="mt-1 text-[11px] text-muted">Минуты</span>
              <div class="grid grid-cols-5 gap-1" role="group" aria-label="Выбор минут">
                <For each={minuteScale()}>
                  {(m, idx) => (
                    <button type="button" aria-pressed={idx() === 2} onClick={() => setMinuteOnly(m)}
                      class={cn("h-10 rounded-md text-xs tabular-nums md:h-9", idx() === 2 ? "bg-accent font-semibold text-accent-fg" : "bg-surface text-muted hover:text-fg")}>
                      :{pad(m)}
                    </button>
                  )}
                </For>
              </div>
            </div>
          </div>
          <p class="text-xs text-muted">{date() && parseRuDate(date()) ? humanRuDate(date(), time()) ?? "Выберите дату" : "Выберите дату в календаре"}</p>
        </Show>

        <div class="flex justify-end gap-2">
          <button type="button" onClick={props.onClose} class="min-h-10 rounded-xl px-3 text-sm text-muted hover:bg-surface-2 hover:text-fg">Отмена</button>
          <button type="button" disabled={!date()} onClick={apply} class="min-h-10 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-fg disabled:opacity-50">Готово</button>
        </div>
      </div>
    </dialog>
  );
};

interface DateTimeFieldProps {
  label: string;
  date: string;
  time: string;
  onDate: (iso: string) => void;
  onTime: (hhmm: string) => void;
  dateError?: string | undefined;
  timeError?: string | undefined;
  hint?: string;
  required?: boolean;
  /** Часовой пояс события — для предупреждения о переводе часов */
  timezone?: string;
  class?: string;
}

/** Дата и время: поля «ДД.ММ.ГГГГ» + «ЧЧ:ММ» и кнопка, открывающая календарь с предзаполненными значениями. */
export const DateTimeField: Component<DateTimeFieldProps> = (props) => {
  const [open, setOpen] = createSignal(false);
  let anchor: HTMLSpanElement | undefined;
  const caption = createMemo(() => humanRuDate(props.date, props.time));
  const dst = createMemo(() => (props.timezone && props.date && parseRuDate(props.date) ? isDstDay(props.date, props.timezone) : false));
  const [dateText, setDateText] = createSignal(props.date ? props.date.split("-").reverse().join(".") : "");
  const [timeText, setTimeText] = createSignal(props.time || "");
  // внешнее изменение значения (загрузка события, пикер, отмена) — синхронизируем, свой ввод не трогаем
  let lastDate = props.date;
  let lastTime = props.time;
  createEffect(() => {
    if (props.date !== lastDate) { lastDate = props.date; setDateText(props.date ? props.date.split("-").reverse().join(".") : ""); }
  });
  createEffect(() => {
    if (props.time !== lastTime) { lastTime = props.time; setTimeText(props.time || ""); }
  });

  const onDateInput = (raw: string) => {
    const masked = maskRuDate(raw);
    setDateText(masked);
    if (!masked) { props.onDate(""); return; }
    const iso = parseRuDate(masked);
    if (iso) props.onDate(iso);
  };
  const onTimeInput = (raw: string) => {
    const masked = maskRuTime(raw);
    setTimeText(masked);
    if (!masked) { props.onTime(""); return; }
    const t = parseRuTime(masked);
    if (t) props.onTime(t);
  };
  const clear = () => { setDateText(""); setTimeText(""); props.onDate(""); props.onTime(""); };

  return (
    <fieldset class={cn("flex flex-col gap-2", props.class)}>
      <legend class="mb-1 text-sm font-medium text-fg">
        {props.label}
        <Show when={props.required}><span class="ml-0.5 text-danger" aria-hidden="true">*</span></Show>
      </legend>
      <Show when={props.hint}><p class="text-xs text-muted">{props.hint}</p></Show>
      <span ref={anchor} class="contents" aria-hidden="true" />
      <div class="grid grid-cols-[minmax(0,1fr)_7rem] gap-2.5">
        <TextField label={`Дата: ${props.label}`} hideLabel value={dateText()} onInput={onDateInput} placeholder="ДД.ММ.ГГГГ"
          inputmode="numeric" maxLength={10} error={props.dateError} required={props.required}
          autocomplete="off" />
        <TextField label={`Время: ${props.label}`} hideLabel value={timeText()} onInput={onTimeInput} placeholder="ЧЧ:ММ"
          inputmode="numeric" maxLength={5} error={props.timeError} required={props.required}
          autocomplete="off" />
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open()}
          class="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface px-3 text-sm font-medium text-fg hover:border-accent hover:bg-surface-2 focus-visible:border-accent">
          <Icon name="calendar" size={18} class="text-accent" />{props.date ? "Изменить дату и время" : "Выбрать дату и время"}
        </button>
        <Show when={!props.required}>
          <Button type="button" size="sm" variant="ghost" icon="x" onClick={clear} aria-label={`Отменить: ${props.label}`}>Отменить</Button>
        </Show>
      </div>
      <Show when={caption()}>
        <p class="text-xs text-muted"><span class="visually-hidden">Выбрано: </span>{caption()}</p>
      </Show>
      <Show when={dst()}>
        <p class="flex items-start gap-1.5 text-xs text-warning"><Icon name="alert" size={14} class="mt-0.5" />В этот день в часовом поясе события переводят часы — сверьте время старта.</p>
      </Show>
      <Show when={open()}>
        <Portal>
          <DatePicker title={props.label} value={{ date: props.date, time: props.time || "10:00" }} withTime anchor={() => anchor}
            onPick={(r) => { props.onDate(r.date); if (r.time) props.onTime(r.time); }} onClose={() => setOpen(false)} />
        </Portal>
      </Show>
    </fieldset>
  );
};
