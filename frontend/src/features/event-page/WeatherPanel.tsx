import { For, Match, Show, Switch } from "solid-js";
import type { WeatherHour } from "../../shared/api/types";
import { formatDate, formatTemp, formatTime, formatWind } from "../../shared/lib/format";
import { Badge, Card, Skeleton } from "../../shared/ui/display";
import { Icon, WEATHER_ICON } from "../../shared/ui/icon";
import { useWeatherQuery } from "./api";

const icon = (k: string | null | undefined) => WEATHER_ICON[k ?? ""] ?? "cloud";

function HourCell(props: { h: WeatherHour; tz: string }) {
  return (
    <li class="flex min-w-[84px] flex-col items-center gap-1 rounded-lg bg-surface-2 px-2 py-2 text-center text-xs">
      <span class="text-muted">{formatTime(props.h.time, props.tz)}</span>
      <Icon name={icon(props.h.icon)} size={22} label={props.h.label ?? undefined} />
      <b class="text-sm">{formatTemp(props.h.temperature_c)}</b>
      <span class="text-muted">{props.h.precipitation_prob != null ? `${props.h.precipitation_prob}%` : ""}</span>
      <span class="inline-flex items-center gap-0.5 text-muted"><Icon name="wind" size={12} />{props.h.wind_speed_ms != null ? Math.round(props.h.wind_speed_ms) : "—"}</span>
    </li>
  );
}

export function WeatherPanel(props: { eventId: string; timezone: string }) {
  const q = useWeatherQuery(() => props.eventId);
  return (
    <Card class="flex flex-col gap-3" aria-labelledby="weather-h">
      <h2 id="weather-h" class="text-lg">Погода на старте</h2>
      <Switch>
        <Match when={q.isPending}><Skeleton lines={3} /></Match>
        <Match when={q.isError}><p class="text-sm text-muted">Не удалось получить прогноз. Попробуйте позже.</p></Match>
        <Match when={q.data && !q.data.available}>
          <p class="text-sm text-muted">
            {(() => { const d = q.data as { reason: string; available_from?: string }; return d.reason === "too_far" && d.available_from
              ? `Прогноз станет доступен ${formatDate(d.available_from, props.timezone)} — за 16 дней до старта.`
              : d.reason === "no_location" ? "Для события не указана точка старта." : "Прогноз временно недоступен."; })()}
          </p>
        </Match>
        <Match when={q.data && q.data.available}>
          {(() => {
            const d = q.data as Extract<typeof q.data, { available: true }>;
            const s = d.summary;
            return (<>
              <Show when={s}>
                <div class="flex items-center gap-4">
                  <Icon name={icon(s!.icon)} size={44} class="text-accent" label={s!.label ?? undefined} />
                  <div><p class="text-3xl font-bold leading-none">{formatTemp(s!.temperature_c_start)}</p><p class="mt-1 text-sm text-muted">{s!.label}</p></div>
                </div>
                <dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  <div><dt class="text-muted">Ветер</dt><dd class="font-medium">{formatWind(s!.wind_speed_ms_max, s!.wind_dir_text)}</dd></div>
                  <div><dt class="text-muted">Порывы</dt><dd class="font-medium">{s!.wind_gust_ms_max != null ? `до ${Math.round(s!.wind_gust_ms_max)} м/с` : "—"}</dd></div>
                  <div><dt class="text-muted">Осадки</dt><dd class="font-medium">{s!.precipitation_prob_max != null ? `до ${s!.precipitation_prob_max}%` : "—"}{s!.precipitation_mm_total ? `, ${s!.precipitation_mm_total} мм` : ""}</dd></div>
                  <div><dt class="text-muted">Температура</dt><dd class="font-medium">{formatTemp(s!.temperature_c_min)} … {formatTemp(s!.temperature_c_max)}</dd></div>
                </dl>
              </Show>
              <Show when={d.hourly.length > 1}><ul class="scroll-thin flex gap-2 overflow-x-auto pb-1" aria-label="Почасовой прогноз"><For each={d.hourly}>{(h) => <HourCell h={h} tz={props.timezone} />}</For></ul></Show>
              <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
                <Show when={d.source === "snapshot"}><Badge icon="clock">Погода на момент проведения</Badge></Show>
                <Show when={d.stale}><Badge tone="warning" icon="alert">Данные могли устареть</Badge></Show>
                <a href={d.attribution.url} target="_blank" rel="noopener noreferrer" class="underline">{d.attribution.text}</a>
              </div>
            </>);
          })()}
        </Match>
      </Switch>
    </Card>
  );
}
