import type { Component, JSX } from "solid-js";
import { For, Show, Suspense, createMemo } from "solid-js";
import { Dialog as KDialog } from "@kobalte/core/dialog";
import { Tabs as KTabs } from "@kobalte/core/tabs";
import { cn } from "./cn";
import { Button } from "./button";
import { Icon, type IconName } from "./icon";

const overlayCls = "fixed inset-0 z-50 bg-black/60 backdrop-blur-[1px] animate-fade-in";
const closeCls = "inline-flex h-11 w-11 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-fg";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: JSX.Element;
  footer?: JSX.Element;
  size?: "sm" | "md" | "lg";
}

/** Модальное окно (Kobalte: focus trap, Esc, возврат фокуса, aria-modal). */
export const Dialog: Component<DialogProps> = (props) => {
  const width = () => ({ sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl" })[props.size ?? "md"];
  return (
    <KDialog open={props.open} onOpenChange={props.onOpenChange} modal>
      <KDialog.Portal>
        <KDialog.Overlay class={overlayCls} />
        <div class="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
          <KDialog.Content class={cn("flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-border bg-surface shadow-card animate-slide-up sm:rounded-2xl sm:animate-fade-in", width())}>
            <div class="flex items-start justify-between gap-3 border-b border-border px-5 py-3">
              <div>
                <KDialog.Title class="text-lg font-semibold">{props.title}</KDialog.Title>
                <Show when={props.description}><KDialog.Description class="mt-0.5 text-sm text-muted">{props.description}</KDialog.Description></Show>
              </div>
              <KDialog.CloseButton class={closeCls} aria-label="Закрыть"><Icon name="x" size={20} /></KDialog.CloseButton>
            </div>
            <div class="scroll-thin flex-1 overflow-y-auto px-5 py-4">{props.children}</div>
            <Show when={props.footer}><div class="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3">{props.footer}</div></Show>
          </KDialog.Content>
        </div>
      </KDialog.Portal>
    </KDialog>
  );
};

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: JSX.Element;
  footer?: JSX.Element;
  /** responsive: bottom-sheet на мобильном, правая панель на ≥ md */
  side?: "responsive" | "right" | "left";
}

export const Drawer: Component<DrawerProps> = (props) => {
  const pos = () => {
    switch (props.side ?? "responsive") {
      case "right": return "inset-y-0 right-0 w-full max-w-md animate-slide-in-right";
      case "left": return "inset-y-0 left-0 w-full max-w-md";
      default: return "inset-x-0 bottom-0 max-h-[88dvh] rounded-t-2xl animate-slide-up md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[420px] md:rounded-none md:animate-slide-in-right";
    }
  };
  return (
    <KDialog open={props.open} onOpenChange={props.onOpenChange} modal>
      <KDialog.Portal>
        <KDialog.Overlay class={overlayCls} />
        <KDialog.Content class={cn("fixed z-50 flex flex-col border border-border bg-surface shadow-card", pos())}>
          <div class="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
            <KDialog.Title class="text-lg font-semibold">{props.title}</KDialog.Title>
            <KDialog.CloseButton class={closeCls} aria-label="Закрыть"><Icon name="x" size={20} /></KDialog.CloseButton>
          </div>
          <div class="scroll-thin flex-1 overflow-y-auto px-4 py-4">{props.children}</div>
          <Show when={props.footer}><div class="flex gap-2 border-t border-border bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{props.footer}</div></Show>
        </KDialog.Content>
      </KDialog.Portal>
    </KDialog>
  );
};

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: JSX.Element;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
  loading?: boolean;
  onConfirm: () => void;
}

export const ConfirmDialog: Component<ConfirmDialogProps> = (props) => (
  <Dialog open={props.open} onOpenChange={props.onOpenChange} title={props.title} size="sm"
    footer={<>
      <Button variant="ghost" onClick={() => props.onOpenChange(false)}>{props.cancelLabel ?? "Отмена"}</Button>
      <Button variant={props.tone === "danger" ? "danger" : "primary"} loading={props.loading} onClick={props.onConfirm}>{props.confirmLabel ?? "Подтвердить"}</Button>
    </>}>
    <div class="text-sm text-fg">{props.description}</div>
  </Dialog>
);

export interface TabItem {
  value: string;
  label: string;
  icon?: IconName;
  count?: number;
  hidden?: boolean;
}

export interface TabsProps {
  value: string;
  onChange: (value: string) => void;
  items: ReadonlyArray<TabItem>;
  label: string;
  /** Рендер панелей: монтируется только активная (ленивые вкладки) */
  panels: Record<string, () => JSX.Element>;
  class?: string;
  /** Классы самой панели вкладки (отступы и прочее) */
  panelClass?: string;
  /** Скелетон первой загрузки панели: тот же размер, что у будущей таблицы, чтобы не было рывка макета */
  fallback?: (value: string) => JSX.Element;
}

/**
 * Вкладки: Kobalte (roving tabindex, стрелки, Home/End), переключение с URL.
 * Выбранная вкладка прокручивается в видимую область — на мобильном ряд не помещается.
 * Панель может получить фокус сама (tabindex=0 у Kobalte, когда внутри нет фокусируемых элементов):
 * тогда её рамка остаётся, иначе снимаем шаблонный ring, не задевая вложенные контролы.
 */
export const Tabs: Component<TabsProps> = (props) => {
  // Мемоизируем видимые вкладки: без этого filter() пересоздавал массив на каждом рендере
  const visibleItems = createMemo(() => props.items.filter((i) => !i.hidden));
  return (
  <KTabs value={props.value} onChange={props.onChange} class={props.class}>
    <KTabs.List aria-label={props.label} class="scroll-thin fade-x flex gap-1 overflow-x-auto border-b border-border">
      <For each={visibleItems()}>
        {(t) => (
          <KTabs.Trigger value={t.value}
            onClick={(e: MouseEvent) => {
              const el = e.currentTarget as HTMLElement;
              requestAnimationFrame(() => el.scrollIntoView({ block: "nearest", inline: "nearest" }));
            }}
            class="relative inline-flex min-h-tap shrink-0 items-center gap-1.5 whitespace-nowrap px-4 text-sm font-medium text-muted transition-colors hover:text-fg data-[selected]:text-accent data-[selected]:after:absolute data-[selected]:after:inset-x-3 data-[selected]:after:bottom-0 data-[selected]:after:h-0.5 data-[selected]:after:rounded-full data-[selected]:after:bg-accent">
            <Show when={t.icon}><Icon name={t.icon!} size={16} /></Show>{t.label}
            <Show when={t.count !== undefined}><span class="rounded-full bg-surface-2 px-1.5 text-xs text-fg">{t.count}</span></Show>
          </KTabs.Trigger>
        )}
      </For>
    </KTabs.List>
    <For each={props.items}>
      {(t) => (
        <KTabs.Content value={t.value} class={cn("pt-4 focus-visible:[&:not(:has(:focus-visible))]:outline-none", props.panelClass)}>
          <Suspense fallback={props.fallback?.(t.value) ?? null}>{props.panels[t.value]?.()}</Suspense>
        </KTabs.Content>
      )}
    </For>
  </KTabs>
  );
};
