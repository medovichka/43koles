import { For, Show } from "solid-js";
import { formatDateTime } from "../../shared/lib/format";
import { Badge, Card } from "../../shared/ui/display";
import { useAnnouncementsQuery } from "./api";

export function AnnouncementsList(props: { eventId: string; count: number; timezone: string }) {
  const q = useAnnouncementsQuery(() => props.eventId, () => props.count > 0);
  return (
    <Show when={props.count > 0 && (q.data?.length ?? 0) > 0}>
      <section aria-labelledby="ann-h" class="flex flex-col gap-3">
        <h2 id="ann-h" class="text-lg">Объявления организатора</h2>
        <For each={q.data}>
          {(a) => (
            <Card class="flex flex-col gap-2 border-l-[3px] border-l-fg">
              <div class="flex flex-wrap items-center gap-2"><h3>{a.title}</h3><Show when={a.pinned}><Badge tone="accent" icon="flag">Закреплено</Badge></Show><time class="ml-auto text-xs text-muted" datetime={a.created_at}>{formatDateTime(a.created_at, props.timezone)}</time></div>
              <div class="rich-text text-sm" innerHTML={a.body_html} />
            </Card>
          )}
        </For>
      </section>
    </Show>
  );
}
