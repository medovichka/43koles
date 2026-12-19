import { For, Show, createSignal } from "solid-js";
import { formatKm, formatMeters } from "../../shared/lib/format";
import { Card, Chip, EmptyState, ErrorState, Skeleton } from "../../shared/ui/display";
import { DataTable, type Column } from "../../shared/ui/table";
import { useStatsQuery } from "./api";

const MONTHS = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];
const Kpi = (p: { label: string; value: string }) => <div class="rounded-2xl border border-border/70 bg-surface px-4 py-3.5"><dt class="text-xs font-semibold uppercase tracking-wide text-muted">{p.label}</dt><dd class="mt-1 text-2xl font-extrabold tabular-nums">{p.value}</dd></div>;

export function StatsTab() {
  const [year, setYear] = createSignal<number | null>(null);
  const q = useStatsQuery(year);
  const all = useStatsQuery(() => null);          // для списка годов (кэшируется)
  const years = () => (all.data?.by_year ?? []).map((y) => y.season_year);
  const maxKm = () => Math.max(1, ...(q.data?.monthly.map((m) => m.km) ?? [0]));
  const disc: Column<NonNullable<typeof q.data>["by_discipline"][number]>[] = [
    { key: "d", header: "Дисциплина", cell: (r) => <b>{r.title}</b> }, { key: "s", header: "Старты", align: "right", cell: (r) => r.starts },
    { key: "f", header: "Финиши", align: "right", cell: (r) => r.finishes }, { key: "km", header: "Километры", align: "right", cell: (r) => formatKm(r.total_km, 0) },
    { key: "a", header: "Набор", align: "right", cell: (r) => formatMeters(r.total_ascent_m) },
  ];
  return (
    <div class="flex flex-col gap-5">
      <div class="flex flex-wrap gap-2" role="group" aria-label="Период статистики">
        <Chip selected={year() === null} onToggle={() => setYear(null)}>За всё время</Chip>
        <For each={years()}>{(y) => <Chip selected={year() === y} onToggle={() => setYear(y)}>{y}</Chip>}</For>
      </div>
      <Show when={!q.isError} fallback={<ErrorState error={q.error} onRetry={() => void q.refetch()} />}>
        <Show when={q.data} fallback={<Skeleton lines={4} />}>
          {(s) => (
            <Show when={s().totals.starts > 0} fallback={<EmptyState icon="trophy" title="Статистика появится после первых стартов" description="Учитываются завершённые события с опубликованными протоколами, где вы указаны как участник." />}>
              <dl class="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                <Kpi label="Старты" value={String(s().totals.starts)} /><Kpi label="Финиши" value={String(s().totals.finishes)} />
                <Kpi label="Километры" value={formatKm(s().totals.total_km, 0)} /><Kpi label="Набор высоты" value={formatMeters(s().totals.total_ascent_m)} />
                <Kpi label="Стартов в месяц" value={String(s().starts_per_month).replace(".", ",")} />
              </dl>
              <Show when={year() !== null && s().monthly.length}>
                <Card class="flex flex-col gap-2">
                  <h3>Километры по месяцам</h3>
                  <svg viewBox="0 0 360 140" class="w-full" role="img" aria-label={`Километры по месяцам: ${s().monthly.map((m) => `${MONTHS[m.month - 1]} ${Math.round(m.km)}`).join(", ")}`}>
                    <For each={s().monthly}>{(m) => {
                      const h = () => (m.km / maxKm()) * 100;
                      return (<g transform={`translate(${(m.month - 1) * 30 + 4}, 0)`}>
                        <rect x="0" y={110 - h()} width="22" height={Math.max(h(), m.km > 0 ? 2 : 0)} rx="6" fill="rgb(var(--accent))" />
                        <text x="11" y="128" text-anchor="middle" font-size="9" fill="rgb(var(--muted))">{MONTHS[m.month - 1]}</text>
                        <Show when={m.km > 0}><text x="11" y={104 - h()} text-anchor="middle" font-size="9" fill="rgb(var(--fg))">{Math.round(m.km)}</text></Show>
                      </g>);
                    }}</For>
                  </svg>
                </Card>
              </Show>
              <Show when={s().by_discipline.length}><section class="flex flex-col gap-2"><h3>По дисциплинам</h3><DataTable caption="Статистика по дисциплинам" rows={s().by_discipline} rowKey={(r) => r.discipline_id} columns={disc} /></section></Show>
            </Show>
          )}
        </Show>
      </Show>
    </div>
  );
}
