import type { Config } from "tailwindcss";

// Все цвета — CSS-переменные (RGB-триплеты) из src/shared/styles/tokens.css: тёмная и светлая темы переключаются
// атрибутом data-theme на <html>, без дублирования utility-классов dark:*.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  future: {
    // hover: только там, где есть настоящий указатель: на телефоне тап не «залипает» в hover-стиле (Tailwind v4 поведение)
    hoverOnlyWhenSupported: true,
  },
  theme: {
    screens: { sm: "640px", md: "768px", lg: "1024px", xl: "1280px", "2xl": "1536px" },
    extend: {
      colors: {
        bg: token("bg"), surface: token("surface"), "surface-2": token("surface-2"), border: token("border"),
        "border-strong": token("border-strong"), fg: token("fg"), muted: token("muted"),
        accent: token("accent"), "accent-fg": token("accent-fg"), "accent-soft": token("accent-soft"),
        danger: token("danger"), "danger-fg": token("danger-fg"), success: token("success"), warning: token("warning"),
        road: token("disc-road"), mtb: token("disc-mtb"), gravel: token("disc-gravel"),
      },
      fontFamily: {
        sans: ["Golos Text Variable", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
        display: ["Roboto Condensed Variable", "Arial Narrow", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      minHeight: { tap: "44px" },
      minWidth: { tap: "44px" },
      // Один малый радиус (6–8px), вложенный правильно: крупные «пузыри» rounded-2xl/3xl сведены к 8–10px
      borderRadius: { DEFAULT: "0.25rem", md: "0.375rem", lg: "0.5rem", xl: "0.5rem", "2xl": "0.5rem", "3xl": "0.625rem" },
      boxShadow: {
        // Тени только у всплывающего (меню, диалоги, тосты); карточки на странице — без тени
        card: "none",
        pop: "0 8px 32px rgb(var(--shadow) / var(--shadow-alpha))",
      },
      keyframes: {
        shimmer: { "0%": { backgroundPosition: "-200% 0" }, "100%": { backgroundPosition: "200% 0" } },
        "slide-up": { from: { transform: "translateY(100%)" }, to: { transform: "translateY(0)" } },
        "slide-in-right": { from: { transform: "translateX(100%)" }, to: { transform: "translateX(0)" } },
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
      },
      animation: {
        shimmer: "shimmer 1.6s linear infinite", "slide-up": "slide-up 0.22s ease-out",
        "slide-in-right": "slide-in-right 0.22s ease-out", "fade-in": "fade-in 0.15s ease-out",
      },
    },
  },
  plugins: [],
} satisfies Config;
