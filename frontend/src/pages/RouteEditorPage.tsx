import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { useParams } from "@solidjs/router";
import { usePageTitle } from "../app/title";
import { useQueryClient } from "@tanstack/solid-query";
import { ApiError } from "../shared/api/client";
import { api, downloadAuthFile } from "../shared/api/session";
import { qk } from "../shared/api/keys";
import type { AcpOut, ElevationOut, GeoJsonRoute, GpxUploadOut, RouteOut, RoutingRouteOut } from "../shared/api/types";
import { latLngsToLonLats, lonLatsToLatLngs, type LatLng } from "../shared/lib/coords";
import { formatKm, formatMeters } from "../shared/lib/format";
import { ElevationChart } from "../features/elevation-chart/ElevationChart";
import { createMapController, type MapController } from "../features/map/MapController";
import { trackFromGeoJson } from "../features/map/layers";
import { History } from "../features/route-editor/history";
import {
  MAX_WAYPOINTS, POINT_KIND_LABEL, PROFILE_LABEL, addControlPoint, addWaypoint, canRoute, clearWaypoints, emptyState, loadDraft,
  moveWaypoint, removeControlPoint, removeWaypoint, reverseWaypoints, routeInputKey, saveDraft, setMode, setName, setProfile,
  straightLineTrack, toSaveBody, type EditorState, type PointKind, type RoutingProfile,
} from "../features/route-editor/model";
import { Button, ButtonLink } from "../shared/ui/button";
import { Icon } from "../shared/ui/icon";
import { Alert, Badge, Card, Chip } from "../shared/ui/display";
import { FileDropzone } from "../shared/ui/dropzone";
import { SelectField, TextField } from "../shared/ui/fields";
import { toast } from "../shared/ui/toast";

export default function RouteEditorPage() {
  const params = useParams<{ id: string }>();
  usePageTitle("Редактор маршрута");
  const qc = useQueryClient();

  const initial = loadDraft(localStorage, params.id) ?? emptyState("road");
  const history = new History<EditorState>(initial);
  const [state, setState] = createSignal<EditorState>(initial);
  const [depth, setDepth] = createSignal(0);
  const [tool, setTool] = createSignal<"waypoint" | PointKind>("waypoint");
  const [track, setTrack] = createSignal<LatLng[]>([]);
  const [distanceKm, setDistanceKm] = createSignal(0);
  const [elev, setElev] = createSignal<ElevationOut | null>(null);
  const [acp, setAcp] = createSignal<AcpOut | null>(null);
  const [routingBusy, setRoutingBusy] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [savedRoute, setSavedRoute] = createSignal<RouteOut | null>(null);
  const [savedBanner, setSavedBanner] = createSignal(false);
  const [savedDirty, setSavedDirty] = createSignal(false);   // с момента сохранения были правки
  const [valhallaDown, setValhallaDown] = createSignal(false);

  const commitState = (next: EditorState) => {
    if (history.push(next)) {
      setState(next);
      setDepth(history.undoDepth);
      saveDraft(localStorage, params.id, next);
      setSavedDirty(true);
    }
  };
  const undo = () => { const prev = history.undo(); if (prev) { setState(prev); setDepth(history.undoDepth); } };
  const redo = () => { const next = history.redo(); if (next) { setState(next); setDepth(history.undoDepth); } };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let ac: AbortController | undefined;
  let prevKey = "";

  createEffect(() => {
    const s = state();
    const key = routeInputKey(s);
    if (key === prevKey) return;
    prevKey = key;
    clearTimeout(timer);
    ac?.abort();

    if (!canRoute(s)) {
      setTrack(s.waypoints.map((w) => [w.lat, w.lon] as LatLng));
      setDistanceKm(0);
      setElev(null);
      return;
    }
    if (s.mode === "straight") {
      const st = straightLineTrack(s);
      setTrack(st.latlngs);
      setDistanceKm(st.distanceKm);
      setElev(null);
      return;
    }
    timer = setTimeout(() => {
      ac = new AbortController();
      setRoutingBusy(true);
      void (async () => {
        try {
          const res = await api.post<RoutingRouteOut>("/routing/route", {
            points: s.waypoints.map((w) => ({ lat: w.lat, lon: w.lon })),
            profile: s.profile,
          }, { signal: ac!.signal });
          setValhallaDown(false);
          setTrack(lonLatsToLatLngs(res.coordinates));
          setDistanceKm(res.distance_km);
          setElev(res.elevation ? { profile: res.elevation.profile, grades_100m: res.elevation.grades_100m ?? [], max_grade_pct: res.elevation.max_grade_pct, ascent_m: res.elevation.ascent_m, descent_m: res.elevation.descent_m, elevation_source: "valhalla" } : null);
        } catch (err) {
          if ((err as { name?: string })?.name === "AbortError") return;
          // 4xx (точка не у дороги — 422 no_route_near_point, route_out_of_bounds) — это не поломка
          // сервиса: показываем сообщение и оставляем режим «по дорогам», прямые линии не включаем.
          if (err instanceof ApiError && err.code !== "routing_unavailable" && err.status < 500) {
            toast.error(err.message);
            return;
          }
          setValhallaDown(true);
          // Сначала переключаем режим (иначе state().mode остаётся "road" и следующий клик снова шлёт запрос → 503),
          // затем синхронизируем prevKey, чтобы смена mode не запустила ещё один проход эффекта.
          const next = setMode(state(), "straight");
          prevKey = routeInputKey(next);
          if (history.push(next)) { setState(next); setDepth(history.undoDepth); saveDraft(localStorage, params.id, next); }
          const st = straightLineTrack(next);
          setTrack(st.latlngs);
          setDistanceKm(st.distanceKm);
          setElev(null);
          toast.info("Valhalla недоступна — редактор переключён на прямые линии");
        } finally {
          setRoutingBusy(false);
        }
      })();
    }, 400);
  });
  onCleanup(() => { clearTimeout(timer); ac?.abort(); });

  let mapEl!: HTMLDivElement;
  let disposed = false;
  const [mapCtrl, setMapCtrl] = createSignal<MapController | null>(null);
  onCleanup(() => {
    disposed = true;
    mapCtrl()?.destroy();
  });

  onMount(async () => {
    try {
      const c = await createMapController(mapEl, {
        onMapClick: ([lat, lon]) => {
          const cur = state();
          const t = tool();
          if (t === "waypoint") {
            const res = addWaypoint(cur, lat, lon);
            if (res.rejected === "limit") toast.error(`Максимум ${MAX_WAYPOINTS} опорных точек`);
            else if (!res.rejected) commitState(res.state);
          } else {
            const res = addControlPoint(cur, t, lat, lon);
            if (!res.rejected) commitState(res.state);
          }
        },
      });
      if (disposed) { c.destroy(); return; }
      setMapCtrl(c);
      // Контейнер меняет размер (сайдбар, поворот экрана): без этого canvas остаётся 0×0 и карта «пустая»
      const ro = new ResizeObserver(() => c.invalidateSize());
      ro.observe(mapEl);
      onCleanup(() => ro.disconnect());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось инициализировать карту (проверьте WebGL)");
    }
  });

  createEffect(() => {
    const c = mapCtrl();
    if (!c) return;
    const s = state();
    c.setEditorWaypoints(s.waypoints, (id, [lat, lon]) => commitState(moveWaypoint(state(), id, lat, lon)));
    c.setPois(s.points.map((p) => ({ id: p.id, lat: p.lat, lon: p.lon, kind: p.kind, name: p.name })));
    // fit: false — камера не должна прыгать при каждом клике/перетаскивании точки
    c.setTrack(track().length >= 2 ? track() : null, s.profile === "mtb" ? "mtb" : s.profile === "gravel" ? "gravel" : "road", { fit: false });
  });

  const computeAcp = async () => {
    const cps = state().points.filter((p) => p.kind === "checkpoint");
    if (!distanceKm() || !cps.length) return toast.info("Постройте трек и добавьте хотя бы один КП");
    try {
      const out = await api.post<AcpOut>("/routing/acp-windows", {
        total_km: distanceKm(),
        controls_km: cps.map((_, i) => Math.round(((i + 1) / cps.length) * distanceKm() * 10) / 10),
      });
      setAcp(out);
    } catch (err) { toast.error(err instanceof Error ? err.message : "Не удалось рассчитать окна ACP"); }
  };

  const uploadGpx = async (file: File) => {
    try {
      const form = new FormData(); form.append("file", file);
      const out = await api.request<GpxUploadOut>("POST", "/organizer/routes/gpx", { form });
      // Сразу показываем в редакторе геометрию и профиль высот загруженного маршрута
      const [geo, el] = await Promise.all([
        api.get<GeoJsonRoute>(`/routes/${out.id}/geojson`, { query: { detail: "full" } }),
        api.get<ElevationOut>(`/routes/${out.id}/elevation`),
      ]);
      const pts = trackFromGeoJson(geo);
      setTrack(pts);
      setDistanceKm(out.distance_km);
      setElev(el);
      mapCtrl()?.setTrack(pts, state().profile === "mtb" ? "mtb" : state().profile === "gravel" ? "gravel" : "road");
      setSavedRoute(out);
      setSavedDirty(false);
      setSavedBanner(true);
      void qc.invalidateQueries({ queryKey: qk.routes.mine });   // иначе новый маршрут не появлялся в «Дистанциях»
      toast.success(`GPX загружен: ${formatKm(out.distance_km, 1)}`);
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка загрузки GPX"); }
  };

  const save = async () => {
    if (track().length < 2) return toast.error("Поставьте минимум 2 точки на карте");
    setSaving(true);
    try {
      const body = toSaveBody(state(), latLngsToLonLats(track()), {
        previousRouteId: savedRoute()?.id,
        computeAcp: state().points.some((p) => p.kind === "checkpoint"),
      });
      const out = await api.post<RouteOut>("/organizer/routes", body);
      setSavedRoute(out);
      setSavedDirty(false);
      setSavedBanner(true);
      void qc.invalidateQueries({ queryKey: qk.routes.mine });
      // Первая опорная точка — старт события: применяется при сохранении, без отдельного шага
      const startOk = await applyStartPoint({ silent: true });
      toast.success(`Маршрут сохранён (${formatKm(out.distance_km, 1)}, набор ${formatMeters(out.ascent_m)})${startOk ? ", старт события — первая точка" : ""}`);
    } catch (err) { toast.error(err instanceof Error ? err.message : "Не удалось сохранить маршрут"); }
    finally { setSaving(false); }
  };

  /** Первая опорная точка маршрута — точка старта события на карте. */
  const applyStartPoint = async (opts: { silent?: boolean } = {}): Promise<boolean> => {
    const w = state().waypoints[0];
    if (!w || !params.id) return false;
    try {
      await api.patch(`/organizer/events/${params.id}`, { start_point: { lat: Number(w.lat.toFixed(6)), lon: Number(w.lon.toFixed(6)) } });
      void qc.invalidateQueries({ queryKey: qk.organizer.event(params.id) });
      void qc.invalidateQueries({ queryKey: qk.events.all });
      if (!opts.silent) toast.success("Точка старта события установлена по первой опорной точке");
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Не удалось сохранить точку старта");
      return false;
    }
  };

  const modeOptions = createMemo(() => [
    { value: "road" as const, label: "По дорогам" },
    { value: "straight" as const, label: "Прямые линии" },
  ]);

  return (
    <div class="flex h-[100dvh] flex-col bg-bg">
      <header class="flex flex-wrap items-center gap-2 border-b border-border/70 bg-surface/90 px-3 py-2 backdrop-blur-xl">
        <ButtonLink href={`/organizer/events/${params.id}`} variant="ghost" size="sm" icon="chevron-left" aria-label="Назад к событию"><span class="hidden sm:inline">К событию</span></ButtonLink>
        <TextField label="Название маршрута" hideLabel placeholder="Название маршрута" class="min-w-[180px] flex-1"
          value={state().name} onInput={(v) => { setState(setName(state(), v)); setSavedDirty(true); }} />
        <SelectField label="Профиль" hideLabel class="w-32" value={state().profile}
          onChange={(p) => commitState(setProfile(state(), p as RoutingProfile))}
          options={(Object.entries(PROFILE_LABEL) as Array<[RoutingProfile, string]>).map(([value, label]) => ({ value, label }))} />
        <SelectField label="Режим" hideLabel class="w-40" value={state().mode}
          onChange={(m) => { setValhallaDown(false); commitState(setMode(state(), m as "road" | "straight")); }} options={modeOptions()} />
        <Button size="sm" variant="secondary" icon="undo" disabled={!depth()} onClick={undo} aria-label="Отменить (Ctrl+Z)" title="Отменить (Ctrl+Z)"><span class="hidden xl:inline">Отменить</span></Button>
        <Button size="sm" variant="secondary" icon="redo" disabled={!history.canRedo} onClick={redo} aria-label="Повторить" title="Повторить"><span class="hidden xl:inline">Повторить</span></Button>
        <Button size="sm" variant="primary" icon="check" loading={saving()} onClick={() => void save()}
          class={savedRoute() && !savedDirty() ? "!bg-success !text-bg" : undefined}>
          {savedRoute() && !savedDirty() ? "Сохранено" : "Сохранить маршрут"}
        </Button>
      </header>

      {/* На телефоне карта первой, панель инструментов под ней (раньше панель выталкивала карту за экран) */}
      <div class="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[360px_1fr]">
        <aside class="scroll-thin order-2 flex max-h-[42dvh] flex-col gap-4 overflow-y-auto border-t border-border/70 bg-surface p-4 lg:order-1 lg:max-h-none lg:border-r lg:border-t-0">
          <Show when={valhallaDown()}><Alert tone="warning">Valhalla недоступна — активен режим прямых линий.</Alert></Show>
          <div class="flex flex-wrap gap-1.5" role="group" aria-label="Инструмент клика по карте">
            <Chip selected={tool() === "waypoint"} icon="map-pin" onToggle={() => setTool("waypoint")}>Опорная точка ({state().waypoints.length}/{MAX_WAYPOINTS})</Chip>
            <For each={(Object.entries(POINT_KIND_LABEL) as Array<[PointKind, string]>)}>
              {([k, lbl]) => <Chip selected={tool() === k} onToggle={() => setTool(k)}>+ {lbl}</Chip>}
            </For>
          </div>
          <div class="flex flex-wrap gap-2 text-sm">
            <Badge tone="accent">Длина: {formatKm(distanceKm(), 1)}</Badge>
            <Show when={elev()}><Badge>Набор: {formatMeters(elev()!.ascent_m)}</Badge></Show>
            <Show when={routingBusy()}><Badge tone="warning">Расчёт…</Badge></Show>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => commitState(reverseWaypoints(state()))} disabled={state().waypoints.length < 2}>Развернуть</Button>
            <Button size="sm" variant="ghost" onClick={() => commitState(clearWaypoints(state()))} disabled={!state().waypoints.length}>Очистить</Button>
            <Button size="sm" variant="secondary" onClick={() => void computeAcp()}>Окна ACP</Button>
          </div>

          <section class="flex flex-col gap-1.5">
            <h3 class="text-xs font-bold uppercase tracking-wide text-muted">Опорные точки</h3>
            <For each={state().waypoints}>
              {(w, i) => (
                <div class="flex items-center justify-between rounded-xl bg-surface-2 px-2.5 py-1 text-xs">
                  <span>#{i() + 1}: {w.lat.toFixed(4)}, {w.lon.toFixed(4)}</span>
                  <Button size="sm" variant="ghost" icon="x" aria-label={`Удалить опорную точку #${i() + 1}`} onClick={() => commitState(removeWaypoint(state(), w.id))} />
                </div>
              )}
            </For>
          </section>

          <section class="flex flex-col gap-1.5">
            <h3 class="text-xs font-bold uppercase tracking-wide text-muted">Точка старта события</h3>
            <Show when={state().waypoints[0]} fallback={<p class="text-xs text-muted">Поставьте первую опорную точку — она станет точкой старта события на карте.</p>}>
              {(w) => (
                <div class="flex flex-col gap-2 rounded-lg bg-surface-2 p-2 text-xs">
                  <span class="tabular-nums">Первая опорная точка: <b class="text-fg">{w().lat.toFixed(4)}, {w().lon.toFixed(4)}</b></span>
                  <span class="text-muted">Станет стартом события при сохранении маршрута.</span>
                  <Button size="sm" variant="ghost" icon="map-pin" disabled={!params.id} onClick={() => void applyStartPoint()}>Применить сейчас</Button>
                </div>
              )}
            </Show>
          </section>

          <section class="flex flex-col gap-1.5">
            <h3 class="text-xs font-bold uppercase tracking-wide text-muted">Контрольные точки / POI</h3>
            <For each={state().points}>
              {(p) => (
                <div class="flex items-center justify-between rounded-xl bg-surface-2 px-2.5 py-1 text-xs">
                  <span><b>{POINT_KIND_LABEL[p.kind]}</b>: {p.name}</span>
                  <Button size="sm" variant="ghost" icon="x" aria-label={`Удалить ${POINT_KIND_LABEL[p.kind]} ${p.name}`} onClick={() => commitState(removeControlPoint(state(), p.id))} />
                </div>
              )}
            </For>
          </section>

          <Show when={acp()}>
            {(a) => (
              <Card padded={false} class="p-3 text-xs">
                <p class="font-semibold">Класс бревета: {a().brevet_class_km ?? "—"} км</p>
                <For each={a().windows}>{(w) => <p>{formatKm(w.distance_km, 1)}: {w.open_label} — {w.close_label}</p>}</For>
              </Card>
            )}
          </Show>

          <FileDropzone accept=".gpx,application/gpx+xml" extensions={[".gpx"]} maxBytes={10 * 1024 * 1024}
            label="Или импортировать GPX" hint="До 10 МБ" onFile={uploadGpx} />
        </aside>

        <main class="relative order-1 flex min-h-0 flex-1 flex-col lg:order-2">
          <div ref={mapEl} class="min-h-[320px] flex-1" />
          <Show when={!state().waypoints.length}>
            <div class="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-3">
              <p class="flex items-center gap-2 rounded-full border border-border/70 bg-surface/95 px-4 py-2 text-sm font-semibold shadow-pop backdrop-blur">
                <Icon name="map-pin" size={16} class="text-accent" />Нажмите на карту — первая точка станет стартом
              </p>
            </div>
          </Show>
          <Show when={elev() && elev()!.profile.length > 1}>
            <div class="border-t border-border bg-surface p-2"><ElevationChart data={elev()!} height={150} /></div>
          </Show>
        </main>
      </div>

      {/* Плавающее уведомление о сохранении: по центру снизу, не занимает место в сайдбаре */}
      <Show when={savedBanner() && savedRoute()}>
        {(r) => (
          <div role="status" class="fixed bottom-4 left-1/2 z-50 flex w-[min(92vw,34rem)] -translate-x-1/2 flex-col gap-2 rounded-2xl border border-success/50 bg-surface p-4 shadow-card animate-slide-up">
            <div class="flex items-start justify-between gap-3">
              <div>
                <p class="font-semibold text-success">Маршрут сохранён</p>
                <p class="mt-0.5 text-xs text-muted">
                  ID: <code class="text-fg">{r().id}</code> · {formatKm(r().distance_km, 1)} · ↑{formatMeters(r().ascent_m)}. Привяжите во вкладке «Дистанции».
                </p>
              </div>
              <Button size="sm" variant="ghost" icon="x" aria-label="Скрыть уведомление о сохранении" onClick={() => setSavedBanner(false)} />
            </div>
            <div class="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" icon="download"
                onClick={() => void downloadAuthFile(r().gpx_url, `route-${r().id}.gpx`).catch((e) => toast.error(e instanceof Error ? e.message : "Ошибка скачивания"))}>
                Скачать GPX
              </Button>
              <ButtonLink size="sm" variant="primary" href={`/organizer/events/${params.id}?tab=distances`}>К дистанциям события</ButtonLink>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
}
