import type { Component } from "solid-js";
import { For, Show } from "solid-js";
import { A, useLocation, useNavigate } from "@solidjs/router";
import type { EventCard, Phase, RegistrationStatus, WeatherBadge } from "../../shared/api/types";
import { isAuthed } from "../../shared/api/session";
import { countdown, dateLeafParts, formatKm, formatMeters, formatTemp, formatWind } from "../../shared/lib/format";
import { Badge, DisciplineBadge, type Tone } from "../../shared/ui/display";
import { DateLeaf } from "../../shared/ui/layout";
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
  <span class="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-0.5 text-xs font-medium text-fg" title={props.w.label ?? "Прогноз на время старта"}>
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
  compact?: boolean;
}

export const EventCardView: Component<EventCardViewProps> = (props) => {
  const e = () => props.event;
  const nav = useNavigate();
  const loc = useLocation();
  const fav = useToggleFavorite();
  const my = () => (e().my_registration_status ? MY_STATUS[e().my_registration_status!] : undefined);
  const slots = () => (e().phase === "registration_open" ? slotsSummary(e()) : null);
  const leaf = () => dateLeafParts(e().start_at, e().timezone);
  const past = () => e().phase === "finished" || e().phase === "cancelled";
  const place = () => [e().start_point_name, e().start_address].filter(Boolean).join(", ");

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
     * v2: дата — «листок календаря» слева (её ищут глазами первой), справа — компактная обложка.
     * Вся карточка кликабельна через растянутую ссылку заголовка (`.card-link::after`),
     * кнопка «избранное» поднята над наложением — независимые действия работают и мышью, и с клавиатуры.
     */
    <article id={`event-${e().id}`} data-event-id={e().id}
      class={cn("event-card group relative flex gap-3 rounded-2xl border bg-surface p-3 transition-[border-color,box-shadow] sm:gap-4 sm:p-4",
        props.highlighted ? "border-accent shadow-pop ring-2 ring-accent/30" : "border-border/70 hover:shadow-pop")}
      onMouseEnter={() => props.onHover?.(e().id)} onMouseLeave={() => props.onHover?.(null)} onFocusIn={() => props.onHover?.(e().id)} onFocusOut={() => props.onHover?.(null)}>
      <DateLeaf day={leaf().day} month={leaf().month} weekday={leaf().weekday} muted={past()} class="self-start"
        tone={cn(e().discipline.code === "road" && "bg-road/15 text-road", e().discipline.code === "mtb" && "bg-mtb/15 text-mtb", e().discipline.code === "gravel" && "bg-gravel/15 text-gravel")} />
      <div class="flex min-w-0 flex-1 flex-col gap-2">
        <div class="flex flex-wrap items-center gap-1.5 pr-10">
          <DisciplineBadge code={e().discipline.code} title={e().discipline.title} />
          <span class="text-xs font-medium text-muted">{e().format.title}</span>
          <Show when={my()} fallback={<Show when={e().phase !== "registration_open"}><PhaseBadge phase={e().phase} /></Show>}>
            {(m) => <Badge tone={m().tone} icon="check">{m().text}</Badge>}
          </Show>
        </div>
        <h3 class="text-[1.05rem] leading-snug sm:text-lg">
          <A href={`/events/${e().slug}`} class="card-link text-fg no-underline hover:no-underline group-hover:text-accent">{e().title}</A>
        </h3>
        <ul class="flex flex-col gap-1 text-sm text-muted">
          <li class="flex items-center gap-1.5">
            <Icon name="clock" size={15} class="shrink-0" />
            <span>{leaf().time}</span>
            <Show when={!past()}><span aria-hidden="true">·</span><span class="font-semibold text-accent">{countdown(e().start_at, e().end_at)}</span></Show>
          </li>
          <Show when={place()}><li class="flex min-w-0 items-center gap-1.5"><Icon name="map-pin" size={15} class="shrink-0" /><span class="truncate">{place()}</span></li></Show>
        </ul>
        <Show when={e().distances.length}>
          <ul class="flex flex-wrap gap-1.5" aria-label="Дистанции">
            <For each={e().distances.slice(0, 3)}>
              {(d) => (
                <li class="inline-flex items-center gap-1 rounded-lg border border-border/70 px-2 py-0.5 text-xs text-fg">
                  <span class="font-bold">{d.route_summary ? formatKm(d.route_summary.distance_km, 0) : d.title}</span>
                  <Show when={d.route_summary}><span class="text-muted">↑{formatMeters(d.route_summary!.ascent_m)}</span></Show>
                </li>
              )}
            </For>
            <Show when={e().distances.length > 3}><li class="px-1 py-0.5 text-xs text-muted">+{e().distances.length - 3}</li></Show>
          </ul>
        </Show>
        <div class="mt-auto flex flex-wrap items-center gap-1.5 pt-0.5">
          <Show when={slots()}>{(st) => <Badge tone={st().tone} icon="users">{st().text}</Badge>}</Show>
          <Show when={e().weather_badge}>{(w) => <WeatherChip w={w()} />}</Show>
          <Show when={e().protocol_status === "final" || e().protocol_status === "preliminary"}><Badge tone="accent" icon="trophy">{e().protocol_status === "final" ? "Протокол" : "Предварительные итоги"}</Badge></Show>
          <Show when={e().protocol_status === "pending"}><Badge icon="clock">Протокол ожидается</Badge></Show>
        </div>
      </div>
      <Show when={!props.compact && e().cover_url}>
        <div class="relative hidden w-32 shrink-0 overflow-hidden rounded-xl bg-surface-2 sm:block md:w-40">
          {/* Ниже первого экрана — lazy; fetchpriority не ставим: у обложек ленты нет LCP-приоритета */}
          <img src={e().cover_url!} alt="" loading="lazy" decoding="async" width="320" height="240" class="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        </div>
      </Show>
      <IconButton icon="heart" label={e().is_favorite ? "Убрать из избранного" : "Добавить в избранное"} pressed={e().is_favorite} onClick={toggleFav}
        class={cn("absolute right-2 top-2 z-10 h-10 w-10 min-h-0 min-w-0 bg-surface/80 backdrop-blur", e().cover_url && !props.compact && "sm:right-3 sm:top-3 sm:bg-bg/70", e().is_favorite ? "text-danger [&_svg]:fill-current" : "text-muted")} />
    </article>
  );
};

export const EventCardSkeleton: Component = () => (
  <div class="flex gap-4 rounded-2xl border border-border/70 bg-surface p-4" aria-hidden="true">
    <div class="skeleton h-[84px] w-14 rounded-xl" />
    <div class="flex flex-1 flex-col gap-2.5"><div class="skeleton h-4 w-1/3" /><div class="skeleton h-6 w-3/4" /><div class="skeleton h-4 w-1/2" /><div class="skeleton h-5 w-2/5" /></div>
  </div>
);
