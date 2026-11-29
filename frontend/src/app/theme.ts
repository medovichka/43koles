import { createSignal } from "solid-js";

export type Theme = "dark" | "light";
const KEY = "kolesa.theme";

function initial(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark") return v;
  } catch { /* приватный режим */ }
  return "dark";                       // тёмная тема — по умолчанию (ТЗ п. 5.4)
}

const [theme, setThemeSignal] = createSignal<Theme>(initial());
export { theme };

export function applyTheme(t: Theme): void {
  document.documentElement.setAttribute("data-theme", t);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#0b0f14" : "#ffffff");
}

export function setTheme(t: Theme): void {
  setThemeSignal(t);
  applyTheme(t);
  try { localStorage.setItem(KEY, t); } catch { /* не критично */ }
}

export const toggleTheme = (): void => setTheme(theme() === "dark" ? "light" : "dark");
