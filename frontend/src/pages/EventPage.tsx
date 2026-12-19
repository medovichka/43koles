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
    <div class="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 border-t border-border pt-2.5">
      <dt class="text-[0.8125rem] text-muted">{props.label}</dt><dd class="text-sm font-medium">{props.children}</dd>
    </div>
  );
}

/** Плитка ключевого факта под героем страницы события */
function KeyFact(props: { icon: Parameters<typeof Icon>[0]["name"]; label: string; value: string; hint?: string }) {
  return (
    <div class="flex min-w-0 flex-col gap-1 border-t-2 border-fg pt-2">
      <dt class="text-[0.8125rem] text-muted">{props.label}</dt>
      <dd class="line-clamp-2 text-[0.9375rem] font-semibold leading-snug">{props.value}</dd>
      <Show when={props.hint}><dd class="truncate text-[0.8125rem] text-muted">{props.hint}</dd></Show>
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
          const rail = () => ({ road: "border-road", mtb: "border-mtb", gravel: "border-gravel" } as Record<string, string>)[e().discipline.code] ?? "border-fg";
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
              <a href={`/api/v1/events/${e().id}/calendar.ics`} download={`${e().slug}.ics`} class="inline-flex h-11 w-11 items-center justify-center rounded-md border border-border-strong/80 bg-bg text-fg hover:bg-surface-2" aria-label="Добавить в календарь (.ics)" title="Добавить в календарь (.ics)"><Icon name="calendar" size={20} /></a>
            </div>
          );
          const about = () => (
            <section class="flex flex-col gap-2" aria-labelledby="terms-h">
              <h2 id="terms-h" class="text-lg">Организатор и условия</h2>
              <dl class="flex flex-col gap-2.5">
                <Fact icon="user" label="Организатор">{e().organizer.name}<Show when={e().organizer.city}><span class="text-muted">, {e().organizer.city}</span></Show></Fact>
                <Fact icon="check-circle" label="Регистрация">{MODE_LABEL[e().registration_mode]}<Show when={e().registration_deadline}><span class="block text-xs font-normal text-muted">до {formatDateTime(e().registration_deadline!, e().timezone)}</span></Show></Fact>
                <Show when={e().fee_note}><Fact icon="info" label="Взнос">{e().fee_note}</Fact></Show>
              </dl>
            </section>
          );
          const weather = () => <Show when={e().start_point}><WeatherPanel eventId={e().id} timezone={e().timezone} /></Show>;
          return (
            <article class="mx-auto w-full max-w-6xl px-4 py-5 md:py-8">
              <Breadcrumbs class="mb-4 hidden sm:block" items={[e().phase === "finished" ? { href: "/archive", label: "Архив" } : { href: "/", label: "Календарь" }, { label: e().title }]} />
              {/* Шапка без «героя»: дисциплина и формат, крупный заголовок, кратко; обложка — отдельным кадром ниже */}
              <header class="flex flex-col gap-3">
                <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem]">
                  <DisciplineBadge code={e().discipline.code} title={e().discipline.title} />
                  <span class="text-muted">{e().format.title}</span>
                  <PhaseBadge phase={e().phase} />
                  <Show when={e().weather_badge}>{(w) => <WeatherChip w={w()} />}</Show>
                </p>
                <h1 class="max-w-4xl text-balance md:text-[3rem] md:leading-[1.02]">{e().title}</h1>
                <Show when={e().summary}><p class="max-w-3xl text-[1.0625rem] text-muted">{e().summary}</p></Show>
                <div class="mt-1">{actions()}</div>
              </header>
              <Show when={e().cover_url}>
                {/* Обложка — вероятный LCP при прямом переходе: высокий приоритет и без lazy-загрузки */}
                <img src={e().cover_url!} alt="" width="1600" height="686" fetchpriority="high" decoding="async" class="mt-5 aspect-[21/9] w-full rounded-md bg-surface-2 object-cover" />
              </Show>

              {/* Ключевые факты — то, ради чего открывают страницу: когда, где, сколько км, есть ли места */}
              <dl class="mt-6 grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-4 md:gap-x-6">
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
                            {/* Дистанции — строки с той же штриховой «осевой», что и лента календаря */}
                            <ul class="flex flex-col divide-y divide-border border-y border-border">
                              {e().distances.map((d) => (
                                <li class="flex gap-4 py-3">
                                  <div aria-hidden="true" class={cn("w-0 shrink-0 self-stretch border-l-2 border-dashed", rail())} />
                                  <div class="w-24 shrink-0">
                                    <Show when={d.route_summary} fallback={<span class="text-sm text-muted">км уточняются</span>}>
                                      <span class="font-display text-[1.75rem] font-semibold leading-none tabular-nums">{formatKm(d.route_summary!.distance_km, 0)}</span>
                                    </Show>
                                  </div>
                                  <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <b class="font-semibold">{d.title}</b>
                                    <span class="flex flex-wrap gap-x-3 text-[0.8125rem] tabular-nums text-muted">
                                      <Show when={d.route_summary}><span>набор {formatMeters(d.route_summary!.ascent_m)}</span></Show>
                                      <span>{d.capacity === null ? "без лимита мест" : `мест ${d.capacity}, свободно ${d.free_slots ?? 0}`}</span>
                                      <Show when={d.start_at}><span>старт {formatDateTime(d.start_at!, e().timezone)}</span></Show>
                                      <Show when={d.time_limit_minutes}><span>лимит {Math.round(d.time_limit_minutes! / 60)} ч</span></Show>
                                    </span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </section>
                          <section class="flex flex-col gap-3" aria-labelledby="desc-h">
                            <h2 id="desc-h" class="visually-hidden">Описание</h2>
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
