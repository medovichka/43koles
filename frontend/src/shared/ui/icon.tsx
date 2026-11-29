import type { Component, JSX } from "solid-js";
import { For, splitProps } from "solid-js";

const c = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const CLOUD = "M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z";

/** Набор inline-SVG (24×24, stroke) — без внешних зависимостей. Несколько контуров разделяются «|». */
export const ICONS = {
  menu: "M4 6h16|M4 12h16|M4 18h16",
  x: "M18 6 6 18|M6 6l12 12",
  check: "M20 6 9 17l-5-5",
  plus: "M12 5v14|M5 12h14",
  minus: "M5 12h14",
  "chevron-down": "m6 9 6 6 6-6",
  "chevron-up": "m18 15-6-6-6 6",
  "chevron-left": "m15 18-6-6 6-6",
  "chevron-right": "m9 18 6-6-6-6",
  search: `${c(11, 11, 8)}|m21 21-4.3-4.3`,
  filter: "M22 3H2l8 9.46V19l4 2v-8.54L22 3z",
  sliders: "M4 21v-7|M4 10V3|M12 21v-9|M12 8V3|M20 21v-5|M20 12V3|M1 14h6|M9 8h6|M17 16h6",
  calendar: "M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z|M16 2v4|M8 2v4|M3 10h18",
  "map-pin": `M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z|${c(12, 10, 3)}`,
  map: "M1 6v16l7-4 8 4 7-4V2l-7 4-8-4-7 4z|M8 2v16|M16 6v16",
  list: "M8 6h13|M8 12h13|M8 18h13|M3 6h.01|M3 12h.01|M3 18h.01",
  clock: `${c(12, 12, 10)}|M12 6v6l4 2`,
  users: `M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2|${c(9, 7, 4)}|M23 21v-2a4 4 0 0 0-3-3.87|M16 3.13a4 4 0 0 1 0 7.75`,
  user: `M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2|${c(12, 7, 4)}`,
  heart: "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z",
  star: "m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4|M7 10l5 5 5-5|M12 15V3",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4|M17 8l-5-5-5 5|M12 3v12",
  share: "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8|M16 6l-4-4-4 4|M12 2v13",
  sun: `${c(12, 12, 4)}|M12 2v2|M12 20v2|M4.93 4.93l1.41 1.41|M17.66 17.66l1.41 1.41|M2 12h2|M20 12h2|M6.34 17.66l-1.41 1.41|M19.07 4.93l-1.41 1.41`,
  moon: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z",
  alert: "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z|M12 9v4|M12 17h.01",
  info: `${c(12, 12, 10)}|M12 16v-4|M12 8h.01`,
  "check-circle": `M22 11.08V12a10 10 0 1 1-5.93-9.14|M22 4 12 14.01l-3-3`,
  "x-circle": `${c(12, 12, 10)}|m15 9-6 6|m9 9 6 6`,
  trash: "M3 6h18|M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6|M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  edit: "M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z",
  undo: "M3 7v6h6|M3 13a9 9 0 1 0 3-7.7L3 8",
  redo: "M21 7v6h-6|M21 13a9 9 0 1 1-3-7.7L21 8",
  external: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6|M15 3h6v6|M10 14 21 3",
  mountain: "m8 3 4 8 5-5 5 15H2L8 3z",
  road: "M4 19 8 5|M20 19 16 5|M12 6v2|M12 11v2|M12 16v2",
  layers: "m12 2 10 5-10 5L2 7l10-5z|M2 17l10 5 10-5|M2 12l10 5 10-5",
  bike: `${c(5.5, 17.5, 3.5)}|${c(18.5, 17.5, 3.5)}|M12 17.5V14l-3-3 4-3 2 3h2|${c(15, 5, 1)}`,
  "log-out": "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4|M16 17l5-5-5-5|M21 12H9",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  wind: "M9.59 4.59A2 2 0 1 1 11 8H2|M12.59 19.41A2 2 0 1 0 14 16H2|M17.73 7.73A2.5 2.5 0 1 1 19.5 12H2",
  cloud: CLOUD,
  "cloud-rain": `M16 13h2a4 4 0 0 0 0-8h-1.26A6 6 0 1 0 6 13h2|M8 19v2|M8 13v2|M16 19v2|M16 13v2|M12 21v2|M12 15v2`,
  snowflake: "M12 2v20|M2 12h20|M5 5l14 14|M19 5 5 19",
  zap: "M13 2 3 14h9l-1 8 10-12h-9l1-8z",
  fog: "M3 8h18|M3 12h14|M3 16h18",
  flag: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z|M4 22v-7",
  trophy: "M6 9H4.5a2.5 2.5 0 0 1 0-5H6|M18 9h1.5a2.5 2.5 0 0 0 0-5H18|M4 22h16|M10 14.66V17c0 .55-.47.98-1.97 1.5C7.85 18.75 7 20.24 7 22|M14 14.66V17c0 .55.47.98 1.97 1.5 1.18.25 2.03 1.74 2.03 3.5|M18 2H6v7a6 6 0 0 0 12 0V2z",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z|m22 6-10 7L2 6",
  lock: "M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z|M7 11V7a5 5 0 0 1 10 0v4",
  eye: `M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z|${c(12, 12, 3)}`,
  "file-text": "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z|M14 2v6h6|M16 13H8|M16 17H8|M10 9H8",
  bell: "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9|M13.73 21a2 2 0 0 1-3.46 0",
  refresh: "M23 4v6h-6|M1 20v-6h6|M3.51 9a9 9 0 0 1 14.85-3.36L23 10|M1 14l4.64 4.36A9 9 0 0 0 20.49 15",
  crosshair: `${c(12, 12, 10)}|M22 12h-4|M6 12H2|M12 6V2|M12 22v-4`,
  "arrow-right": "M5 12h14|m12 5 7 7-7 7",
  droplet: "M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z",
  coffee: "M18 8h1a4 4 0 0 1 0 8h-1|M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z|M6 1v3|M10 1v3|M14 1v3",
  grip: "M9 5h.01|M9 12h.01|M9 19h.01|M15 5h.01|M15 12h.01|M15 19h.01",
} as const;

export type IconName = keyof typeof ICONS;

export interface IconProps extends Omit<JSX.SvgSVGAttributes<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
  /** Подпись для скринридера; если не задана — иконка декоративна (aria-hidden) */
  label?: string;
}

export const Icon: Component<IconProps> = (props) => {
  const [local, rest] = splitProps(props, ["name", "size", "label", "class"]);
  const paths = () => ICONS[local.name].split("|");
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={local.size ?? 20} height={local.size ?? 20} fill="none"
      stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
      class={`inline-block shrink-0 ${local.class ?? ""}`} role={local.label ? "img" : undefined} aria-label={local.label}
      aria-hidden={local.label ? undefined : "true"} {...rest}
    >
      <For each={paths()}>{(d) => <path d={d} />}</For>
    </svg>
  );
};

/** Ключ иконки погоды (WeatherBadge.icon) → иконка */
export const WEATHER_ICON: Record<string, IconName> = {
  clear: "sun", partly_cloudy: "cloud", cloudy: "cloud", fog: "fog", drizzle: "cloud-rain", rain: "cloud-rain",
  showers: "cloud-rain", snow: "snowflake", thunder: "zap",
};

/** SVG-строка иконки (для Leaflet divIcon): содержимое статично, пользовательские данные сюда не попадают. */
export function iconSvgString(name: IconName, size = 18): string {
  const body = ICONS[name].split("|").map((d) => `<path d="${d}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
