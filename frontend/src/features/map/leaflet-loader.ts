import type * as Leaflet from "leaflet";

export type LeafletNs = typeof Leaflet;
let promise: Promise<LeafletNs> | null = null;

/** Ленивая загрузка Leaflet + markercluster (чанк «map-engine» вне стартового бандла). Плагин ожидает глобальный window.L. */
export function loadLeaflet(): Promise<LeafletNs> {
  promise ??= (async () => {
    const mod = (await import("leaflet")) as unknown as { default?: LeafletNs } & LeafletNs;
    const L = (mod.default ?? mod) as LeafletNs;
    (window as unknown as { L: LeafletNs }).L = L;
    await import("leaflet.markercluster");
    await Promise.all([
      import("leaflet/dist/leaflet.css"),
      import("leaflet.markercluster/dist/MarkerCluster.css"),
      import("leaflet.markercluster/dist/MarkerCluster.Default.css"),
    ]);
    return L;
  })().catch((e) => { promise = null; throw e; });   // повторная попытка при сетевой ошибке
  return promise;
}
