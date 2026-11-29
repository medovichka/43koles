/** Состояние и операции редактора маршрута: опорные точки (≤ 25), КП/POI, режимы, черновик. Все функции — иммутабельные. */
import { straightTrack } from "../../shared/lib/geo.ts";

export const MAX_WAYPOINTS = 25;
export type EditorMode = "road" | "straight";
export type RoutingProfile = "road" | "gravel" | "mtb" | "urban" | "pedestrian";
export type PointKind = "checkpoint" | "feed" | "water" | "danger" | "poi";

export const POINT_KIND_LABEL: Record<PointKind, string> = {
  checkpoint: "КП", feed: "Питание", water: "Вода", danger: "Опасный участок", poi: "Точка интереса",
};
export const PROFILE_LABEL: Record<RoutingProfile, string> = { road: "Шоссе", gravel: "Гравий", mtb: "МТБ", urban: "Город", pedestrian: "Пеший" };

export interface Waypoint { id: string; lat: number; lon: number }
export interface ControlPoint { id: string; kind: PointKind; name: string; lat: number; lon: number }
export interface EditorState {
  name: string;
  mode: EditorMode;
  profile: RoutingProfile;
  waypoints: Waypoint[];
  points: ControlPoint[];
}

let counter = 0;
export const uid = (): string => (globalThis.crypto?.randomUUID?.() ?? `id-${Date.now().toString(36)}-${(counter++).toString(36)}`);

export const emptyState = (profile: RoutingProfile = "road"): EditorState => ({ name: "", mode: "road", profile, waypoints: [], points: [] });

export type OpResult = { state: EditorState; rejected?: "limit" | "invalid" };
const ok = (state: EditorState): OpResult => ({ state });

const validCoord = (lat: number, lon: number) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

export function addWaypoint(s: EditorState, lat: number, lon: number, index?: number): OpResult {
  if (!validCoord(lat, lon)) return { state: s, rejected: "invalid" };
  if (s.waypoints.length >= MAX_WAYPOINTS) return { state: s, rejected: "limit" };
  const wp: Waypoint = { id: uid(), lat, lon };
  const at = index === undefined ? s.waypoints.length : Math.max(0, Math.min(index, s.waypoints.length));
  return ok({ ...s, waypoints: [...s.waypoints.slice(0, at), wp, ...s.waypoints.slice(at)] });
}

export function moveWaypoint(s: EditorState, id: string, lat: number, lon: number): EditorState {
  if (!validCoord(lat, lon) || !s.waypoints.some((w) => w.id === id)) return s;
  return { ...s, waypoints: s.waypoints.map((w) => (w.id === id ? { ...w, lat, lon } : w)) };
}

export function removeWaypoint(s: EditorState, id: string): EditorState {
  return s.waypoints.some((w) => w.id === id) ? { ...s, waypoints: s.waypoints.filter((w) => w.id !== id) } : s;
}

export const reverseWaypoints = (s: EditorState): EditorState => (s.waypoints.length < 2 ? s : { ...s, waypoints: [...s.waypoints].reverse() });
export const clearWaypoints = (s: EditorState): EditorState => (s.waypoints.length ? { ...s, waypoints: [] } : s);
export const setMode = (s: EditorState, mode: EditorMode): EditorState => (s.mode === mode ? s : { ...s, mode });
export const setProfile = (s: EditorState, profile: RoutingProfile): EditorState => (s.profile === profile ? s : { ...s, profile });
export const setName = (s: EditorState, name: string): EditorState => (s.name === name ? s : { ...s, name });

export function nextPointName(s: EditorState, kind: PointKind): string {
  const n = s.points.filter((p) => p.kind === kind).length + 1;
  return `${POINT_KIND_LABEL[kind]} ${n}`;
}

export function addControlPoint(s: EditorState, kind: PointKind, lat: number, lon: number, name?: string): OpResult {
  if (!validCoord(lat, lon)) return { state: s, rejected: "invalid" };
  const point: ControlPoint = { id: uid(), kind, name: (name ?? nextPointName(s, kind)).slice(0, 200), lat, lon };
  return ok({ ...s, points: [...s.points, point] });
}

export function updateControlPoint(s: EditorState, id: string, patch: Partial<Omit<ControlPoint, "id">>): EditorState {
  if (!s.points.some((p) => p.id === id)) return s;
  return {
    ...s,
    points: s.points.map((p) => (p.id === id ? { ...p, ...patch, name: (patch.name ?? p.name).slice(0, 200) } : p)),
  };
}

export const removeControlPoint = (s: EditorState, id: string): EditorState =>
  s.points.some((p) => p.id === id) ? { ...s, points: s.points.filter((p) => p.id !== id) } : s;

export const canRoute = (s: EditorState): boolean => s.waypoints.length >= 2;

/** Ключ входных данных расчёта маршрута: меняется только при изменении точек/профиля/режима (не имени и не КП). */
export function routeInputKey(s: EditorState): string {
  return JSON.stringify([s.mode, s.profile, s.waypoints.map((w) => [Number(w.lat.toFixed(6)), Number(w.lon.toFixed(6))])]);
}

/** Трек в режиме прямых линий (клиентский fallback и при недоступности Valhalla). */
export const straightLineTrack = (s: EditorState) => straightTrack(s.waypoints.map((w) => [w.lat, w.lon] as const));

// ───────────────────────────── черновик в localStorage ─────────────────────────────
export const draftKey = (eventId: string): string => `kolesa.route-draft.${eventId}`;

export const serializeDraft = (s: EditorState): string => JSON.stringify({ v: 1, savedAt: Date.now(), state: s });

export function parseDraft(json: string | null): EditorState | null {
  if (!json) return null;
  try {
    const raw = JSON.parse(json) as { v?: number; state?: Partial<EditorState> };
    const st = raw?.state;
    if (raw?.v !== 1 || !st || typeof st !== "object") return null;
    const profiles: RoutingProfile[] = ["road", "gravel", "mtb", "urban", "pedestrian"];
    const kinds: PointKind[] = ["checkpoint", "feed", "water", "danger", "poi"];
    const waypoints = (Array.isArray(st.waypoints) ? st.waypoints : [])
      .filter((w): w is Waypoint => !!w && typeof w.id === "string" && validCoord(Number(w.lat), Number(w.lon)))
      .slice(0, MAX_WAYPOINTS);
    const points = (Array.isArray(st.points) ? st.points : [])
      .filter((p): p is ControlPoint => !!p && typeof p.id === "string" && kinds.includes(p.kind) && validCoord(Number(p.lat), Number(p.lon)))
      .map((p) => ({ ...p, name: String(p.name ?? "").slice(0, 200) }))
      .slice(0, 300);
    return {
      name: typeof st.name === "string" ? st.name.slice(0, 200) : "",
      mode: st.mode === "straight" ? "straight" : "road",
      profile: profiles.includes(st.profile as RoutingProfile) ? (st.profile as RoutingProfile) : "road",
      waypoints, points,
    };
  } catch {
    return null;
  }
}

export function saveDraft(storage: Pick<Storage, "setItem">, eventId: string, s: EditorState): boolean {
  try {
    storage.setItem(draftKey(eventId), serializeDraft(s));
    return true;
  } catch {
    return false; // квота/приватный режим — редактор продолжает работать без автосохранения
  }
}

export function loadDraft(storage: Pick<Storage, "getItem">, eventId: string): EditorState | null {
  try {
    return parseDraft(storage.getItem(draftKey(eventId)));
  } catch {
    return null;
  }
}

// ───────────────────────────── тело POST /organizer/routes ─────────────────────────────
export interface RouteSaveBody {
  name: string;
  source: "valhalla" | "manual";
  coordinates: Array<[number, number]>;
  routing_profile: { profile: RoutingProfile; mode: EditorMode };
  waypoints: Array<{ lat: number; lon: number }>;
  points: Array<{ kind: PointKind; name: string; lat: number; lon: number }>;
  previous_route_id?: string;
  compute_acp: boolean;
  compute_surface?: boolean;
}

export function toSaveBody(s: EditorState, trackLonLat: ReadonlyArray<readonly [number, number]>,
                           opts: { previousRouteId?: string | null; computeAcp?: boolean; computeSurface?: boolean } = {}): RouteSaveBody {
  return {
    name: s.name.trim() || "Маршрут без названия",
    source: s.mode === "road" ? "valhalla" : "manual",
    coordinates: trackLonLat.map(([lon, lat]) => [Number(lon.toFixed(6)), Number(lat.toFixed(6))]),
    routing_profile: { profile: s.profile, mode: s.mode },
    waypoints: s.waypoints.map((w) => ({ lat: w.lat, lon: w.lon })),
    points: s.points.map((p) => ({ kind: p.kind, name: p.name, lat: p.lat, lon: p.lon })),
    ...(opts.previousRouteId ? { previous_route_id: opts.previousRouteId } : {}),
    compute_acp: !!opts.computeAcp,
    ...(opts.computeSurface !== undefined ? { compute_surface: opts.computeSurface } : {}),
  };
}
