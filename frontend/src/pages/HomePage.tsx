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

  return (
    <div class="mx-auto w-full max-w-[1600px] px-4 py-5 lg:grid lg:grid-cols-[minmax(460px,5fr)_7fr] lg:gap-8 lg:py-6">
      <div class="flex min-w-0 flex-col gap-4">
        {/* Герой: короткое обещание продукта + три дисциплины как смысловые якоря */}
        <header class="relative overflow-hidden rounded-3xl border border-border/70 bg-surface px-5 py-6 md:px-7 md:py-8">
          <div aria-hidden="true" class="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-accent/20 blur-3xl" />
          <div aria-hidden="true" class="pointer-events-none absolute -bottom-24 right-24 h-48 w-48 rounded-full bg-road/15 blur-3xl" />
          <p class="relative text-xs font-bold uppercase tracking-[0.14em] text-accent">Календарь велосезона</p>
          <h1 class="relative mt-2 max-w-xl text-balance">Велособытия Кировской области</h1>
          <p class="relative mt-2 max-w-xl text-sm text-muted md:text-base">Гонки, марафоны, бреветы и любительские заезды. Маршрут, погода на старте и запись — на одной странице.</p>
          <ul class="relative mt-4 flex flex-wrap gap-2 text-xs font-semibold" aria-label="Дисциплины">
            <li class="inline-flex items-center gap-1.5 rounded-full bg-road/15 px-3 py-1 text-road"><Icon name="road" size={14} />Шоссе</li>
            <li class="inline-flex items-center gap-1.5 rounded-full bg-mtb/15 px-3 py-1 text-mtb"><Icon name="mountain" size={14} />МТБ</li>
            <li class="inline-flex items-center gap-1.5 rounded-full bg-gravel/15 px-3 py-1 text-gravel"><Icon name="layers" size={14} />Гравий</li>
          </ul>
        </header>
        {/* Панель фильтров была импортирована, но не выведена — поэтому на главной не было фильтров */}
        <FiltersPanel filters={filters()} onChange={setFilters} />
        {/* Попутный контекст для переключателя «Список / Карта» на мобильном */}
        <div class="md:hidden">
          <Segmented label="Режим просмотра" value={view()} onChange={setView} class="w-full"
            options={[{ value: "list", label: "Список", icon: <Icon name="list" size={16} /> }, { value: "map", label: "Карта", icon: <Icon name="map" size={16} /> }]} />
        </div>
        <div class={cn(view() === "map" && "hidden lg:block")}>
          <EventTimeline filters={filters()} highlightId={highlight()} onHover={setHighlight} onReveal={revealCard}
            onReset={() => setFilters(defaultFilters())} />
        </div>
      </div>

      <aside aria-label="Карта" class={cn("relative min-w-0 overflow-hidden rounded-3xl border border-border/70 bg-surface shadow-card lg:sticky lg:top-[calc(var(--header-h)+1rem)] lg:block lg:h-[calc(100dvh-var(--header-h)-2rem)]", view() === "map" ? "mt-3 block h-[calc(100dvh-var(--header-h)-12rem)]" : "hidden")}>
        <Show when={mapWanted()}>
          <MapView class="h-full" points={layers().points} routes={layers().routes} highlightId={highlight()} onSelect={revealCard} onHover={setHighlight}
            onViewport={(b) => setBbox(b)} fitOnFirstPoints={false} />
        </Show>
        <Show when={mapQuery.data?.truncated}>
          <Alert tone="info" class="absolute inset-x-3 bottom-3 z-10 shadow-pop">Показаны не все события в области — приблизьте карту или уточните фильтры.</Alert>
        </Show>
      </aside>
    </div>
  );
}
