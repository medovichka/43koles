import type { Component } from "solid-js";
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import type uPlotType from "uplot";
import type { ElevationOut } from "../../shared/api/types";
import { formatKm, formatMeters } from "../../shared/lib/format";
import { Button } from "../../shared/ui/button";
import { resolveColor } from "../map/MapController";
import { theme } from "../../app/theme";
import { eleAtKm } from "./geometry";
import { GRADE_BANDS, gradeAtKm, gradeBand, gradientStops, hexToRgba } from "./grades";
import { selectionStats } from "./stats";

export interface ElevationChartProps {
  data: ElevationOut;
  /** Километр под курсором на графике (null — курсор ушёл) → маркер на карте */
  onHoverKm?: (km: number | null) => void;
  /** Километр, заданный снаружи (наведение на трек карты) → вертикальная линия на графике */
  hoverKm?: number | null;
  /** Выделенный диапазон [от, до] км → подсветка участка на карте */
  onSelect?: (range: [number, number] | null) => void;
  height?: number;
}

const KEY_STEP_KM = 0.1;

/** Профиль высот (uPlot): градиент по уклону, выделение диапазона, телеметрия, клавиатурная навигация. */
export const ElevationChart: Component<ElevationChartProps> = (props) => {
  let host!: HTMLDivElement;
  let plot: uPlotType | undefined;
  let suppress = false;
  const [cursorKm, setCursorKm] = createSignal<number | null>(null);
  const [range, setRange] = createSignal<[number, number] | null>(null);
  const [ready, setReady] = createSignal(false);

  const profile = createMemo(() => props.data.profile as ReadonlyArray<readonly [number, number]>);
  const total = createMemo(() => profile()[profile().length - 1]?.[0] ?? 0);
  const xs = createMemo(() => Float64Array.from(profile(), (p) => p[0]));
  const ys = createMemo(() => Float64Array.from(profile(), (p) => p[1]));

  const readout = createMemo(() => {
    const km = cursorKm();
    if (km === null) return null;
    return { km, ele: eleAtKm(profile(), km), grade: gradeAtKm(props.data.grades_100m, km) };
  });
  const stats = createMemo(() => { const r = range(); return r ? selectionStats(profile(), props.data.grades_100m, r[0], r[1]) : null; });

  const setKm = (km: number | null, fromPlot = false) => {
    setCursorKm(km);
    if (fromPlot) props.onHoverKm?.(km);
  };

  function build(uPlot: typeof uPlotType): void {
    plot?.destroy();
    const muted = resolveColor("--muted");
    const grid = hexToRgba("#7d8da0", 0.18);
    const stops = gradientStops(props.data.grades_100m, total());
    const gradient = (u: uPlotType, alpha?: number): CanvasGradient | string => {
      if (!stops.length) return resolveColor("--accent");
      const g = u.ctx.createLinearGradient(u.bbox.left, 0, u.bbox.left + u.bbox.width, 0);
      for (const s of stops) g.addColorStop(Math.min(1, Math.max(0, s.pos)), alpha ? hexToRgba(s.color, alpha) : s.color);
      return g;
    };
    plot = new uPlot({
      width: host.clientWidth || 600, height: props.height ?? 220, padding: [12, 12, 0, 0], legend: { show: false },
      cursor: { drag: { x: true, y: false, setScale: false }, points: { size: 9, fill: resolveColor("--accent"), stroke: resolveColor("--bg"), width: 2 } },
      select: { show: true, left: 0, top: 0, width: 0, height: 0 },
      scales: { x: { time: false, range: (_u, min, max) => [min, max] }, y: { range: (_u, min, max) => { const pad = Math.max(10, (max - min) * 0.1); return [Math.floor(min - pad), Math.ceil(max + pad)]; } } },
      axes: [
        { stroke: muted, grid: { stroke: grid, width: 1 }, ticks: { stroke: grid }, values: (_u, v) => v.map((x) => `${+x.toFixed(1)}`), label: "км", labelSize: 18, labelFont: "12px system-ui", font: "12px system-ui" },
        { stroke: muted, grid: { stroke: grid, width: 1 }, ticks: { stroke: grid }, label: "м", labelSize: 18, labelFont: "12px system-ui", font: "12px system-ui", size: 52 },
      ],
      series: [{}, { label: "Высота", stroke: (u) => gradient(u), width: 2.5, fill: (u) => gradient(u, 0.22), points: { show: false } }],
      hooks: {
        setCursor: [(u) => {
          if (suppress) return;
          const left = u.cursor.left ?? -1;
          if (left < 0) { setKm(null, true); return; }
          const km = u.posToVal(left, "x");
          setKm(km, true);
        }],
        setSelect: [(u) => {
          if (suppress) return;
          const { left, width } = u.select;
          if (width < 4) { setRange(null); props.onSelect?.(null); return; }
          const r: [number, number] = [u.posToVal(left, "x"), u.posToVal(left + width, "x")];
          setRange(r);
          props.onSelect?.(r);
        }],
      },
    }, [xs() as unknown as number[], ys() as unknown as number[]], host);
    setReady(true);
  }

  onMount(async () => {
    const [{ default: uPlot }] = await Promise.all([import("uplot"), import("uplot/dist/uPlot.min.css")]);
    build(uPlot);
    const ro = new ResizeObserver(() => plot?.setSize({ width: host.clientWidth || 600, height: props.height ?? 220 }));
    ro.observe(host);
    onCleanup(() => { ro.disconnect(); plot?.destroy(); plot = undefined; });
    // пересборка при смене темы (цвета осей) и данных
    createEffect(on([theme, () => props.data], () => { if (plot) build(uPlot); }, { defer: true }));
  });

  // внешнее наведение (трек карты → линия на графике)
  createEffect(() => {
    const km = props.hoverKm;
    if (!plot || !ready()) return;
    suppress = true;
    if (km == null) plot.setCursor({ left: -10, top: -10 });
    else plot.setCursor({ left: Math.round(plot.valToPos(Math.min(Math.max(km, xs()[0] ?? 0), total()), "x")), top: 10 });
    setCursorKm(km ?? null);
    suppress = false;
  });

  const clearSelection = () => {
    if (plot) { suppress = true; plot.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false); suppress = false; }
    setRange(null);
    props.onSelect?.(null);
  };

  // доступность: стрелки двигают курсор на 100 м (Shift — на 1 км), Home/End — к краям, Esc — сброс выделения
  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 1 : KEY_STEP_KM;
    const cur = cursorKm() ?? 0;
    let next: number | null = null;
    if (e.key === "ArrowRight") next = cur + step;
    else if (e.key === "ArrowLeft") next = cur - step;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = total();
    else if (e.key === "Escape") { clearSelection(); return; }
    if (next === null) return;
    e.preventDefault();
    const km = Math.min(total(), Math.max(0, next));
    setKm(km, true);
    if (plot) { suppress = true; plot.setCursor({ left: Math.round(plot.valToPos(km, "x")), top: 10 }); suppress = false; }
  };

  const band = () => (readout()?.grade != null ? gradeBand(readout()!.grade!) : null);

  return (
    <div class="flex flex-col gap-3">
      <div role="group" tabindex="0" onKeyDown={onKey} aria-label="Профиль высот. Стрелки влево и вправо двигают курсор по маршруту, Shift — на километр, Home и End — к началу и концу."
        class="rounded-xl border border-border bg-surface p-2 focus-visible:outline-accent">
        <div ref={host} class="w-full touch-none" />
        <div class="flex min-h-[28px] flex-wrap items-center gap-x-4 gap-y-1 px-2 text-sm" aria-live="polite" aria-atomic="true">
          <Show when={readout()} fallback={<span class="text-muted">Наведите курсор на график или выделите участок мышью / пальцем</span>}>
            {(r) => (<>
              <span><b>{formatKm(r().km, 1)}</b></span>
              <span>Высота: <b>{r().ele != null ? formatMeters(r().ele) : "—"}</b></span>
              <Show when={r().grade != null}><span class="inline-flex items-center gap-1.5">Уклон: <b>{r().grade! > 0 ? "+" : ""}{r().grade}%</b><span class="inline-block h-2.5 w-2.5 rounded-full" style={{ background: band()?.color }} aria-hidden="true" /><span class="text-muted">{band()?.label}</span></span></Show>
            </>)}
          </Show>
        </div>
      </div>
      <ul class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted" aria-label="Легенда уклонов">
        <For each={GRADE_BANDS}>{(b, i) => (<li class="inline-flex items-center gap-1.5"><span class="inline-block h-2.5 w-4 rounded-sm" style={{ background: b.color }} aria-hidden="true" />{["< −6%", "−6…−2%", "−2…2%", "2…5%", "5…8%", "8…12%", "> 12%"][i()]}</li>)}</For>
      </ul>
      <Show when={stats()}>
        {(s) => (
          <div class="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-accent/40 bg-accent-soft p-3 text-sm" role="status">
            <span class="font-semibold">Выбранный участок</span>
            <span>{formatKm(s().fromKm, 1)} — {formatKm(s().toKm, 1)} ({formatKm(s().lengthKm, 2)})</span>
            <span>Набор: <b>{formatMeters(s().ascentM)}</b></span>
            <span>Спуск: <b>{formatMeters(s().descentM)}</b></span>
            <span>Средний уклон: <b>{s().avgGradePct}%</b></span>
            <Show when={s().maxGradePct != null}><span>Макс.: <b>{s().maxGradePct}%</b></span></Show>
            <Button size="sm" variant="ghost" class="ml-auto" onClick={clearSelection}>Сбросить</Button>
          </div>
        )}
      </Show>
    </div>
  );
};
