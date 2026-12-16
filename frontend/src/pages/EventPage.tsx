import { A, useLocation, useNavigate, useParams, useSearchParams } from "@solidjs/router";
import { Match, Show, Switch, createMemo } from "solid-js";
import { usePageTitle } from "../app/title";
import { ApiError } from "../shared/api/client";
import { isAuthed } from "../shared/api/session";
import type { EventDetail } from "../shared/api/types";
import { countdown, formatDateRange, formatDateTime } from "../shared/lib/format";
import { Button, ButtonLink, IconButton } from "../shared/ui/button";
import { Badge, DisciplineBadge, EmptyState, ErrorState, Skeleton } from "../shared/ui/display";
import { Icon } from "../shared/ui/icon";
import { Tabs } from "../shared/ui/overlays";
import { toast } from "../shared/ui/toast";
import { Card } from "../shared/ui/display";
import { useToggleFavorite } from "../features/events-board/api";
import { PhaseBadge, WeatherChip } from "../features/events-board/EventCardView";
import { AnnouncementsList } from "../features/event-page/AnnouncementsList";
import { ParticipantsTab } from "../features/event-page/ParticipantsTab";
import { RouteTab } from "../features/event-page/RouteTab";
import { WeatherPanel } from "../features/event-page/WeatherPanel";
import { useEventQuery } from "../features/event-page/api";
import { RegistrationCard } from "../features/registration/RegistrationCard";
import { ResultsTab } from "../features/results/ResultsTab";

const MODE_LABEL: Record<EventDetail["registration_mode"], string> = {
  auto: "Мгновенное подтверждение", manual: "Подтверждение организатором", external: "Регистрация на внешней площадке", open: "Свободный сбор, без регистрации",
};

function Fact(props: { icon: Parameters<typeof Icon>[0]["name"]; label: string; children: import("solid-js").JSX.Element }) {
  return (
    <div class="flex items-start gap-3"><Icon name={props.icon} size={18} class="mt-0.5 text-muted" /><div><dt class="text-xs text-muted">{props.label}</dt><dd class="text-sm font-medium">{props.children}</dd></div></div>
  );
}

export default function EventPage() {
  const params = useParams<{ slug: string }>();
  const nav = useNavigate();
  const loc = useLocation();
  const [sp, setSp] = useSearchParams();
  const q = useEventQuery(() => params.slug);
  const fav = useToggleFavorite();
  usePageTitle(() => q.data?.title);

  const tab = () => { const t = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab; return t ?? "overview"; };
  const hasRoute = () => !!q.data?.distances.some((d) => d.route_id);
  const showResults = () => !!q.data && (q.data.has_results || q.data.protocol_pending);

  const toggleFav = () => {
    const e = q.data!;
    if (!isAuthed()) { toast.info("Войдите, чтобы добавлять события в избранное"); nav(`/auth/login?next=${encodeURIComponent(loc.pathname + loc.search)}`); return; }
    fav.mutate({ id: e.id, on: !e.is_favorite });
  };
  /**
   * В мессенджеры отдаём /share/… — там сервер отдаёт OG-разметку для превью; в буфер обмена — канонический
   * адрес события, чтобы получатель не попадал на промежуточный редирект с meta refresh.
   */
  const share = async () => {
    const e = q.data!;
    const canonical = `${location.origin}/events/${encodeURIComponent(e.slug)}`;
    const ogUrl = `${location.origin}/share/events/${encodeURIComponent(e.slug)}`;
    try {
      if (navigator.share) await navigator.share({ title: e.title, url: ogUrl });
      else { await navigator.clipboard.writeText(canonical); toast.success("Ссылка на событие скопирована"); }
    } catch (err) {
      // AbortError — пользователь сам закрыл диалог «Поделиться», молчим;
      // остальное (буфер обмена запрещён, нет разрешения) — говорим, что ссылку не скопировали
      if (!(err instanceof Error && err.name === "AbortError")) toast.error("Не удалось скопировать ссылку");
    }
  };

  return (
    <Switch>
      <Match when={q.isError && q.error instanceof ApiError && q.error.status === 404}>
        <div class="mx-auto max-w-xl px-4 py-16"><EmptyState icon="search" title="Событие не найдено" description="Возможно, оно ещё не опубликовано, было удалено или адрес изменился." action={<ButtonLink href="/" variant="primary">К календарю</ButtonLink>} /></div>
      </Match>
      <Match when={q.isError}><div class="mx-auto max-w-xl px-4 py-16"><ErrorState error={q.error} onRetry={() => void q.refetch()} /></div></Match>
      <Match when={q.isPending}>
        <div class="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8"><Skeleton class="h-56 w-full" /><Skeleton class="h-9 w-2/3" /><Skeleton lines={4} /></div>
      </Match>
      <Match when={q.data}>
        {(data) => {
          const e = () => data();
          const items = createMemo(() => [
            { value: "overview", label: "Описание", icon: "file-text" as const },
            { value: "route", label: "Маршрут", icon: "map" as const, hidden: !hasRoute() },
            { value: "participants", label: "Участники", icon: "users" as const },
            { value: "results", label: "Результаты", icon: "trophy" as const, hidden: !showResults() },
          ]);
          return (
            <article class="mx-auto w-full max-w-6xl px-4 py-5">
              {/* Обложка — вероятный LCP при прямом переходе: высокий приоритет и без lazy-загрузки */}
              <Show when={e().cover_url}>
                {/* Обложки загружаются 1600×900 (16:9): aspect-video не обрезает картинку */}
                <div class="mb-5 aspect-video w-full overflow-hidden rounded-2xl border border-border bg-surface-2">
                  <img src={e().cover_url!} alt="" width="1600" height="900" fetchpriority="high" decoding="async" class="block h-full w-full object-cover" />
                </div>
              </Show>
              <nav aria-label="Хлебные крошки" class="mb-3 text-sm text-muted"><A href="/">Календарь</A> <span aria-hidden="true">/</span> <span>{e().title}</span></nav>
              <header class="flex flex-col gap-3">
                <div class="flex flex-wrap items-center gap-2">
                  <DisciplineBadge code={e().discipline.code} title={e().discipline.title} /><Badge icon="flag">{e().format.title}</Badge><PhaseBadge phase={e().phase} />
                  <Show when={e().weather_badge}>{(w) => <WeatherChip w={w()} />}</Show>
                </div>
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <h1 class="min-w-0 flex-1">{e().title}</h1>
                  <div class="flex items-center gap-1">
                    <IconButton icon="heart" label={e().is_favorite ? "Убрать из избранного" : "Добавить в избранное"} pressed={e().is_favorite} onClick={toggleFav} variant="secondary" class={e().is_favorite ? "text-danger [&_svg]:fill-current" : ""} />
                    <IconButton icon="share" label="Поделиться" variant="secondary" onClick={share} />
                    <a href={`/api/v1/events/${e().id}/calendar.ics`} download={`${e().slug}.ics`} class="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border-strong text-fg hover:bg-surface-2" aria-label="Добавить в календарь (.ics)" title="Добавить в календарь (.ics)"><Icon name="calendar" size={20} /></a>
                  </div>
                </div>
                <Show when={e().summary}><p class="max-w-3xl text-lg text-muted">{e().summary}</p></Show>
              </header>

              <div class="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
                <div class="min-w-0">
                  <Tabs label="Разделы события" value={tab()} onChange={(v) => setSp({ tab: v === "overview" ? undefined : v }, { replace: true })} items={items()}
                    panels={{
                      overview: () => (
                        <div class="flex flex-col gap-6">
                          <AnnouncementsList eventId={e().id} count={e().announcements_count} timezone={e().timezone} />
                          <Show when={e().description_html} fallback={<p class="text-muted">Организатор пока не добавил описание.</p>}>
                            <div class="rich-text" innerHTML={e().description_html} />
                          </Show>
                          <section class="flex flex-col gap-2" aria-labelledby="dist-h">
                            <h2 id="dist-h" class="text-lg">Дистанции</h2>
                            <ul class="grid gap-2 sm:grid-cols-2">
                              {e().distances.map((d) => (
                                <li><Card class="flex flex-col gap-1"><b>{d.title}</b>
                                  <span class="text-sm text-muted">{d.route_summary ? `${d.route_summary.distance_km.toFixed(1).replace(".", ",")} км · набор ${d.route_summary.ascent_m} м` : "Маршрут уточняется"}</span>
                                  <span class="text-xs text-muted">{d.capacity === null ? "Без лимита мест" : `Мест: ${d.capacity}, свободно: ${d.free_slots ?? 0}`}{d.start_at ? ` · старт ${formatDateTime(d.start_at, e().timezone)}` : ""}</span>
                                </Card></li>
                              ))}
                            </ul>
                          </section>
                          <Show when={e().start_point}><Button variant="secondary" icon="map" onClick={() => setSp({ tab: hasRoute() ? "route" : undefined })} class="self-start" disabled={!hasRoute()}>Показать маршрут на карте</Button></Show>
                        </div>
                      ),
                      route: () => <RouteTab event={e()} />,
                      participants: () => <ParticipantsTab event={e()} />,
                      results: () => <ResultsTab event={e()} />,
                    }}
                    fallback={() => <div class="flex flex-col gap-3" aria-hidden="true"><Skeleton class="h-10 w-full" /><Skeleton lines={6} /></div>} />
                </div>
                <aside class="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20 lg:self-start" aria-label="Информация и регистрация">
                  <RegistrationCard event={e()} />
                  <Card class="flex flex-col gap-3">
                    <h2 class="text-lg">О событии</h2>
                    <dl class="flex flex-col gap-3">
                      <Fact icon="calendar" label="Когда">{formatDateRange(e().start_at, e().end_at, e().timezone)}<Show when={e().phase !== "finished" && e().phase !== "cancelled"}><span class="ml-2 text-accent">{countdown(e().start_at, e().end_at)}</span></Show></Fact>
                      <Show when={e().start_point_name || e().start_address}><Fact icon="map-pin" label="Старт">{[e().start_point_name, e().start_address].filter(Boolean).join(", ")}</Fact></Show>
                      <Fact icon="check-circle" label="Регистрация">{MODE_LABEL[e().registration_mode]}<Show when={e().registration_deadline}><span class="block text-xs font-normal text-muted">до {formatDateTime(e().registration_deadline!, e().timezone)}</span></Show></Fact>
                      <Fact icon="user" label="Организатор">{e().organizer.name}<Show when={e().organizer.city}><span class="text-muted">, {e().organizer.city}</span></Show></Fact>
                    </dl>
                  </Card>
                  <Show when={e().start_point}><WeatherPanel eventId={e().id} timezone={e().timezone} /></Show>
                </aside>
              </div>
            </article>
          );
        }}
      </Match>
    </Switch>
  );
}
