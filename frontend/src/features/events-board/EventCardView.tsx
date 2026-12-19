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
  <span class="inline-flex items-center gap-1 text-[0.8125rem] text-fg" title={props.w.label ?? "Прогноз на время старта"}>
    <Icon name={WEATHER_ICON[props.w.icon ?? ""] ?? "cloud"} size={15} class="text-muted" />
    <span class="tabular-nums">{formatTemp(props.w.temperature_c)}</span>
    <Show when={props.w.precipitation_prob != null && props.w.precipitation_prob > 0}><span class="tabular-nums text-muted">осадки {props.w.precipitation_prob}%</span></Show>
    <span class="hidden tabular-nums text-muted sm:inline">ветер {formatWind(props.w.wind_speed_ms)}</span>
  </span>
);

/** Сводка по слотам: «свободно 12» / «мест нет» / «без лимита» (по всем дистанциям с лимитом). */
export function slotsSummary(e: Pick<EventCard, "distances" | "waitlist_enabled">): { text: string; tone: Tone } | null {
  if (!e.distances.length) return null;
  if (e.distances.some((d) => d.capacity === null)) return { text: "Без лимита мест", tone: "neutral" };
  const free = e.distances.reduce((s, d) => s + (d.free_slots ?? 0), 0);
  if (free > 0) return { text: `Свободно мест: ${free}`, tone: free <= 5 ? "warning" : "success" };
  return { text: e.waitlist_enabled ? "Мест нет, есть лист ожидания" : "Мест нет", tone: "danger" };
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

  const rail = () => ({ road: "border-road", mtb: "border-mtb", gravel: "border-gravel" } as Record<string, string>)[e().discipline.code] ?? "border-fg";
  const dayTone = () => ({ road: "text-road", mtb: "text-mtb", gravel: "text-gravel" } as Record<string, string>)[e().discipline.code] ?? "text-fg";

  return (
    /*
     * v3: строка «стартового протокола», а не карточка. Слева — дата крупно в цвете дисциплины,
     * за ней штриховая «осевая линия» того же цвета (фирменная деталь ленты), справа — факты старта.
     * Вся строка кликабельна через растянутую ссылку заголовка (`.card-link::after`);
     * «избранное» поднято над наложением — работает и мышью, и с клавиатуры.
     */
    <article id={`event-${e().id}`} data-event-id={e().id}
      class={cn("event-card group relative flex gap-3 py-4 pr-1 transition-colors sm:gap-4", props.highlighted ? "bg-surface" : "hover:bg-surface/60")}
      onMouseEnter={() => props.onHover?.(e().id)} onMouseLeave={() => props.onHover?.(null)} onFocusIn={() => props.onHover?.(e().id)} onFocusOut={() => props.onHover?.(null)}>
      <DateLeaf day={leaf().day} month={leaf().month} weekday={leaf().weekday} muted={past()} tone={dayTone()} class="pl-1" />
      <div aria-hidden="true" class={cn("w-0 shrink-0 self-stretch border-l-2 border-dashed", rail(), past() && "opacity-40")} />
      <div class="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3 class="pr-11 text-[1.0625rem] font-semibold leading-snug">
          <A href={`/events/${e().slug}`} class="card-link text-fg group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-[3px]">{e().title}</A>
        </h3>
        <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem]">
          <DisciplineBadge code={e().discipline.code} title={e().discipline.title} />
          <span class="text-muted">{e().format.title}</span>
          <Show when={my()} fallback={<Show when={e().phase !== "registration_open"}><PhaseBadge phase={e().phase} /></Show>}>
            {(m) => <Badge tone={m().tone} icon="check">{m().text}</Badge>}
          </Show>
        </p>
        <p class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted">
          <span class="tabular-nums text-fg">{leaf().time}</span>
          <Show when={!past()}><span class="text-fg">{countdown(e().start_at, e().end_at)}</span></Show>
          <Show when={place()}><span class="min-w-0 truncate">{place()}</span></Show>
        </p>
        <Show when={e().distances.length}>
          <ul class="flex flex-wrap gap-x-4 gap-y-0.5 text-sm" aria-label="Дистанции">
            <For each={e().distances.slice(0, 4)}>
              {(d) => (
                <li class="tabular-nums">
                  <span class="font-semibold text-fg">{d.route_summary ? formatKm(d.route_summary.distance_km, 0) : d.title}</span>
                  <Show when={d.route_summary}><span class="ml-1 text-muted">набор {formatMeters(d.route_summary!.ascent_m)}</span></Show>
                </li>
              )}
            </For>
            <Show when={e().distances.length > 4}><li class="text-muted">ещё {e().distances.length - 4}</li></Show>
          </ul>
        </Show>
        <Show when={slots() || e().weather_badge || e().protocol_status}>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
            <Show when={slots()}>{(st) => <Badge tone={st().tone} icon="users">{st().text}</Badge>}</Show>
            <Show when={e().weather_badge}>{(w) => <WeatherChip w={w()} />}</Show>
            <Show when={e().protocol_status === "final" || e().protocol_status === "preliminary"}><Badge tone="accent" icon="trophy">{e().protocol_status === "final" ? "Протокол опубликован" : "Предварительные итоги"}</Badge></Show>
            <Show when={e().protocol_status === "pending"}><Badge icon="clock">Протокол ожидается</Badge></Show>
          </div>
        </Show>
      </div>
      <Show when={!props.compact && e().cover_url}>
        <div class="relative mt-1 hidden h-20 w-28 shrink-0 self-start overflow-hidden rounded-md bg-surface-2 sm:block">
          {/* Ниже первого экрана — lazy; fetchpriority не ставим: у обложек ленты нет LCP-приоритета */}
          <img src={e().cover_url!} alt="" loading="lazy" decoding="async" width="224" height="160" class="absolute inset-0 h-full w-full object-cover" />
        </div>
      </Show>
      <IconButton icon="heart" label={e().is_favorite ? "Убрать из избранного" : "Добавить в избранное"} pressed={e().is_favorite} onClick={toggleFav}
        class={cn("absolute right-0 top-3 z-10 h-10 w-10 min-h-0 min-w-0", e().cover_url && !props.compact && "sm:right-32", e().is_favorite ? "text-danger [&_svg]:fill-current" : "text-muted")} />
    </article>
  );
};

export const EventCardSkeleton: Component = () => (
  <div class="flex gap-4 border-b border-border py-4" aria-hidden="true">
    <div class="flex w-12 flex-col gap-1.5"><div class="skeleton h-8 w-10" /><div class="skeleton h-3 w-8" /></div>
    <div class="w-0 self-stretch border-l-2 border-dashed border-border" />
    <div class="flex flex-1 flex-col gap-2.5"><div class="skeleton h-5 w-3/4" /><div class="skeleton h-4 w-1/3" /><div class="skeleton h-4 w-1/2" /><div class="skeleton h-4 w-2/5" /></div>
  </div>
);
