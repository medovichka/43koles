import type { Component } from "solid-js";
import { For, Show } from "solid-js";
import { A, useLocation, useNavigate } from "@solidjs/router";
import type { EventCard, Phase, RegistrationStatus, WeatherBadge } from "../../shared/api/types";
import { isAuthed } from "../../shared/api/session";
import { countdown, formatDateRange, formatKm, formatMeters, formatTemp, formatWind } from "../../shared/lib/format";
import { Badge, DisciplineBadge, disciplineIcon, disciplineText, type Tone } from "../../shared/ui/display";
import { IconButton } from "../../shared/ui/button";
import { Icon, WEATHER_ICON } from "../../shared/ui/icon";
import { cn } from "../../shared/ui/cn";
import { toast } from "../../shared/ui/toast";
import { useToggleFavorite } from "./api";
import { PHASE_LABEL } from "./filters";

const PHASE_TONE: Record<Phase, Tone> = {
  registration_open: "success", registration_soon: "accent", registration_closed: "warning", in_progress: "accent", finished: "neutral", cancelled: "danger",
};
const MY_STATUS: Partial<Record<RegistrationStatus, { text: string; tone: Tone }>> = {
  confirmed: { text: "Вы участвуете", tone: "success" }, pending: { text: "Заявка на рассмотрении", tone: "warning" }, waitlist: { text: "Вы в листе ожидания", tone: "warning" },
};

export const PhaseBadge: Component<{ phase: Phase }> = (props) => (
  <Badge tone={PHASE_TONE[props.phase]} icon={props.phase === "cancelled" ? "x-circle" : props.phase === "registration_open" ? "check-circle" : props.phase === "in_progress" ? "flag" : "clock"}>
    {PHASE_LABEL[props.phase]}
  </Badge>
);

export const WeatherChip: Component<{ w: WeatherBadge }> = (props) => (
  <span class="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-xs text-fg" title={props.w.label ?? "Прогноз на время старта"}>
    <Icon name={WEATHER_ICON[props.w.icon ?? ""] ?? "cloud"} size={14} />
    <span>{formatTemp(props.w.temperature_c)}</span>
    <Show when={props.w.precipitation_prob != null && props.w.precipitation_prob > 0}><span class="text-muted">· {props.w.precipitation_prob}%</span></Show>
    <span class="hidden text-muted sm:inline">· {formatWind(props.w.wind_speed_ms)}</span>
  </span>
);

/** Сводка по слотам: «свободно 12» / «мест нет» / «без лимита» (по всем дистанциям с лимитом). */
export function slotsSummary(e: Pick<EventCard, "distances" | "waitlist_enabled">): { text: string; tone: Tone } | null {
  if (!e.distances.length) return null;
  if (e.distances.some((d) => d.capacity === null)) return { text: "Без лимита мест", tone: "neutral" };
  const free = e.distances.reduce((s, d) => s + (d.free_slots ?? 0), 0);
  if (free > 0) return { text: `Свободно мест: ${free}`, tone: free <= 5 ? "warning" : "success" };
  return { text: e.waitlist_enabled ? "Мест нет · лист ожидания" : "Мест нет", tone: "danger" };
}

export interface EventCardViewProps {
  event: EventCard;
  highlighted?: boolean;
  onHover?: (id: string | null) => void;
  /** Кнопка на миниатюре карты: показать точку старта на большой карте, не уходя со страницы */
  onShowOnMap?: () => void;
  compact?: boolean;
}

export const EventCardView: Component<EventCardViewProps> = (props) => {
  const e = () => props.event;
  const nav = useNavigate();
  const loc = useLocation();
  const fav = useToggleFavorite();
  const my = () => (e().my_registration_status ? MY_STATUS[e().my_registration_status!] : undefined);
  const slots = () => (e().phase === "registration_open" ? slotsSummary(e()) : null);

  const toggleFav = () => {
    if (!isAuthed()) {
      toast.info("Войдите, чтобы добавлять события в избранное");
      nav(`/auth/login?next=${encodeURIComponent(loc.pathname + loc.search)}`);
      return;
    }
    fav.mutate({ id: e().id, on: !e().is_favorite });
  };

  return (
    /*
     * Вся карточка кликабельна через растянутую ссылку заголовка (`.card-link::after`), а кнопки
     * «избранное» и «на карте» подняты над наложением — так независимые действия остаются рабочими
     * и для мыши, и с клавиатуры. Сам `article` — не ссылка: доступное имя ссылки — только заголовок.
     */
    <article id={`event-${e().id}`} data-event-id={e().id}
      class={cn("event-card group relative flex flex-col overflow-hidden rounded-xl border bg-surface shadow-card transition-colors sm:flex-row",
        props.highlighted ? "border-accent ring-2 ring-accent/40" : "border-border hover:border-border-strong")}
      onMouseEnter={() => props.onHover?.(e().id)} onMouseLeave={() => props.onHover?.(null)} onFocusIn={() => props.onHover?.(e().id)} onFocusOut={() => props.onHover?.(null)}>
      <Show when={!props.compact}>
        {/* sm:self-stretch — обложка тянется по высоте карточки, а не задаёт её (иначе кнопка «На карте» вылезала за карточку) */}
        <div class="relative aspect-video w-full shrink-0 overflow-hidden bg-surface-2 sm:aspect-auto sm:min-h-[168px] sm:w-48 sm:self-stretch md:w-56">
          <Show when={e().cover_url} fallback={<div class={cn("flex h-full min-h-[140px] w-full items-center justify-center sm:absolute sm:inset-0", disciplineText(e().discipline.code))}><Icon name={disciplineIcon(e().discipline.code)} size={44} class="opacity-60" /></div>}>
            {/* Ниже первого экрана — lazy; fetchpriority не ставим: у обложек ленты нет LCP-приоритета */}
            <img src={e().cover_url!} alt="" loading="lazy" decoding="async" width="448" height="252" class="block h-full w-full object-cover sm:absolute sm:inset-0" />
          </Show>
          <Show when={props.onShowOnMap}>
            <button type="button" onClick={() => props.onShowOnMap?.()} aria-label={`Показать старт «${e().title}» на карте`}
              class="absolute bottom-2 left-2 z-10 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border-strong bg-bg/85 px-3 text-xs font-medium text-fg backdrop-blur hover:bg-surface-2">
              <Icon name="map-pin" size={14} />На карте
            </button>
          </Show>
        </div>
      </Show>
      <div class="flex min-w-0 flex-1 flex-col gap-2 p-4">
        <div class="flex flex-wrap items-center gap-2">
          <DisciplineBadge code={e().discipline.code} title={e().discipline.title} />
          <Badge icon="flag">{e().format.title}</Badge>
          <PhaseBadge phase={e().phase} />
          <Show when={my()}>{(m) => <Badge tone={m().tone} icon="check">{m().text}</Badge>}</Show>
        </div>
        <h3 class="text-lg leading-snug">
          <A href={`/events/${e().slug}`} class="card-link text-fg no-underline after:absolute after:inset-0 after:rounded-xl hover:text-accent hover:no-underline">{e().title}</A>
        </h3>
        <ul class="flex flex-col gap-1 text-sm text-muted">
          <li class="flex items-start gap-2"><Icon name="calendar" size={16} class="mt-0.5" /><span>{formatDateRange(e().start_at, e().end_at, e().timezone)}<Show when={e().phase !== "finished" && e().phase !== "cancelled"}><span class="ml-2 text-accent">{countdown(e().start_at, e().end_at)}</span></Show></span></li>
          <Show when={e().start_point_name || e().start_address}><li class="flex items-start gap-2"><Icon name="map-pin" size={16} class="mt-0.5" /><span>{[e().start_point_name, e().start_address].filter(Boolean).join(", ")}</span></li></Show>
        </ul>
        <Show when={e().distances.length}>
          <ul class="flex flex-wrap gap-1.5" aria-label="Дистанции">
            <For each={e().distances.slice(0, 4)}>
              {(d) => (
                <li class="inline-flex items-center gap-1 rounded-lg bg-surface-2 px-2 py-1 text-xs text-fg">
                  <span class="font-semibold">{d.route_summary ? formatKm(d.route_summary.distance_km, 0) : d.title}</span>
                  <Show when={d.route_summary}><span class="text-muted">· ↑{formatMeters(d.route_summary!.ascent_m)}</span></Show>
                </li>
              )}
            </For>
            <Show when={e().distances.length > 4}><li class="px-1 py-1 text-xs text-muted">+{e().distances.length - 4}</li></Show>
          </ul>
        </Show>
        <div class="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <Show when={slots()}>{(s) => <Badge tone={s().tone} icon="users">{s().text}</Badge>}</Show>
          <Show when={e().weather_badge}>{(w) => <WeatherChip w={w()} />}</Show>
          <Show when={e().protocol_status === "final" || e().protocol_status === "preliminary"}><Badge tone="accent" icon="trophy">{e().protocol_status === "final" ? "Протокол опубликован" : "Предварительные результаты"}</Badge></Show>
          <Show when={e().protocol_status === "pending"}><Badge icon="clock">Протокол ожидается</Badge></Show>
        </div>
      </div>
      {/* z-index — только на самой кнопке (контейнер статичен: absolute-кнопка позиционируется от карточки) */}
      <div class="static sm:p-2">
        <IconButton icon="heart" label={e().is_favorite ? "Убрать из избранного" : "Добавить в избранное"} pressed={e().is_favorite} onClick={toggleFav}
          class={cn("absolute right-2 top-2 z-10 bg-bg/70 backdrop-blur sm:relative sm:right-auto sm:top-auto sm:bg-transparent", e().is_favorite && "text-danger [&_svg]:fill-current")} />
      </div>
    </article>
  );
};

export const EventCardSkeleton: Component = () => (
  <div class="flex flex-col overflow-hidden rounded-xl border border-border bg-surface sm:flex-row" aria-hidden="true">
    <div class="skeleton aspect-video w-full rounded-none sm:aspect-auto sm:h-40 sm:w-56" />
    <div class="flex flex-1 flex-col gap-3 p-4"><div class="skeleton h-5 w-1/3" /><div class="skeleton h-6 w-3/4" /><div class="skeleton h-4 w-1/2" /><div class="skeleton h-4 w-2/3" /></div>
  </div>
);
