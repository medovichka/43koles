/** Раскраска профиля по крутизне уклона (grades_100m — средний уклон, %, по отрезкам 100 м). */
export interface GradeBand {
  /** верхняя граница полосы (исключая), % */
  below: number;
  color: string;
  label: string;
}

export const GRADE_BANDS: readonly GradeBand[] = [
  { below: -6, color: "#2563eb", label: "Крутой спуск" },
  { below: -2, color: "#38bdf8", label: "Спуск" },
  { below: 2, color: "#34d399", label: "Равнина" },
  { below: 5, color: "#fbbf24", label: "Подъём" },
  { below: 8, color: "#fb923c", label: "Крутой подъём" },
  { below: 12, color: "#ef4444", label: "Очень крутой" },
  { below: Infinity, color: "#b91c1c", label: "Стена" },
];

export function gradeBand(pct: number): GradeBand {
  return GRADE_BANDS.find((b) => pct < b.below) ?? GRADE_BANDS[GRADE_BANDS.length - 1]!;
}
export const gradeColor = (pct: number): string => gradeBand(pct).color;

export function gradeAtKm(grades100: readonly number[], km: number): number | null {
  if (grades100.length === 0) return null;
  const i = Math.min(grades100.length - 1, Math.max(0, Math.floor(km / 0.1)));
  return grades100[i] ?? null;
}

export interface GradeStop {
  /** позиция 0..1 вдоль оси X */
  pos: number;
  color: string;
}

/** Остановки градиента для линии/заливки графика: смежные отрезки одного цвета сливаются; границы — «ступеньками». */
export function gradientStops(grades100: readonly number[], totalKm: number): GradeStop[] {
  if (grades100.length === 0 || totalKm <= 0) return [];
  const stops: GradeStop[] = [];
  let prevColor = "";
  for (let i = 0; i < grades100.length; i++) {
    const color = gradeColor(grades100[i]!);
    if (color === prevColor) continue;
    const pos = Math.min(1, (i * 0.1) / totalKm);
    if (stops.length) stops.push({ pos, color: prevColor });      // ступенька: конец предыдущего цвета
    stops.push({ pos, color });
    prevColor = color;
  }
  stops.push({ pos: 1, color: prevColor });
  return stops;
}

/** `#rrggbb` + alpha → `rgba(r,g,b,a)` (для заливки под профилем). */
export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
