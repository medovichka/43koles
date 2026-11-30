import { A, useLocation, useNavigate } from "@solidjs/router";
import { createMemo } from "solid-js";
import { usePageTitle } from "../app/title";
import { EventTimeline } from "../features/events-board/EventTimeline";
import { FiltersPanel } from "../features/events-board/FiltersPanel";
import { defaultFilters, parseFilters, toSearchParams, type BoardFilters } from "../features/events-board/filters";

export default function ArchivePage() {
  usePageTitle("Архив событий");
  const loc = useLocation();
  const navigate = useNavigate();
  const filters = createMemo(() => parseFilters(new URLSearchParams(loc.search), true));
  const setFilters = (f: BoardFilters) => {
    const qs = toSearchParams(f, true).toString();
    navigate(`${loc.pathname}${qs ? `?${qs}` : ""}`, { replace: true, scroll: false });
  };
  return (
    <div class="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6">
      <nav aria-label="Хлебные крошки" class="text-sm text-muted"><A href="/">Календарь</A> <span aria-hidden="true">/</span> <span>Архив</span></nav>
      <header class="flex flex-col gap-1">
        <h1>Архив событий</h1>
        <p class="text-sm text-muted">Прошедшие старты с результатами и протоколами. Выберите год, дисциплину или найдите событие по названию.</p>
      </header>
      <FiltersPanel archived filters={filters()} onChange={setFilters} />
      <EventTimeline filters={filters()} onReset={() => setFilters(defaultFilters(true))} emptyHint="В архиве нет событий по выбранным условиям." />
    </div>
  );
}
