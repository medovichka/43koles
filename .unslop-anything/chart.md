# Chart

Stack: SolidJS 1.9 + TypeScript + Vite 6, Tailwind 3, Kobalte, TanStack Query, MapLibre GL, uPlot
Platforms: web (desktop + phone widths; dark default, light «На солнце»)
Visits: on

## Top tasks
1. Найти событие и записаться: лента + карта на `/` → карточка события `/events/:slug` → форма регистрации.
2. Организатору: вести событие в кабинете `/organizer`, собрать маршрут в редакторе.

## Users and context
Велосипедисты Кировской области на телефоне (лямка, перчатка, солнце) и на десктопе; организаторы за столом.

## Brand
- Color: тёмная тема по умолчанию (`--bg: 11 15 20`, sky-400 акцент), светлая тема «На солнце» с высоким контрастом; токены в `frontend/src/shared/styles/tokens.css` (контраст проверяется `tests/tokens.test.ts`).
- Type: системный sans (`font-sans`), без веб-шрифтов; `tabular-nums` для чисел.
- Keep: логотип-плитка с `bike` и слово «Колеса» в акценте (шапка); акцентная плитка иконки над заголовками auth-экранов.
- Style: none

## Accepted
- welcome-back: ложное срабатывание на JSDoc-комментарии `shared/lib/coords.ts` (не UI-копия), 2026-12-16.
- em-dash: длинное тире в русской прозе — типографика, а не slop; проверено в контексте, 2026-12-16.
- tracked-caps-label: `<thead>` таблиц и заголовки месяцев в ленте — семантические разделители, не декоративные лейблы, 2026-12-16.
- icon-tile: логотип в шапке и акцентная плитка над формой auth — бренд, 2026-12-16.
- status-dot: точка в легенде уклона в `ElevationChart` сопровождается текстовым `band().label` и не единственный сигнал, 2026-12-16.
- animate-layout: `transition-[width]` в `ProgressBar` с 300 ms — прогресс обязан анимироваться, `prefers-reduced-motion` глобально гасит переход, 2026-12-16.
- template-punctuation: стрелка `↗` у внешней ссылки на сообщество VK — нативный внешний-ссылочный знак, 2026-12-16.
- reduced-motion: глобальный `@media (prefers-reduced-motion: reduce)` в `shared/styles/index.css` уже гасит все `animate-*`; хит — повод проверить, не баг, 2026-12-16.

## Off limits
- Навигация, URL-схема, визуальная идентичность (палитра/логотип/тема) — без согласия владельца.
- Политика координат (`shared/lib/coords.ts`), доступ (access в памяти, HttpOnly refresh, CSRF).
