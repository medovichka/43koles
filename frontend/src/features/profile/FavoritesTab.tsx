import { For, Show, createMemo } from "solid-js";
import { A } from "@solidjs/router";
import { EmptyState, ErrorState, LoadMore, Skeleton } from "../../shared/ui/display";
import { EventCardView } from "../events-board/EventCardView";
import { useMyFavorites } from "./api";

export function FavoritesTab() {
  const q = useMyFavorites();
  const items = createMemo(() => q.data?.pages.flatMap((p) => p.items) ?? []);
  return (
    <Show when={!q.isError} fallback={<ErrorState error={q.error} onRetry={() => void q.refetch()} />}>
      <Show when={!q.isPending} fallback={<Skeleton lines={4} />}>
        <Show when={items().length} fallback={<EmptyState icon="heart" title="В избранном пусто" description="Отмечайте события в календаре кнопкой с сердечком — они появятся здесь." action={<A href="/" class="font-medium">К календарю →</A>} />}>
          <ul class="flex flex-col gap-3"><For each={items()}>{(e) => <li><EventCardView event={e} /></li>}</For></ul>
          <LoadMore hasMore={!!q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} />
        </Show>
      </Show>
    </Show>
  );
}
