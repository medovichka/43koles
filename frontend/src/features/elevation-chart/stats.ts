/** Телеметрия выделенного диапазона профиля (набор/спуск с гистерезисом 3 м, уклоны). */
import { eleAtKm } from "./geometry.ts";

export type Profile = ReadonlyArray<readonly [number, number]>;

/** Порт серверного алгоритма: подтверждённые «зигзагом» экстремумы, колебания < порога отбрасываются. */
export function ascentDescent(ele: readonly number[], hysteresis = 3): { ascent: number; descent: number } {
  if (ele.length < 2) return { ascent: 0, descent: 0 };
  const pivots: number[] = [ele[0]!];
  let mode = 0;
  let hi = ele[0]!;
  let lo = ele[0]!;
  let cand = ele[0]!;
  for (let i = 1; i < ele.length; i++) {
    const e = ele[i]!;
    if (mode === 0) {
      hi = Math.max(hi, e);
      lo = Math.min(lo, e);
      if (e - lo >= hysteresis) { mode = 1; cand = e; }
      else if (hi - e >= hysteresis) { mode = -1; cand = e; }
    } else if (mode === 1) {
      if (e > cand) cand = e;
      else if (cand - e >= hysteresis) { pivots.push(cand); mode = -1; cand = e; }
    } else if (e < cand) cand = e;
    else if (e - cand >= hysteresis) { pivots.push(cand); mode = 1; cand = e; }
  }
  if (mode !== 0) pivots.push(cand);
  let ascent = 0;
  let descent = 0;
  for (let i = 1; i < pivots.length; i++) {
    const d = pivots[i]! - pivots[i - 1]!;
    if (d > 0) ascent += d; else descent -= d;
  }
  return { ascent: Math.round(ascent), descent: Math.round(descent) };
}

export interface SelectionStats {
  fromKm: number;
  toKm: number;
  lengthKm: number;
  eleFrom: number;
  eleTo: number;
  ascentM: number;
  descentM: number;
  avgGradePct: number;
  maxGradePct: number | null;
  minGradePct: number | null;
}

export function selectionStats(profile: Profile, grades100: readonly number[], a: number, b: number): SelectionStats | null {
  if (profile.length < 2) return null;
  const fromKm = Math.max(profile[0]![0], Math.min(a, b));
  const toKm = Math.min(profile[profile.length - 1]![0], Math.max(a, b));
  const lengthKm = toKm - fromKm;
  if (lengthKm <= 0) return null;
  const eleFrom = eleAtKm(profile, fromKm)!;
  const eleTo = eleAtKm(profile, toKm)!;
  const inner = profile.filter(([km]) => km > fromKm && km < toKm).map(([, e]) => e);
  const series = [eleFrom, ...inner, eleTo];
  const { ascent, descent } = ascentDescent(series);
  const gFrom = Math.floor(fromKm / 0.1);
  const gTo = Math.max(gFrom, Math.ceil(toKm / 0.1) - 1);
  const slice = grades100.slice(gFrom, gTo + 1);
  return {
    fromKm, toKm, lengthKm, eleFrom, eleTo, ascentM: ascent, descentM: descent,
    avgGradePct: Math.round(((eleTo - eleFrom) / (lengthKm * 1000)) * 1000) / 10,
    maxGradePct: slice.length ? Math.max(...slice) : null,
    minGradePct: slice.length ? Math.min(...slice) : null,
  };
}
