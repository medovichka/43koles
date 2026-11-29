import { For, Show } from "solid-js";
import type { SurfaceBreakdown } from "../../shared/api/types";
import { formatShare } from "../../shared/lib/format";

const ITEMS: Array<{ key: keyof SurfaceBreakdown; label: string; color: string }> = [
  { key: "asphalt", label: "Асфальт", color: "#94a3b8" }, { key: "compacted", label: "Грунтовка", color: "#d6a35c" }, { key: "gravel", label: "Гравий / тропа", color: "#a16207" },
];

/** Доли покрытия: цветная шкала + текстовая легенда с процентами (информация не только цветом). */
export function SurfaceBar(props: { surface: SurfaceBreakdown | null | undefined }) {
  return (
    <Show when={props.surface && ITEMS.some((i) => (props.surface![i.key] ?? 0) > 0)} fallback={<p class="text-sm text-muted">Данные о покрытии не рассчитаны.</p>}>
      <div class="flex flex-col gap-2">
        <div class="flex h-3 w-full overflow-hidden rounded-full bg-surface-2" role="img" aria-label={ITEMS.map((i) => `${i.label} ${formatShare(props.surface![i.key] ?? 0)}`).join(", ")}>
          <For each={ITEMS}>{(i) => <div style={{ width: `${(props.surface![i.key] ?? 0) * 100}%`, background: i.color }} />}</For>
        </div>
        <ul class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <For each={ITEMS}>{(i) => <li class="inline-flex items-center gap-1.5"><span class="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden="true" />{i.label}: <b>{formatShare(props.surface![i.key] ?? 0)}</b></li>}</For>
        </ul>
      </div>
    </Show>
  );
}
