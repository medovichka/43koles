/** Расчёты и подписи таблицы результатов. Чистые функции. */
import type { ResultRow, ResultStatus } from "../../shared/api/types.ts";
import { formatRaceTime } from "../../shared/lib/format.ts";

export const STATUS_LABEL: Record<ResultStatus, string> = { finished: "Финиш", dnf: "Сход (DNF)", dns: "Не стартовал (DNS)", dsq: "Дисквалификация (DSQ)", otl: "Вне лимита времени" };

/** «+1:23.4» к лидеру; для лидера — «—»; null, если нет времени. */
export function gapToLeader(row: Pick<ResultRow, "finish_time_ms" | "status">, leaderMs: number | null): string {
  if (row.status !== "finished" || row.finish_time_ms == null || leaderMs == null) return "";
  const gap = row.finish_time_ms - leaderMs;
  return gap <= 0 ? "—" : `+${formatRaceTime(gap)}`;
}

export function leaderTime(rows: ReadonlyArray<Pick<ResultRow, "finish_time_ms" | "status">>): number | null {
  const times = rows.filter((r) => r.status === "finished" && r.finish_time_ms != null).map((r) => r.finish_time_ms as number);
  return times.length ? Math.min(...times) : null;
}

/** Средняя скорость, км/ч (1 знак), либо null. */
export function avgSpeed(distanceKm: number | null | undefined, ms: number | null | undefined): number | null {
  return distanceKm && ms && ms > 0 ? Math.round((distanceKm / (ms / 3_600_000)) * 10) / 10 : null;
}

/** Подпись места: 1, 2, 3… либо статус для не финишировавших. */
export const placeLabel = (r: Pick<ResultRow, "rank_overall" | "status">): string => (r.status === "finished" && r.rank_overall ? String(r.rank_overall) : "—");
