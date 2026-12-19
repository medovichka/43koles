import { A, useLocation, useNavigate, useParams, useSearchParams } from "@solidjs/router";
import { Match, Show, Switch, createMemo } from "solid-js";
import { usePageTitle } from "../app/title";
import { ApiError } from "../shared/api/client";
import { isAuthed } from "../shared/api/session";
import type { EventDetail } from "../shared/api/types";
import { countdown, formatDateRange, formatDateTime, formatKm, formatMeters, pluralRu } from "../shared/lib/format";
import { useMediaQuery } from "../shared/lib/media";
import { cn } from "../shared/ui/cn";
import { Breadcrumbs } from "../shared/ui/layout";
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
    <div class="flex items-start gap-3">
      <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-muted"><Icon name={props.icon} size={18} /></span>
      <div class="min-w-0"><dt class="text-xs text-muted">{props.label}</dt><dd class="text-sm font-semibold">{props.children}</dd></div>
    </div>
  );
}

/** Плитка ключевого факта под героем страницы события */
function KeyFact(props: { icon: Parameters<typeof Icon>[0]["name"]; label: string; value: string; hint?: string }) {
  return (
    <div class="flex min-w-0 flex-col gap-1 rounded-2xl border border-border/70 bg-surface p-3.5 md:p-4">
      <dt class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted"><Icon name={props.icon} size={14} />{props.label}</dt>
      <dd class="line-clamp-2 text-sm font-bold leading-snug md:text-base">{props.value}</dd>
      <Show when={props.hint}><dd class="truncate text-xs font-semibold text-accent">{props.hint}</dd></Show>
    </div>
  );
}

export default function EventPage() {
  const params = useParams<{ slug: string }>();
  const nav = useNavigate();
  const loc = useLocation();
  const [sp, setSp] = useSearchParams();
  const q = useEventQuery(() => params.slug);
  const fav = useToggleFavorite();
  const desktop = useMediaQuery("(min-width: 1024px)");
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
          const tint = () => ({ road: "from-road/25", mtb: "from-mtb/25", gravel: "from-gravel/25" } as Record<string, string>)[e().discipline.code] ?? "from-accent/25";
          const kms = () => e().distances.map((d) => d.route_summary?.distance_km).filter((x): x is number => x != null);
          const kmText = () => {
            const k = kms();
            if (!k.length) return e().distances.length ? `${e().distances.length} ${pluralRu(e().distances.length, ["дистанция", "дистанции", "дистанций"])}` : "уточняется";
            const lo = Math.min(...k), hi = Math.max(...k);
            return lo === hi ? formatKm(lo, 0) : `${formatKm(lo, 0).replace(" км", "")}–${formatKm(hi, 0)}`;
          };
          const seats = () => {
            if (!e().distances.length) return "—";
            if (e().distances.some((d) => d.capacity === null)) return "без лимита";
            const free = e().distances.reduce((a, d) => a + (d.free_slots ?? 0), 0);
            return free > 0 ? `свободно ${free}` : "мест нет";
          };
          const actions = () => (
            <div class="flex items-center gap-1.5">
              <IconButton icon="heart" label={e().is_favorite ? "Убрать из избранного" : "Добавить в избранное"} pressed={e().is_favorite} onClick={toggleFav} variant="secondary" class={e().is_favorite ? "text-danger [&_svg]:fill-current" : ""} />
              <IconButton icon="share" label="Поделиться" variant="secondary" onClick={share} />
              <a href={`/api/v1/events/${e().id}/calendar.ics`} download={`${e().slug}.ics`} class="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border-strong/70 bg-surface text-fg hover:bg-surface-2" aria-label="Добавить в календарь (.ics)" title="Добавить в календарь (.ics)"><Icon name="calendar" size={20} /></a>
            </div>
          );
          const about = () => (
            <Card class="flex flex-col gap-3">
              <h2 class="text-lg">Организатор и условия</h2>
              <dl class="flex flex-col gap-3">
                <Fact icon="user" label="Организатор">{e().organizer.name}<Show when={e().organizer.city}><span class="text-muted">, {e().organizer.city}</span></Show></Fact>
                <Fact icon="check-circle" label="Регистрация">{MODE_LABEL[e().registration_mode]}<Show when={e().registration_deadline}><span class="block text-xs font-normal text-muted">до {formatDateTime(e().registration_deadline!, e().timezone)}</span></Show></Fact>
                <Show when={e().fee_note}><Fact icon="info" label="Взнос">{e().fee_note}</Fact></Show>
              </dl>
            </Card>
          );
          const weather = () => <Show when={e().start_point}><WeatherPanel eventId={e().id} timezone={e().timezone} /></Show>;
          return (
            <article class="mx-auto w-full max-w-6xl px-4 py-5 md:py-8">
              <Breadcrumbs class="mb-4" items={[e().phase === "finished" ? { href: "/archive", label: "Архив" } : { href: "/", label: "Календарь" }, { label: e().title }]} />
              {/* Герой: с обложкой — заголовок поверх затемнённой картинки; без неё — панель в цвете дисциплины */}
              <header class={cn("relative overflow-hidden rounded-3xl border border-border/70", e().cover_url ? "bg-black text-white" : cn("bg-gradient-to-br to-transparent bg-surface", tint()))}>
                <Show when={e().cover_url}>
                  {/* Обложка — вероятный LCP при прямом переходе: высокий приоритет и без lazy-загрузки */}
                  <img src={e().cover_url!} alt="" width="1600" height="900" fetchpriority="high" decoding="async" class="absolute inset-0 h-full w-full object-cover opacity-80" />
                  <div aria-hidden="true" class="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/10" />
                </Show>
                <div class={cn("relative flex flex-col gap-3 p-5 md:p-8", e().cover_url && "min-h-[280px] justify-end md:min-h-[380px]")}>
                  <div class="flex flex-wrap items-center gap-2">
                    <DisciplineBadge code={e().discipline.code} title={e().discipline.title} class={e().cover_url ? "bg-white/90" : ""} />
                    <Badge class={e().cover_url ? "bg-white/15 text-white backdrop-blur" : ""}>{e().format.title}</Badge>
                    <PhaseBadge phase={e().phase} />
                    <Show when={e().weather_badge}>{(w) => <WeatherChip w={w()} />}</Show>
                  </div>
                  <h1 class="max-w-4xl text-balance md:text-[2.75rem] md:leading-[1.1]">{e().title}</h1>
                  <Show when={e().summary}><p class={cn("max-w-3xl md:text-lg", e().cover_url ? "text-white/85" : "text-muted")}>{e().summary}</p></Show>
                  <div class="mt-1">{actions()}</div>
                </div>
              </header>

              {/* Ключевые факты — то, ради чего открывают страницу: когда, где, сколько км, есть ли места */}
              <dl class="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
                <KeyFact icon="calendar" label="Когда" value={formatDateRange(e().start_at, e().end_at, e().timezone)}
                  hint={e().phase !== "finished" && e().phase !== "cancelled" ? countdown(e().start_at, e().end_at) : undefined} />
                <KeyFact icon="map-pin" label="Старт" value={e().start_point_name || e().start_address || "уточняется"} hint={e().start_point_name ? e().start_address ?? undefined : undefined} />
                <KeyFact icon="map" label="Дистанции" value={kmText()} hint={kms().length ? `${e().distances.length} ${pluralRu(e().distances.length, ["вариант", "варианта", "вариантов"])}` : undefined} />
                <KeyFact icon="users" label="Места" value={seats()} hint={e().waitlist_enabled ? "есть лист ожидания" : undefined} />
              </dl>

              <div class="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8">
                <div class="flex min-w-0 flex-col gap-6">
                  {/* На телефоне запись — сразу под фактами, а не в самом низу после описания */}
                  <Show when={!desktop()}><div id="registration"><RegistrationCard event={e()} /></div></Show>
                  <Tabs label="Разделы события" value={tab()} onChange={(v) => setSp({ tab: v === "overview" ? undefined : v }, { replace: true })} items={items()}
                    panels={{
                      overview: () => (
                        <div class="flex flex-col gap-8">
                          <AnnouncementsList eventId={e().id} count={e().announcements_count} timezone={e().timezone} />
                          <section class="flex flex-col gap-3" aria-labelledby="dist-h">
                            <div class="flex flex-wrap items-end justify-between gap-2">
                              <h2 id="dist-h" class="text-lg">Дистанции</h2>
                              <Show when={hasRoute()}><Button variant="ghost" size="sm" icon="map" onClick={() => setSp({ tab: "route" })}>Маршрут на карте</Button></Show>
                            </div>
                            <ul class="grid gap-3 sm:grid-cols-2">
                              {e().distances.map((d) => (
                                <li class="flex flex-col gap-2 rounded-2xl border border-border/70 bg-surface p-4">
                                  <b class="text-base">{d.title}</b>
                                  <Show when={d.route_summary} fallback={<span class="text-sm text-muted">Маршрут уточняется</span>}>
                                    <div class="flex items-baseline gap-4">
                                      <span class="text-2xl font-extrabold tabular-nums">{formatKm(d.route_summary!.distance_km, 1)}</span>
                                      <span class="text-sm text-muted">набор {formatMeters(d.route_summary!.ascent_m)}</span>
                                    </div>
                                  </Show>
                                  <span class="text-xs text-muted">{d.capacity === null ? "Без лимита мест" : `Мест ${d.capacity}, свободно ${d.free_slots ?? 0}`}{d.start_at ? ` · старт ${formatDateTime(d.start_at, e().timezone)}` : ""}{d.time_limit_minutes ? ` · лимит ${Math.round(d.time_limit_minutes / 60)} ч` : ""}</span>
                                </li>
                              ))}
                            </ul>
                          </section>
                          <section class="flex flex-col gap-3" aria-labelledby="desc-h">
                            <h2 id="desc-h" class="text-lg">О старте</h2>
                            <Show when={e().description_html} fallback={<p class="text-muted">Организатор пока не добавил описание.</p>}>
                              <div class="rich-text max-w-[70ch]" innerHTML={e().description_html} />
                            </Show>
                          </section>
                        </div>
                      ),
                      route: () => <RouteTab event={e()} />,
                      participants: () => <ParticipantsTab event={e()} />,
                      results: () => <ResultsTab event={e()} />,
                    }}
                    fallback={() => <div class="flex flex-col gap-3" aria-hidden="true"><Skeleton class="h-10 w-full" /><Skeleton lines={6} /></div>} />
                  <Show when={!desktop()}>{about()}{weather()}</Show>
                </div>
                <Show when={desktop()}>
                  <aside class="flex min-w-0 flex-col gap-4 lg:sticky lg:top-[calc(var(--header-h)+1rem)] lg:self-start" aria-label="Регистрация и условия">
                    <div id="registration"><RegistrationCard event={e()} /></div>
                    {weather()}
                    {about()}
                  </aside>
                </Show>
              </div>
            </article>
          );
        }}
      </Match>
    </Switch>
  );
}
