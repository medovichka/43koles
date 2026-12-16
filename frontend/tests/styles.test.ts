import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Регрессия стилей: правила, которые Tailwind не генерирует автоматически (псевдоклассы, @property, @container),
 * легко «выпадают» из итоговой сборки молча. Тест проверяет, что они описаны в исходнике и не обнуляют
 * нужные свойства. Сборку CSS проверяем отдельно: `npm run build` → dist/assets/*.css.
 */
const root = new URL("../src/", import.meta.url);
const css = readFileSync(new URL("shared/styles/index.css", root), "utf8");

test("высота липкой шапки объявлена один раз и используется для sticky-отступов", () => {
  assert.match(css, /--header-h:\s*4rem/);
  assert.match(css, /scroll-padding-top:\s*var\(--header-h\)/);   // якоря и фокус не уезжают под шапку
  assert.match(css, /scroll-margin-top:\s*var\(--header-h\)/);
});

test("таблица данных: липкая шапка столбцов внутри скроллера", () => {
  assert.match(css, /\.table-scroll\s*\{[^}]*max-block-size/);
  assert.match(css, /\.table-scroll thead th\s*\{[^}]*position:\s*sticky/);
  assert.match(css, /\.table-split\s*\{[^}]*border-collapse:\s*separate/);   // иначе границы «прилипают» к sticky-шапке
});

test("ошибки полей: :user-invalid и aria-invalid дают одну и ту же рамку", () => {
  const rule = /input:user-invalid[^{]*\{[^}]*border-color:\s*rgb\(var\(--danger\)\)/;
  assert.match(css, rule, "правило :user-invalid отсутствует — пустая форма останется без ошибок");
  assert.match(css, /\[aria-invalid="true"\][^{]*\{[^}]*border-color:\s*rgb\(var\(--danger\)\)/);
  assert.match(css, /textarea:user-invalid/);
  assert.match(css, /select\[aria-invalid="true"\]/);
});

test("горизонтальный fade: @property зарегистрированы, полосы маскируются отдельно", () => {
  assert.match(css, /@property --fade-start\s*\{[^}]*initial-value:\s*0px/);
  assert.match(css, /@property --fade-end\s*\{[^}]*initial-value:\s*0px/);
  assert.match(css, /\.fade-x\s*\{[^}]*no-clip subtract/);
  // анимация включается только при поддержке scroll-driven animations, иначе — видимая полоса прокрутки
  assert.match(css, /@supports \(animation-timeline: scroll\(self inline\)\)/);
});

test("лента: отложенный рендер карточек без скачков прокрутки", () => {
  assert.match(css, /\.feed > li\s*\{[^}]*content-visibility:\s*auto/);
  assert.match(css, /\.feed > li\s*\{[^}]*contain-intrinsic-size:\s*auto none auto \d+px/, "без contain-intrinsic-size карточка схлопнется до 0");
});

test("растянутая ссылка карточки: независимые кнопки остаются выше наложения", () => {
  assert.match(css, /\.event-card a\.card-link:focus-visible\s*\{\s*outline:\s*none/, "фокус рисуется на карточке");
  assert.match(css, /\.event-card:has\(a\.card-link:focus-visible\)/);
  assert.match(css, /\.event-card button\s*\{?[^}]*z-index:\s*1/s);
});

test("карточки ленты: поднимать z-index контейнера избранного нельзя (перехватит клики)", () => {
  const card = readFileSync(new URL("features/events-board/EventCardView.tsx", root), "utf8");
  // Обёртка кнопки статична: иначе absolute-кнопка позиционируется относительно неё и стоит в произвольной точке
  assert.doesNotMatch(card, /<div class="[^"]*\bz-\[\d+\]/);
  assert.match(card, /card-link/);
});

test("подписи ролей и статусов: каждый код API имеет русскую подпись", () => {
  const src = readFileSync(new URL("shared/ui/display.tsx", root), "utf8");
  for (const [name, codes] of [
    ["ROLE_LABEL", ["athlete", "organizer", "admin"]],
    ["EVENT_STATUS_LABEL", ["draft", "pending_review", "published", "rejected", "completed", "cancelled"]],
    ["REG_STATUS_LABEL", ["pending", "confirmed", "waitlist", "cancelled", "rejected"]],
  ] as const) {
    assert.match(src, new RegExp(`export const ${name}\\b`), `нет словаря ${name}`);
    for (const c of codes) assert.match(src, new RegExp(`\\b${c}:\\s*"`), `${name}: нет подписи для ${c}`);
  }
});

test("DateRange: подписи по-русски и пикеры не перевёрнуты", () => {
  const src = readFileSync(new URL("shared/ui/fields.tsx", root), "utf8");
  assert.match(src, /labelFrom \?\? "Дата от"/);
  assert.match(src, /labelTo \?\? "Дата до"/);
  // «от» ограничивается max (to), «до» — min (from)
  assert.match(src, /label=\{props\.labelFrom \?\? "Дата от"\}[^>]*max=\{props\.to\}/);
  assert.match(src, /label=\{props\.labelTo \?\? "Дата до"\}[^>]*min=\{props\.from\}/);
});
