import type { JSX } from "solid-js";
import { For, Show } from "solid-js";
import { cn } from "./cn";

export interface Column<T> {
  key: string;
  header: JSX.Element | string;
  cell: (row: T, index: number) => JSX.Element;
  align?: "left" | "right" | "center";
  class?: string;
  /** Скрыть колонку на экранах уже указанного брейкпоинта */
  hideBelow?: "sm" | "md" | "lg";
}

export interface DataTableProps<T> {
  rows: ReadonlyArray<T>;
  columns: ReadonlyArray<Column<T>>;
  rowKey: (row: T) => string;
  /** Доступное имя таблицы (caption для скринридеров) */
  caption: string;
  empty?: JSX.Element;
  dense?: boolean;
  rowClass?: (row: T) => string | undefined;
  class?: string;
}

const hide = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" };
const align = { left: "text-left", right: "text-right", center: "text-center" };

/**
 * Адаптивная таблица: горизонтальный скролл (контейнер фокусируется с клавиатуры — `tabindex="0"`),
 * семантика `th scope=col`, заголовок столбцов прилипает к верху при длинной прокрутке.
 */
export function DataTable<T>(props: DataTableProps<T>) {
  return (
    <Show when={props.rows.length > 0} fallback={props.empty}>
      <div role="region" aria-label={props.caption} tabindex="0" class={cn("scroll-thin table-scroll overflow-x-auto rounded-xl border border-border", props.class)}>
        <table class="table-split w-full min-w-max text-sm">
          <caption class="visually-hidden">{props.caption}</caption>
          <thead class="text-xs uppercase tracking-wide text-muted">
            <tr>
              <For each={props.columns}>
                {(c) => <th scope="col" class={cn("px-3 py-2.5 font-semibold", align[c.align ?? "left"], c.hideBelow && hide[c.hideBelow])}>{c.header}</th>}
              </For>
            </tr>
          </thead>
          <tbody class="border-t border-border">
            <For each={props.rows}>
              {(row, i) => (
                <tr class={cn("bg-surface hover:bg-surface-2/60", props.rowClass?.(row))}>
                  <For each={props.columns}>
                    {(c) => <td class={cn("border-b border-border", props.dense ? "px-3 py-1.5" : "px-3 py-2.5", align[c.align ?? "left"], c.hideBelow && hide[c.hideBelow], c.class)}>{c.cell(row, i())}</td>}
                  </For>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </Show>
  );
}
