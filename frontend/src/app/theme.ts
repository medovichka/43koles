import { createSignal } from "solid-js";

/**
 * Тема интерфейса. Пользователь выбирает режим (system / light / dark), а применяется
 * «разрешённая» тема — light или dark (атрибут data-theme на <html>, токены в tokens.css).
 *
 * По умолчанию — «как в системе»: днём на улице телефон обычно в светлой теме, и принудительно
 * тёмный интерфейс там хуже читается (раньше тёмная тема была обязательной по умолчанию).
 * Ранний скрипт в index.html повторяет эту логику до первого рендера — без вспышки «чужой» темы.
 */
export type Theme = "dark" | "light";
export type ThemeMode = Theme | "system";
const KEY = "kolesa.theme";
const media = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

function initialMode(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch { /* приватный режим */ }
  return "system";
}

/** Без явного предпочтения ОС — тёмная (как раньше, ТЗ п. 5.4) */
const systemTheme = (): Theme => (media?.matches ? "light" : "dark");
const [mode, setModeSignal] = createSignal<ThemeMode>(initialMode());
const [systemSignal, setSystemSignal] = createSignal<Theme>(systemTheme());

/** Режим, выбранный пользователем */
export const themeMode = mode;
/** Применённая тема (system разрешается по prefers-color-scheme) */
export const theme = (): Theme => (mode() === "system" ? systemSignal() : (mode() as Theme));

export function applyTheme(t: Theme = theme()): void {
  document.documentElement.setAttribute("data-theme", t);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#0a0d14" : "#ffffff");
}

// Смена темы ОС на лету (вечером телефон переключился в тёмную) — подхватываем без перезагрузки
media?.addEventListener?.("change", () => {
  setSystemSignal(systemTheme());
  if (mode() === "system") applyTheme();
});

export function setThemeMode(m: ThemeMode): void {
  setModeSignal(m);
  applyTheme();
  try { localStorage.setItem(KEY, m); } catch { /* не критично */ }
}

export const setTheme = (t: Theme): void => setThemeMode(t);

export const THEME_MODES: ThemeMode[] = ["system", "light", "dark"];
export const THEME_MODE_LABEL: Record<ThemeMode, string> = { system: "Как в системе", light: "Светлая «На солнце»", dark: "Тёмная" };
