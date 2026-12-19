import type { Component } from "solid-js";
import { For, Show, createEffect, createSignal, on, onCleanup } from "solid-js";
import { Dynamic } from "solid-js/web";
import { isAuthed } from "../../shared/api/session";
import { DEFAULT_TZ } from "../../shared/lib/format";
import { Button, IconButton } from "../../shared/ui/button";
import { Chip } from "../../shared/ui/display";
import { DateRange, NumberRange, SelectField, TextField } from "../../shared/ui/fields";
import { Icon } from "../../shared/ui/icon";
import { Drawer } from "../../shared/ui/overlays";
import { useDictionaries } from "./api";
import {
  PHASES, PHASE_LABEL, SURFACE_LABEL, activeFilterCount, activePreset, activeYear, defaultFilters, presetRange, toggle, yearSpan, type BoardFilters, type Preset, type Surface,
} from "./filters";

const PRESETS: Array<{ id: Preset; label: string }> = [{ id: "today", label: "Сегодня" }, { id: "weekend", label: "Выходные" }, { id: "month", label: "Этот месяц" }];

export interface FiltersPanelProps {
  filters: BoardFilters;
  onChange: (next: BoardFilters) => void;
  /** Режим архива: вместо быстрых периодов — годы, без фильтров по фазе регистрации */
  archived?: boolean;
}

export const FiltersPanel: Component<FiltersPanelProps> = (props) => {
  const dict = useDictionaries();
  const [open, setOpen] = createSignal(false);
  const [text, setText] = createSignal(props.filters.q);
  const f = () => props.filters;
  const patch = (p: Partial<BoardFilters>) => props.onChange({ ...f(), ...p });

  // поиск — с дебаунсом 350 мс; внешнее изменение q (сброс, «Назад») синхронизируется в поле
  let timer: ReturnType<typeof setTimeout> | undefined;
  createEffect(on(() => props.filters.q, (q) => { if (q !== text()) setText(q); }, { defer: true }));
  onCleanup(() => clearTimeout(timer));
  const onSearch = (v: string) => {
    setText(v);
    clearTimeout(timer);
    timer = setTimeout(() => patch({ q: v }), 350);
  };

  const now = new Date();
  const preset = () => activePreset(f(), now, DEFAULT_TZ);
  const year = () => activeYear(f());
  const years = () => Array.from({ length: 5 }, (_, i) => now.getFullYear() - i);
  const count = () => activeFilterCount(f());
  const reset = () => { setText(""); props.onChange(defaultFilters(props.archived)); };

  const group = (legend: string, body: () => import("solid-js").JSX.Element) => (
    <fieldset class="flex flex-col gap-2 border-t border-border pt-3"><legend class="float-left mb-2 w-full text-sm font-semibold">{legend}</legend>
      <div class="flex flex-wrap gap-2">{body()}</div>
    </fieldset>
  );

  return (
    /* v3: первой — кнопка «Фильтры» (открывает панель со всеми условиями), рядом поиск. Ряд быстрых кнопок убран:
       на телефоне он уезжал за экран, а условия дублировались в панели. */
    <section aria-label="Фильтры событий" class="flex items-center gap-2">
      <Button variant={count() > 0 ? "primary" : "secondary"} icon="sliders" class="shrink-0" onClick={() => setOpen(true)} aria-haspopup="dialog">
        Фильтры<Show when={count() > 0}><span class="tabular-nums">{count()}</span></Show>
      </Button>
      {/* <search> — нативная семантика поиска. Тег создаётся строкой через Dynamic: в JSX элемент
          `<search>` затеняет замерный `search()` (тот же идентификатор), и компилятор Solid воспринимает его как компонент. */}
      <Dynamic component="search" class="relative block min-w-0 flex-1">
        <Icon name="search" size={18} class="pointer-events-none absolute left-3 top-1/2 z-[1] -translate-y-1/2 text-muted" />
        <TextField type="search" label="Поиск по названию, месту, адресу" hideLabel placeholder="Поиск"
          class="[&_input]:pl-10" value={text()} onInput={onSearch} />
      </Dynamic>
      <Show when={count() > 0}><IconButton icon="x" label="Сбросить фильтры" onClick={reset} class="shrink-0" /></Show>

      <Drawer open={open()} onOpenChange={setOpen} title="Фильтры"
        footer={<><Button variant="ghost" class="flex-1" onClick={reset}>Сбросить</Button><Button class="flex-1" onClick={() => setOpen(false)}>Показать</Button></>}>
        <div class="flex flex-col gap-5">
          <Show when={!props.archived} fallback={group("Год", () => (
            <>
              {/* «Все годы» — явный возврат ко всему архиву: иначе после выбора года не видно, как его снять */}
              <Chip selected={year() === null} onToggle={() => patch({ from: undefined, to: undefined })}>Все годы</Chip>
              <For each={years()}>{(y) => <Chip selected={year() === y} onToggle={(on) => patch(on ? yearSpan(y) : { from: undefined, to: undefined })}>{y}</Chip>}</For>
            </>
          ))}>
            {group("Когда", () => <For each={PRESETS}>{(p) => <Chip selected={preset() === p.id} onToggle={(on) => patch(on ? presetRange(p.id, new Date(), DEFAULT_TZ) : { from: undefined, to: undefined })}>{p.label}</Chip>}</For>)}
          </Show>
          {group("Дисциплина", () => <For each={dict.data?.disciplines ?? []}>{(d) => <Chip selected={f().disciplines.includes(d.code)} onToggle={() => patch({ disciplines: toggle(f().disciplines, d.code) })}>{d.title}</Chip>}</For>)}
          <Show when={!props.archived || isAuthed()}>
            {group("Запись", () => (
              <>
                <Show when={!props.archived}>
                  <Chip selected={f().registrationOpen} onToggle={(on) => patch({ registrationOpen: on })}>Регистрация открыта</Chip>
                  <Chip selected={f().hasFreeSlots} onToggle={(on) => patch({ hasFreeSlots: on })}>Есть места</Chip>
                </Show>
                <Show when={isAuthed()}><Chip selected={f().favoritesOnly} onToggle={(on) => patch({ favoritesOnly: on })}>Только избранное</Chip></Show>
              </>
            ))}
          </Show>
          {group("Формат", () => <For each={dict.data?.event_formats ?? []}>{(x) => <Chip selected={f().formats.includes(x.code)} onToggle={() => patch({ formats: toggle(f().formats, x.code) })}>{x.title}</Chip>}</For>)}
          <Show when={!props.archived}>
            {group("Статус", () => <For each={PHASES.filter((p) => p !== "finished")}>{(p) => <Chip selected={f().phases.includes(p)} onToggle={() => patch({ phases: toggle(f().phases, p) })}>{PHASE_LABEL[p]}</Chip>}</For>)}
          </Show>
          <div class="flex flex-col gap-5 border-t border-border pt-3">
            <DateRange from={f().from} to={f().to} onChange={(from, to) => patch({ from, to })} />
            <NumberRange label="Дистанция" unit="км" min={f().distanceMin} max={f().distanceMax} onChange={(a, b) => patch({ distanceMin: a, distanceMax: b })} />
            <NumberRange label="Набор высоты" unit="м" min={f().ascentMin} max={f().ascentMax} onChange={(a, b) => patch({ ascentMin: a, ascentMax: b })} />
            <SelectField label="Покрытие" value={f().surface ?? ""} onChange={(v) => patch({ surface: (v || undefined) as Surface | undefined })}
              options={[{ value: "", label: "Любое" }, ...(Object.entries(SURFACE_LABEL) as Array<[Surface, string]>).map(([value, label]) => ({ value, label }))]} />
            <SelectField label="Сортировка" value={f().sort} onChange={(v) => patch({ sort: v })}
              options={[{ value: "start_asc", label: "Сначала ближайшие" }, { value: "start_desc", label: "Сначала поздние" }]} />
          </div>
        </div>
      </Drawer>
    </section>
  );
};
