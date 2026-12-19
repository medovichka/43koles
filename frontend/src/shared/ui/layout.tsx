import type { Component, JSX } from "solid-js";
import { For, Show } from "solid-js";
import { A } from "@solidjs/router";
import { cn } from "./cn";
import { Icon, type IconName } from "./icon";

/**
 * Примитивы раскладки страниц (docs/UX-audit.md, «Каркас страницы»).
 * Раньше каждая страница собирала шапку по-своему: разные отступы, крошки то есть, то нет,
 * действия то справа, то под заголовком. Теперь у всех экранов одна структура:
 * крошки → заголовок + описание → действия (справа на десктопе, под заголовком на телефоне).
 */

export interface Crumb { href?: string; label: string }

export const Breadcrumbs: Component<{ items: Crumb[]; class?: string }> = (props) => (
  <nav aria-label="Хлебные крошки" class={cn("min-w-0 text-sm text-muted", props.class)}>
    <ol class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
      <For each={props.items}>
        {(c, i) => (
          <li class="flex min-w-0 items-center gap-1.5">
            <Show when={i() > 0}><Icon name="chevron-right" size={14} class="shrink-0 opacity-60" /></Show>
            <Show when={c.href && i() < props.items.length - 1} fallback={<span class="truncate" aria-current={i() === props.items.length - 1 ? "page" : undefined}>{c.label}</span>}>
              <A href={c.href!} class="truncate text-muted hover:text-fg">{c.label}</A>
            </Show>
          </li>
        )}
      </For>
    </ol>
  </nav>
);

export interface PageHeaderProps {
  title: JSX.Element;
  description?: JSX.Element;
  crumbs?: Crumb[];
  /** Кнопки действий страницы; на телефоне переносятся под заголовок и тянутся на всю ширину */
  actions?: JSX.Element;
  /** Слот над заголовком (бейджи статуса, дисциплины) */
  eyebrow?: JSX.Element;
  leading?: JSX.Element;
  class?: string;
}

export const PageHeader: Component<PageHeaderProps> = (props) => (
  <header class={cn("flex flex-col gap-3", props.class)}>
    <Show when={props.crumbs?.length}><Breadcrumbs items={props.crumbs!} /></Show>
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div class="flex min-w-0 items-center gap-4">
        {props.leading}
        <div class="min-w-0">
          <Show when={props.eyebrow}><div class="mb-2 flex flex-wrap items-center gap-2">{props.eyebrow}</div></Show>
          <h1 class="text-balance break-words">{props.title}</h1>
          <Show when={props.description}><p class="mt-1 max-w-3xl text-sm text-muted md:text-base">{props.description}</p></Show>
        </div>
      </div>
      <Show when={props.actions}>
        <div class="flex shrink-0 flex-wrap items-center gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">{props.actions}</div>
      </Show>
    </div>
  </header>
);

/** Контейнер страницы: единая ширина и вертикальный ритм */
export const Page: Component<{ width?: "narrow" | "default" | "wide"; class?: string; children: JSX.Element }> = (props) => (
  <div class={cn("mx-auto flex w-full flex-col gap-6 px-4 py-5 md:py-8",
    { narrow: "max-w-3xl", default: "max-w-6xl", wide: "max-w-[1600px]" }[props.width ?? "default"], props.class)}>
    {props.children}
  </div>
);

/** Смысловой блок страницы с заголовком h2 и необязательным действием справа */
export const Section: Component<{ title: string; description?: JSX.Element; action?: JSX.Element; id?: string; class?: string; children: JSX.Element }> = (props) => {
  const hid = () => props.id ?? `s-${props.title.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <section aria-labelledby={hid()} class={cn("flex flex-col gap-3", props.class)}>
      <div class="flex flex-wrap items-end justify-between gap-2">
        <div><h2 id={hid()} class="text-lg">{props.title}</h2><Show when={props.description}><p class="text-sm text-muted">{props.description}</p></Show></div>
        {props.action}
      </div>
      {props.children}
    </section>
  );
};

/** Плитка показателя: крупное число + подпись (статистика кабинета, счётчики организатора и модератора) */
export const StatTile: Component<{ label: string; value: JSX.Element; icon?: IconName; hint?: JSX.Element; tone?: "default" | "accent" | "warning" | "success"; href?: string }> = (props) => {
  const tone = () => ({ default: "text-fg", accent: "text-accent", warning: "text-warning", success: "text-success" })[props.tone ?? "default"];
  const body = () => (
    <>
      <span class="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        <Show when={props.icon}><Icon name={props.icon!} size={14} /></Show>{props.label}
      </span>
      <span class={cn("text-2xl font-bold tabular-nums leading-tight", tone())}>{props.value}</span>
      <Show when={props.hint}><span class="text-xs text-muted">{props.hint}</span></Show>
    </>
  );
  const cls = "flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-surface p-4";
  return (
    <Show when={props.href} fallback={<div class={cls}>{body()}</div>}>
      <A href={props.href!} class={cn(cls, "text-fg no-underline transition-colors hover:border-border-strong hover:no-underline")}>{body()}</A>
    </Show>
  );
};

/**
 * Листок календаря: день крупно, месяц и день недели мелко — дата читается первой при пролистывании ленты.
 * Значения приходят уже отформатированными в часовом поясе события (см. shared/lib/format.ts).
 */
export const DateLeaf: Component<{ day: string; month: string; weekday?: string; tone?: string; class?: string; muted?: boolean }> = (props) => (
  <div aria-hidden="true" class={cn("flex w-14 shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-border bg-bg text-center leading-none",
    props.muted && "opacity-70", props.class)}>
    <span class={cn("w-full py-1 text-[10px] font-semibold uppercase tracking-wide", props.tone ?? "bg-accent-soft text-accent")}>{props.month}</span>
    <span class="pt-1.5 text-2xl font-bold tabular-nums text-fg">{props.day}</span>
    <Show when={props.weekday}><span class="pb-1.5 pt-0.5 text-[11px] text-muted">{props.weekday}</span></Show>
  </div>
);
