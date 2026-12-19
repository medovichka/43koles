import { useLocation, useNavigate } from "@solidjs/router";
import { PageHeader } from "../shared/ui/layout";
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
    <div class="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-5 md:py-8">
      <PageHeader crumbs={[{ href: "/", label: "Календарь" }, { label: "Архив" }]} title="Архив и результаты"
        description="Прошедшие старты с протоколами. Выберите год или дисциплину, или найдите событие по названию." />
      <FiltersPanel archived filters={filters()} onChange={setFilters} />
      <EventTimeline filters={filters()} onReset={() => setFilters(defaultFilters(true))} emptyHint="В архиве нет событий по выбранным условиям." />
    </div>
  );
}
