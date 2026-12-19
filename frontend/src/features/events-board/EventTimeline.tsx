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
    <div class="flex flex-col">
      <p class="visually-hidden" role="status" aria-live="polite">
        {query.isPending ? "Загрузка событий" : `Показано ${items().length} ${pluralRu(items().length, ["событие", "события", "событий"])}`}
      </p>
      <Show when={!query.isError} fallback={<ErrorState error={query.error} onRetry={() => void query.refetch()} />}>
        <Show when={!query.isPending} fallback={<div class="flex flex-col" aria-busy="true"><EventCardSkeleton /><EventCardSkeleton /><EventCardSkeleton /></div>}>
          <Show when={items().length > 0} fallback={
            <EmptyState icon="search" title="Ничего не найдено" description={props.emptyHint ?? "Попробуйте изменить фильтры или расширить период."}
              action={activeFilterCount(props.filters) > 0 && props.onReset ? <Button variant="secondary" onClick={props.onReset}>Сбросить фильтры</Button> : undefined} />}>
            <For each={groups()}>
              {([key, list]) => (
                <section aria-labelledby={`month-${key}`} class="sticky-month flex flex-col">
                  <h2 id={`month-${key}`} class="sticky top-[var(--header-h)] z-10 -mx-4 flex items-baseline justify-between border-b border-border bg-bg px-4 pb-2 pt-5 md:mx-0 md:px-0">
                    <span class="font-display text-xl font-semibold capitalize">{monthTitle(key)}</span>
                    <span class="text-[0.8125rem] font-normal tabular-nums text-muted">{list.length} {pluralRu(list.length, ["старт", "старта", "стартов"])}</span>
                  </h2>
                  <ul class="feed flex flex-col divide-y divide-border">
                    <For each={list}>
                      {(e) => (
                        <li>
                          <EventCardView event={e} highlighted={props.highlightId === e.id} onHover={props.onHover} />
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
