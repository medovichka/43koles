import { useLocation, useNavigate } from "@solidjs/router";
import { Show, createMemo, createSignal } from "solid-js";
import { usePageTitle } from "../app/title";
import { EventTimeline } from "../features/events-board/EventTimeline";
import { FiltersPanel } from "../features/events-board/FiltersPanel";
import { defaultFilters, parseFilters, toSearchParams, type BoardFilters } from "../features/events-board/filters";
import { mapOutToLayers, useMapQuery } from "../features/map/api";
import { MapView } from "../features/map/MapView";
import { useMediaQuery, prefersReducedMotion } from "../shared/lib/media";
import { Icon } from "../shared/ui/icon";
import { Segmented } from "../shared/ui/fields";
import { cn } from "../shared/ui/cn";
import { Alert } from "../shared/ui/display";

export default function HomePage() {
  usePageTitle("");
  const loc = useLocation();
  const navigate = useNavigate();
  const desktop = useMediaQuery("(min-width: 1024px)");

  // состояние фильтров — в URL
  const filters = createMemo(() => parseFilters(new URLSearchParams(loc.search)));
  const setFilters = (f: BoardFilters) => {
    const qs = toSearchParams(f).toString();
    navigate(`${loc.pathname}${qs ? `?${qs}` : ""}`, { replace: true, scroll: false });
  };

  const [highlight, setHighlight] = createSignal<string | null>(null);
  const [view, setView] = createSignal<"list" | "map">("list");
  const [mapEverWanted, setMapEverWanted] = createSignal(false);
  const mapWanted = createMemo(() => {
    const w = desktop() || view() === "map";
    if (w && !mapEverWanted()) setMapEverWanted(true);
    return mapEverWanted();                         // карта монтируется при первом показе и дальше живёт
  });

  const [bbox, setBbox] = createSignal<string | null>(null);
  const mapQuery = useMapQuery(bbox, filters);
  const layers = createMemo(() => mapOutToLayers(mapQuery.data));

  /** Список отрисован всегда (в т.ч. скрыто в режиме карты) — карточку можно найти по id и прокрутить к ней. */
  const revealCard = (id: string) => {
    setHighlight(id);
    if (view() === "map" && !desktop()) setView("list");
    queueMicrotask(() => document.getElementById(`event-${id}`)?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" }));
  };
  /** Миниатюра карты в карточке подсвечивает точку на карте, не уводя со страницы; на мобильном переключает на карту. */
  const showOnMap = (id: string) => {
    setHighlight(id);
    if (!desktop()) setView("map");
  };

  return (
    <div class="mx-auto w-full max-w-[1600px] px-4 py-4 lg:grid lg:grid-cols-[minmax(440px,5fr)_7fr] lg:gap-6 lg:py-5">
      <div class="flex min-w-0 flex-col gap-3">
        <header class="flex flex-col gap-1">
          <h1>Велособытия Кировской области</h1>
          <p class="text-sm text-muted">Шоссе, МТБ и гравий: гонки, марафоны, бреветы и любительские заезды. Маршруты, погода и регистрация — в одном месте.</p>
        </header>
        {/* Панель фильтров была импортирована, но не выведена — поэтому на главной не было фильтров */}
        <FiltersPanel filters={filters()} onChange={setFilters} />
        {/* Попутный контекст для переключателя «Список / Карта» на мобильном */}
        <div class="md:hidden">
          <Segmented label="Режим просмотра" value={view()} onChange={setView} class="w-full"
            options={[{ value: "list", label: "Список", icon: <Icon name="list" size={16} /> }, { value: "map", label: "Карта", icon: <Icon name="map" size={16} /> }]} />
        </div>
        <div class={cn(view() === "map" && "hidden lg:block")}>
          <EventTimeline filters={filters()} highlightId={highlight()} onHover={setHighlight} onReveal={revealCard} onShowOnMap={showOnMap}
            onReset={() => setFilters(defaultFilters())} />
        </div>
      </div>

      <aside aria-label="Карта" class={cn("min-w-0 lg:sticky lg:top-[calc(var(--header-h)+0.75rem)] lg:block lg:h-[calc(100dvh-var(--header-h)-1.5rem)]", view() === "map" ? "block h-[calc(100dvh-var(--header-h)-11rem)]" : "hidden")}>
        <Show when={mapWanted()}>
          <MapView class="h-full" points={layers().points} routes={layers().routes} highlightId={highlight()} onSelect={revealCard} onHover={setHighlight}
            onViewport={(b) => setBbox(b)} fitOnFirstPoints={false} />
        </Show>
        <Show when={mapQuery.data?.truncated}>
          <Alert tone="info" class="mt-2">Показаны не все события в области — приблизьте карту или уточните фильтры.</Alert>
        </Show>
      </aside>
    </div>
  );
}
