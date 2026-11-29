import { createEffect } from "solid-js";

/** Заголовок вкладки: реактивный (принимает значение или геттер). */
export function usePageTitle(title: string | (() => string | undefined)): void {
  createEffect(() => {
    const t = typeof title === "function" ? title() : title;
    document.title = t ? `${t} — 43Колеса` : "43Колеса — велособытия Кировской области";
  });
}
