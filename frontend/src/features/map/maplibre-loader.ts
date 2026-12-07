import type * as MapLibreGL from "maplibre-gl";

export type MapLibreNs = typeof MapLibreGL;
let promise: Promise<MapLibreNs> | null = null;

/**
 * Ленивая загрузка MapLibre GL (чанк «map-engine» вне стартового бандла).
 *
 * Замена Leaflet: MapLibre GL рендерит тайлы через WebGL — это использует GPU
 * (на сервере GTX 750 подходит; драйвер должен быть WebGL-совместимым). Никаких
 * внешних атрибуций Leaflet и никаких публичных OSM-тайлов.
 *
 * CSS подключается здесь же, чтобы компонент-обёртка ничего не знал про движок.
 * При сетевой ошибке сбрасываем промис — повторный монтирование попробует снова.
 */
export function loadMapLibre(): Promise<MapLibreNs> {
  promise ??= (async () => {
    const mod = (await import("maplibre-gl")) as unknown as { default?: MapLibreNs } & MapLibreNs;
    const L = (mod.default ?? mod) as MapLibreNs;
    await import("maplibre-gl/dist/maplibre-gl.css");
    return L;
  })().catch((e) => {
    promise = null;
    throw e;
  });
  return promise;
}
