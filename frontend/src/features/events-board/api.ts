import { createInfiniteQuery, createMutation, createQuery, keepPreviousData, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/solid-query";
import type { Accessor } from "solid-js";
import { api } from "../../shared/api/session";
import { qk } from "../../shared/api/keys";
import type { Dictionaries, EventCard, EventDetail, Page } from "../../shared/api/types";
import { toast } from "../../shared/ui/toast";
import { toApiQuery, type BoardFilters } from "./filters";

export const PAGE_SIZE = 20;

export function useDictionaries() {
  return createQuery(() => ({ queryKey: qk.dictionaries, queryFn: ({ signal }) => api.get<Dictionaries>("/dictionaries", { auth: false, signal }),  }));
}

/**
 * Бесконечная лента событий; ключ зависит от всего набора фильтров.
 * При смене фильтра прошлая выборка остаётся на экране, пока грузится новая: список не «схлопывается»
 * до пустоты и не мигает скелетонами на каждого нажатия чипа.
 */
export function useBoardQuery(filters: Accessor<BoardFilters>) {
  return createInfiniteQuery(() => ({
    queryKey: qk.events.board(filters()),
    queryFn: ({ pageParam, signal }) => api.get<Page<EventCard>>("/events", { query: { ...toApiQuery(filters()), cursor: pageParam, limit: PAGE_SIZE }, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: Page<EventCard>) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
  }));
}

/** Точечное обновление события во всех кэшах (оптимистичные мутации: избранное, статус заявки). */
export function patchEventInCaches(qc: QueryClient, id: string, patch: Partial<EventCard>): void {
  qc.setQueriesData<InfiniteData<Page<EventCard>>>({ queryKey: ["events", "board"] }, (old) =>
    old ? { ...old, pages: old.pages.map((p) => ({ ...p, items: p.items.map((e) => (e.id === id ? { ...e, ...patch } : e)) })) } : old);
  qc.setQueriesData<InfiniteData<Page<EventCard>>>({ queryKey: qk.events.favorites }, (old) =>
    old ? { ...old, pages: old.pages.map((p) => ({ ...p, items: p.items.map((e) => (e.id === id ? { ...e, ...patch } : e)) })) } : old);
  qc.setQueriesData<EventDetail>({ queryKey: ["events", "detail"] }, (old) => (old && old.id === id ? { ...old, ...patch } : old));
  // Детальные данные события могут быть в кэше под slug (ключ ["events","detail",slug]) — обновляем и их,
  // иначе на странице события сердечко не менялось до следующего refetch.
  qc.setQueriesData<EventDetail>({ predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === "events" && q.queryKey[1] === "detail" },
    (old) => (old && old.id === id ? { ...old, ...patch } : old));
}

export function useToggleFavorite() {
  const qc = useQueryClient();
  return createMutation(() => ({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => (on ? api.put<void>(`/users/me/favorites/${id}`) : api.delete<void>(`/users/me/favorites/${id}`)),
    onMutate: ({ id, on }) => patchEventInCaches(qc, id, { is_favorite: on }),
    onError: (err, { id, on }) => {
      patchEventInCaches(qc, id, { is_favorite: !on });           // откат оптимистичного обновления
      toast.error(err instanceof Error ? err.message : "Не удалось изменить избранное");
    },
    onSuccess: () => {
      // Инвалидируем весь префикс ["events"]: доска, карта, избранное и детали показывают is_favorite
      void qc.invalidateQueries({ queryKey: qk.events.all });
    },
  }));
}
