import { For, Show, createMemo, createSignal } from "solid-js";
import { A } from "@solidjs/router";
import { createInfiniteQuery, keepPreviousData } from "@tanstack/solid-query";
import { usePageTitle } from "../app/title";
import { api } from "../shared/api/session";
import { qk } from "../shared/api/keys";
import type { EventStatus, OrganizerEventListItem, Page } from "../shared/api/types";
import { dateLeafParts } from "../shared/lib/format";
import { DateLeaf, PageHeader } from "../shared/ui/layout";
import { ButtonLink } from "../shared/ui/button";
import { Badge, Card, Chip, COLLAB_ROLE_LABEL, DisciplineBadge, EmptyState, ErrorState, LoadMore, Skeleton, type Tone } from "../shared/ui/display";

const STATUS_META: Record<EventStatus, { label: string; tone: Tone }> = {
  draft: { label: "Черновик", tone: "neutral" },
  pending_review: { label: "На модерации", tone: "warning" },
  published: { label: "Опубликовано", tone: "success" },
  rejected: { label: "Отклонено", tone: "danger" },
  completed: { label: "Завершено", tone: "accent" },
  cancelled: { label: "Отменено", tone: "danger" },
};
/** Подсказка «что дальше» в строке события — вместо голой даты, которая уже есть в листке календаря */
const NEXT_STEP: Record<EventStatus, string> = {
  draft: "Черновик: заполните чек-лист и отправьте на модерацию",
  pending_review: "Ждёт проверки модератором — обычно до суток",
  published: "Опубликовано: следите за заявками",
  rejected: "Возвращено на доработку — откройте, чтобы увидеть замечания",
  completed: "Завершено: загрузите протокол, если ещё не опубликован",
  cancelled: "Отменено, участники уведомлены",
};
const FILTERS: Array<{ id: EventStatus | null; label: string }> = [
  { id: null, label: "Все" }, { id: "draft", label: "Черновики" }, { id: "pending_review", label: "На модерации" },
  { id: "published", label: "Опубликованные" }, { id: "completed", label: "Завершённые" }, { id: "rejected", label: "Отклонённые" },
];
const ROLE_LABEL: Partial<Record<OrganizerEventListItem["my_role"], string>> = { ...COLLAB_ROLE_LABEL, admin: "Администратор" };

export default function OrganizerPage() {
  usePageTitle("Кабинет организатора");
  const [status, setStatus] = createSignal<EventStatus | null>(null);
  const q = createInfiniteQuery(() => ({
    queryKey: qk.organizer.events(status()),
    queryFn: ({ pageParam, signal }) => api.get<Page<OrganizerEventListItem>>("/organizer/events", { query: { status: status() ?? undefined, cursor: pageParam, limit: 20 }, signal }),
    initialPageParam: undefined as string | undefined,
    refetchOnMount: "always",
    placeholderData: keepPreviousData,   // переключение статуса не мигает скелетоном
    getNextPageParam: (last: Page<OrganizerEventListItem>) => last.next_cursor ?? undefined,
  }));
  const items = createMemo(() => q.data?.pages.flatMap((p) => p.items) ?? []);

  return (
    <div class="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5 md:py-8">
      <PageHeader title="Кабинет организатора" description="Создавайте старты, стройте маршруты, принимайте заявки и публикуйте протоколы."
        actions={<ButtonLink href="/organizer/events/new" variant="primary" icon="plus">Новое событие</ButtonLink>} />

      <div class="flex flex-wrap gap-2" role="group" aria-label="Фильтр по статусу">
        <For each={FILTERS}>{(f) => <Chip selected={status() === f.id} onToggle={() => setStatus(f.id)}>{f.label}</Chip>}</For>
      </div>

      <Show when={!q.isError} fallback={<ErrorState error={q.error} onRetry={() => void q.refetch()} />}>
        <Show when={!q.isPending} fallback={<Skeleton lines={5} />}>
          <Show when={items().length > 0} fallback={
            <EmptyState icon="flag" title="Событий пока нет" description="Создайте первый заезд — после проверки модератором он появится в календаре."
              action={<ButtonLink href="/organizer/events/new" variant="primary" icon="plus">Создать событие</ButtonLink>} />
          }>
            <ul class="flex flex-col gap-3">
              <For each={items()}>
                {(ev) => {
                  const st = () => STATUS_META[ev.status];
                  return (
                    <li>
                      <Card class="row-card flex flex-wrap items-center gap-4">
                        {(() => { const l = dateLeafParts(ev.start_at); return <DateLeaf day={l.day} month={l.month} weekday={l.weekday} muted={ev.status === "completed" || ev.status === "cancelled"} />; })()}
                        <div class="min-w-0 flex-1">
                          <div class="mb-1 flex flex-wrap items-center gap-1.5">
                            <DisciplineBadge code={ev.discipline.code} title={ev.discipline.title} />
                            <Badge tone={st().tone}>{st().label}</Badge>
                            <Show when={ev.my_role !== "owner"}><Badge>{ROLE_LABEL[ev.my_role] ?? ev.my_role}</Badge></Show>
                          </div>
                          <A href={`/organizer/events/${ev.id}`} class="row-link text-base font-bold text-fg no-underline hover:text-accent hover:no-underline">{ev.title}</A>
                          <p class="mt-0.5 text-sm text-muted">{NEXT_STEP[ev.status]}</p>
                        </div>
                        <div class="flex flex-wrap items-center gap-1.5 text-xs">
                          <Badge tone="success" icon="users">{ev.counters.confirmed} подтв.</Badge>
                          <Show when={ev.counters.pending > 0}><Badge tone="warning" icon="clock">{ev.counters.pending} ждут решения</Badge></Show>
                          <Show when={ev.counters.waitlist > 0}><Badge icon="list">{ev.counters.waitlist} в ожидании</Badge></Show>
                        </div>
                        <div class="flex w-full items-center gap-2 sm:w-auto">
                          <ButtonLink href={`/organizer/events/${ev.id}/route`} variant="secondary" size="sm" icon="map" class="flex-1 sm:flex-none">Маршрут</ButtonLink>
                          {/* Вся карточка ведёт в мастер события; «Управлять» дублирует это явно и остаётся кнопкой для клавиатуры */}
                          <ButtonLink href={`/organizer/events/${ev.id}`} variant="primary" size="sm" icon="edit" class="flex-1 sm:flex-none" aria-label={`Управлять: ${ev.title}`}>Управлять</ButtonLink>
                        </div>
                      </Card>
                    </li>
                  );
                }}
              </For>
            </ul>
            <LoadMore hasMore={!!q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} />
          </Show>
        </Show>
      </Show>
    </div>
  );
}
