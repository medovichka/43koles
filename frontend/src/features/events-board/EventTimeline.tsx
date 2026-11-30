import type { Component } from "solid-js";
import { For, Show, createMemo } from "solid-js";
import type { EventCard } from "../../shared/api/types";
import { monthKey, monthTitle, pluralRu } from "../../shared/lib/format";
import { Button } from "../../shared/ui/button";
import { EmptyState, ErrorState, LoadMore } from "../../shared/ui/display";
import { useBoardQuery } from "./api";
import { EventCardSkeleton, EventCardView } from "./EventCardView";
import { activeFilterCount, type BoardFilters } from "./filters";

export interface EventTimelineProps {
  filters: BoardFilters;
  highlightId?: string | null;
  onHover?: (id: string | null) => void;
  /** Прокрутить к карточке и подсветить (клик по пину карты) */
  onReveal?: (id: string) => void;
  /** Показать точку на карте (кнопка на миниатюре карты в карточке) */
  onShowOnMap?: (id: string) => void;
  onReset?: () => void;
  emptyHint?: string;
}

/** Хронологическая лента с липкими заголовками месяцев и догрузкой по кнопке (курсорная пагинация). */
export const EventTimeline: Component<EventTimelineProps> = (props) => {
  const query = useBoardQuery(() => props.filters);
  const items = createMemo(() => query.data?.pages.flatMap((p) => p.items) ?? []);
  const groups = createMemo(() => {
    const map = new Map<string, EventCard[]>();
    for (const e of items()) {
      const key = monthKey(e.start_at, e.timezone);
      const list = map.get(key);
      if (list) list.push(e); else map.set(key, [e]);
    }
    return [...map];
  });

  return (
    <div class="flex flex-col gap-2">
      <p class="visually-hidden" role="status" aria-live="polite">
        {query.isPending ? "Загрузка событий" : `Показано ${items().length} ${pluralRu(items().length, ["событие", "события", "событий"])}`}
      </p>
      <Show when={!query.isError} fallback={<ErrorState error={query.error} onRetry={() => void query.refetch()} />}>
        <Show when={!query.isPending} fallback={<div class="flex flex-col gap-3" aria-busy="true"><EventCardSkeleton /><EventCardSkeleton /><EventCardSkeleton /></div>}>
          <Show when={items().length > 0} fallback={
            <EmptyState icon="search" title="Ничего не найдено" description={props.emptyHint ?? "Попробуйте изменить фильтры или расширить период."}
              action={activeFilterCount(props.filters) > 0 && props.onReset ? <Button variant="secondary" onClick={props.onReset}>Сбросить фильтры</Button> : undefined} />}>
            <For each={groups()}>
              {([key, list]) => (
                <section aria-labelledby={`month-${key}`} class="sticky-month flex flex-col gap-3">
                  <h2 id={`month-${key}`} class="sticky top-[var(--header-h)] z-10 -mx-4 bg-bg/95 text-sm font-semibold uppercase tracking-wide text-muted backdrop-blur md:mx-0">
                    <span class="block px-4 py-2 pt-1 md:px-0">{monthTitle(key)}</span>
                  </h2>
                  <ul class="feed flex flex-col gap-3">
                    <For each={list}>
                      {(e) => (
                        <li>
                          <EventCardView event={e} highlighted={props.highlightId === e.id} onHover={props.onHover}
                            onShowOnMap={props.onShowOnMap ? () => props.onShowOnMap!(e.id) : undefined} />
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              )}
            </For>
            <LoadMore hasMore={!!query.hasNextPage} loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} />
          </Show>
        </Show>
      </Show>
    </div>
  );
};
