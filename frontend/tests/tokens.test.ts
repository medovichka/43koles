import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/shared/styles/tokens.css", import.meta.url), "utf8");

function block(selector: string): Record<string, [number, number, number]> {
  const start = css.indexOf(selector);
  assert.ok(start >= 0, `нет блока ${selector}`);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  const vars: Record<string, [number, number, number]> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(\d+)\s+(\d+)\s+(\d+)\s*;/g)) vars[m[1]!] = [Number(m[2]), Number(m[3]), Number(m[4])];
  return vars;
}

const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]: [number, number, number]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const contrast = (a: [number, number, number], b: [number, number, number]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const TEXT_PAIRS: Array<[string, string]> = [
  ["fg", "bg"], ["fg", "surface"], ["fg", "surface-2"], ["muted", "bg"], ["muted", "surface"], ["muted", "surface-2"],
  ["accent", "bg"], ["accent", "surface"], ["accent", "accent-soft"], ["accent-fg", "accent"], ["danger-fg", "danger"],
  ["danger", "bg"], ["danger", "surface"], ["success", "bg"], ["success", "surface"], ["warning", "bg"], ["warning", "surface"],
  ["disc-road", "bg"], ["disc-road", "surface"], ["disc-mtb", "bg"], ["disc-mtb", "surface"], ["disc-gravel", "bg"], ["disc-gravel", "surface"],
];

for (const [theme, selector] of [["тёмная", ':root,\n[data-theme="dark"]'], ["светлая «На солнце»", '[data-theme="light"]']] as const) {
  const t = block(selector);
  test(`токены ${theme}: текст ≥ 4.5:1 (WCAG AA)`, () => {
    for (const [fg, bg] of TEXT_PAIRS) {
      assert.ok(t[fg] && t[bg], `нет токена ${fg}/${bg}`);
      const c = contrast(t[fg]!, t[bg]!);
      assert.ok(c >= 4.5, `${theme}: ${fg} на ${bg} = ${c.toFixed(2)} < 4.5`);
    }
  });
  test(`токены ${theme}: границы интерактивных элементов ≥ 3:1 (WCAG 1.4.11)`, () => {
    for (const bg of ["bg", "surface"]) assert.ok(contrast(t["border-strong"]!, t[bg]!) >= 3, `${theme}: border-strong на ${bg}`);
  });
}

test("светлая тема контрастнее тёмной для основного текста (режим «На солнце»)", () => {
  const dark = block(':root,\n[data-theme="dark"]'), light = block('[data-theme="light"]');
  assert.ok(contrast(light.fg!, light.bg!) >= 15 && contrast(dark.fg!, dark.bg!) >= 12);
});
