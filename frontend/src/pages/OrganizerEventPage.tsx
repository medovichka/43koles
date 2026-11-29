import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { useNavigate, useParams, useSearchParams } from "@solidjs/router";
import { createQuery, useQueryClient } from "@tanstack/solid-query";
import { usePageTitle } from "../app/title";
import { api } from "../shared/api/session";
import { qk } from "../shared/api/keys";
import type {
  Collaborator, OrganizerEventOut, OrganizerRegistrationItem, Page, RegistrationMode, RegistrationStatus, ResultsPreviewOut, ResultsCommitOut, RouteListItem,
} from "../shared/api/types";
import { DEFAULT_TZ, formatDateTime, formatKm, formatRaceTime, utcToZonedInput, zonedInputToUtcIso } from "../shared/lib/format";
import { useDictionaries } from "../features/events-board/api";
import { STATUS_LABEL } from "../features/results/format";
import { Button, ButtonLink } from "../shared/ui/button";
import { Badge, Card, Chip, EmptyState, ErrorState, Skeleton } from "../shared/ui/display";
import { FileDropzone } from "../shared/ui/dropzone";
import { Checkbox, SelectField, TextArea, TextField } from "../shared/ui/fields";
import { Dialog, Tabs } from "../shared/ui/overlays";
import { DataTable, type Column } from "../shared/ui/table";
import { toast } from "../shared/ui/toast";

interface DistRow { id?: string; title: string; route_id: string; capacity: string; time_limit_minutes: string }

export default function OrganizerEventPage() {
  const params = useParams<{ id?: string }>();
  const isNew = () => !params.id;
  const nav = useNavigate();
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const tab = () => (Array.isArray(sp.tab) ? sp.tab[0] : sp.tab) ?? "basic";
  const dict = useDictionaries();

  const evQuery = createQuery(() => ({
    queryKey: qk.organizer.event(params.id ?? ""),
    enabled: !isNew(),
    queryFn: ({ signal }) => api.get<OrganizerEventOut>(`/organizer/events/${params.id}`, { signal }),
  }));
  usePageTitle(() => (isNew() ? "Новое событие" : evQuery.data?.title ?? "Управление событием"));

  const [title, setTitle] = createSignal("");
  const [summary, setSummary] = createSignal("");
  const [descMd, setDescMd] = createSignal("");
  const [discId, setDiscId] = createSignal("road");
  const [fmtId, setFmtId] = createSignal("race");
  const [startAt, setStartAt] = createSignal("");
  const [endAt, setEndAt] = createSignal("");
  const [regMode, setRegMode] = createSignal<RegistrationMode>("auto");
  const [regOpens, setRegOpens] = createSignal("");
  const [regDeadline, setRegDeadline] = createSignal("");
  const [waitlist, setWaitlist] = createSignal(false);
  const [lat, setLat] = createSignal("58.60");
  const [lon, setLon] = createSignal("49.66");
  const [spName, setSpName] = createSignal("");
  const [spAddr, setSpAddr] = createSignal("");
  const [extUrl, setExtUrl] = createSignal("");
  const [feeNote, setFeeNote] = createSignal("");
  const [savingBasic, setSavingBasic] = createSignal(false);

  const [dists, setDists] = createSignal<DistRow[]>([{ title: "Основная дистанция", route_id: "", capacity: "", time_limit_minutes: "" }]);
  const [savingDists, setSavingDists] = createSignal(false);

  createEffect(() => {
    const e = evQuery.data;
    if (!e) return;
    setTitle(e.title); setSummary(e.summary ?? ""); setDescMd(e.description_md);
    setDiscId(e.discipline.code); setFmtId(e.format.code);
    setStartAt(utcToZonedInput(e.start_at, e.timezone)); setEndAt(utcToZonedInput(e.end_at, e.timezone));
    setRegMode(e.registration_mode); setRegOpens(utcToZonedInput(e.registration_opens_at, e.timezone));
    setRegDeadline(utcToZonedInput(e.registration_deadline, e.timezone)); setWaitlist(e.waitlist_enabled);
    if (e.start_point) { setLat(String(e.start_point.lat)); setLon(String(e.start_point.lon)); }
    setSpName(e.start_point_name ?? ""); setSpAddr(e.start_address ?? "");
    setExtUrl(e.external_url ?? ""); setFeeNote(e.fee_note ?? "");
    setDists(e.distances.length ? e.distances.map((d) => ({
      id: d.id, title: d.title, route_id: d.route_id ?? "", capacity: d.capacity?.toString() ?? "", time_limit_minutes: d.time_limit_minutes?.toString() ?? "",
    })) : [{ title: "Основная дистанция", route_id: "", capacity: "", time_limit_minutes: "" }]);
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: qk.organizer.all });
    if (params.id) void qc.invalidateQueries({ queryKey: qk.organizer.event(params.id) });
    void qc.invalidateQueries({ queryKey: qk.events.all });
  };

  const saveBasic = async (ev: SubmitEvent) => {
    ev.preventDefault();
    const sIso = zonedInputToUtcIso(startAt(), DEFAULT_TZ);
    const eIso = zonedInputToUtcIso(endAt(), DEFAULT_TZ);
    if (!sIso || !eIso) return toast.error("Укажите дату старта и окончания");
    setSavingBasic(true);
    const latN = Number(lat()), lonN = Number(lon());
    const startPoint = Number.isFinite(latN) && Number.isFinite(lonN) ? { lat: latN, lon: lonN } : null;
    const payload: Record<string, unknown> = {
      title: title(), summary: summary() || null, description_md: descMd(),
      start_at: sIso, end_at: eIso, registration_opens_at: zonedInputToUtcIso(regOpens(), DEFAULT_TZ),
      registration_deadline: zonedInputToUtcIso(regDeadline(), DEFAULT_TZ), waitlist_enabled: waitlist(),
      start_point: startPoint, start_point_name: spName() || null, start_address: spAddr() || null,
      external_url: extUrl() || null, fee_note: feeNote() || null,
    };
    if (isNew() || evQuery.data?.status === "draft" || evQuery.data?.status === "rejected") {
      payload.discipline_id = discId(); payload.format_id = fmtId(); payload.registration_mode = regMode();
    }
    try {
      if (isNew()) {
        const created = await api.post<OrganizerEventOut>("/organizer/events", { ...payload, timezone: DEFAULT_TZ });
        toast.success("Черновик создан");
        invalidateAll();
        nav(`/organizer/events/${created.id}`, { replace: true });
      } else {
        await api.patch<OrganizerEventOut>(`/organizer/events/${params.id}`, payload);
        toast.success("Изменения сохранены");
        invalidateAll();
      }
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка сохранения"); }
    finally { setSavingBasic(false); }
  };

  const routesQ = createQuery(() => ({
    queryKey: qk.routes.mine, enabled: !isNew(),
    queryFn: ({ signal }) => api.get<Page<RouteListItem>>("/organizer/routes", { query: { limit: 100 }, signal }),
  }));

  const saveDists = async () => {
    if (!params.id) return;
    setSavingDists(true);
    try {
      const body = dists().map((d) => ({
        ...(d.id ? { id: d.id } : {}),
        title: d.title.trim(),
        route_id: d.route_id || null,
        capacity: d.capacity.trim() ? Number(d.capacity) : null,
        time_limit_minutes: d.time_limit_minutes.trim() ? Number(d.time_limit_minutes) : null,
      }));
      await api.put(`/organizer/events/${params.id}/distances`, body);
      toast.success("Дистанции сохранены");
      invalidateAll();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка сохранения дистанций"); }
    finally { setSavingDists(false); }
  };

  const [coverBusy, setCoverBusy] = createSignal(false);
  const uploadCover = async (file: File) => {
    if (!params.id) return;
    setCoverBusy(true);
    try {
      const form = new FormData(); form.append("file", file);
      await api.request("PUT", `/organizer/events/${params.id}/cover`, { form });
      toast.success("Обложка загружена");
      invalidateAll();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Не удалось загрузить обложку"); }
    finally { setCoverBusy(false); }
  };

  const [submitBusy, setSubmitBusy] = createSignal(false);
  const submitForReview = async () => {
    if (!params.id) return;
    setSubmitBusy(true);
    try { await api.post(`/organizer/events/${params.id}/submit`); toast.success("Отправлено на модерацию"); invalidateAll(); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Не готово к отправке"); }
    finally { setSubmitBusy(false); }
  };

  const [cancelOpen, setCancelOpen] = createSignal(false);
  const [cancelReason, setCancelReason] = createSignal("");
  const cancelEvent = async () => {
    if (!params.id || cancelReason().trim().length < 5) return toast.error("Укажите причину (минимум 5 символов)");
    try {
      await api.post(`/organizer/events/${params.id}/cancel`, { reason: cancelReason().trim() });
      toast.success("Событие отменено"); setCancelOpen(false); invalidateAll();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Не удалось отменить"); }
  };

  const [regStatus, setRegStatus] = createSignal<RegistrationStatus | null>(null);
  const regsQ = createQuery(() => ({
    queryKey: qk.organizer.registrations(params.id ?? "", regStatus(), null),
    enabled: !isNew() && tab() === "registrations",
    queryFn: ({ signal }) => api.get<Page<OrganizerRegistrationItem>>(`/organizer/events/${params.id}/registrations`, { query: { status: regStatus() ?? undefined, limit: 100 }, signal }),
  }));
  const patchReg = async (id: string, body: { status?: "confirmed" | "rejected"; bib_number?: number | null }) => {
    try {
      await api.patch(`/organizer/registrations/${id}`, body);
      toast.success("Заявка обновлена");
      void qc.invalidateQueries({ queryKey: qk.organizer.registrations(params.id ?? "", regStatus(), null) });
      invalidateAll();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Не удалось обновить заявку"); }
  };

  const [preview, setPreview] = createSignal<ResultsPreviewOut | null>(null);
  const [resBusy, setResBusy] = createSignal(false);
  const [markDns, setMarkDns] = createSignal(false);
  const uploadResultsCsv = async (file: File) => {
    if (!params.id) return;
    setResBusy(true);
    try {
      const form = new FormData(); form.append("file", file);
      setPreview(await api.request<ResultsPreviewOut>("POST", `/organizer/events/${params.id}/results/preview`, { form }));
      toast.info("Файл разобран — проверьте сопоставление перед публикацией");
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка разбора CSV"); }
    finally { setResBusy(false); }
  };
  const commitResults = async (kind: "preliminary" | "final") => {
    const p = preview();
    if (!params.id || !p) return;
    setResBusy(true);
    try {
      const res = await api.post<ResultsCommitOut>(`/organizer/events/${params.id}/results/commit`, {
        preview_id: p.preview_id, kind, overrides: [], mark_missing_as_dns: markDns(),
      });
      toast.success(`Опубликовано результатов: ${res.results_count} (сопоставлено ${res.matched_count})`);
      setPreview(null); invalidateAll();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка публикации"); }
    finally { setResBusy(false); }
  };
  const resetResults = async () => {
    if (!params.id) return;
    try { await api.delete(`/organizer/events/${params.id}/results`); toast.success("Предварительные результаты сброшены"); invalidateAll(); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Не удалось сбросить"); }
  };

  const [annTitle, setAnnTitle] = createSignal("");
  const [annBody, setAnnBody] = createSignal("");
  const [annPinned, setAnnPinned] = createSignal(false);
  const postAnn = async (e: SubmitEvent) => {
    e.preventDefault();
    if (!params.id) return;
    try {
      await api.post(`/organizer/events/${params.id}/announcements`, { title: annTitle(), body_md: annBody(), pinned: annPinned() });
      setAnnTitle(""); setAnnBody(""); setAnnPinned(false);
      toast.success("Объявление опубликовано"); invalidateAll();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка публикации объявления"); }
  };

  const collabQ = createQuery(() => ({
    queryKey: qk.organizer.collaborators(params.id ?? ""),
    enabled: !isNew() && tab() === "team",
    queryFn: ({ signal }) => api.get<Collaborator[]>(`/organizer/events/${params.id}/collaborators`, { signal }),
  }));
  const [collabEmail, setCollabEmail] = createSignal("");
  const [collabRole, setCollabRole] = createSignal<"co_organizer" | "timer">("co_organizer");
  const addCollab = async (e: SubmitEvent) => {
    e.preventDefault();
    if (!params.id) return;
    try {
      await api.put(`/organizer/events/${params.id}/collaborators`, { email: collabEmail().trim(), role: collabRole() });
      setCollabEmail(""); toast.success("Участник добавлен");
      void qc.invalidateQueries({ queryKey: qk.organizer.collaborators(params.id) });
    } catch (err) { toast.error(err instanceof Error ? err.message : "Не удалось добавить"); }
  };

  const regCols: Column<OrganizerRegistrationItem>[] = [
    { key: "user", header: "Участник", cell: (r) => <div><b>{r.user.last_name} {r.user.first_name}</b><p class="text-xs text-muted">{r.user.email}</p></div> },
    { key: "dist", header: "Дистанция", cell: (r) => r.distance_title },
    { key: "bib", header: "№", cell: (r) => (
      <input type="number" class="w-20 rounded-lg border border-border-strong bg-surface px-2 py-1 text-sm" value={r.bib_number ?? ""}
        onBlur={(e) => { const v = e.currentTarget.value.trim(); const n = v ? Number(v) : null; if (n !== r.bib_number) void patchReg(r.id, { bib_number: n }); }} />
    ) },
    { key: "st", header: "Статус", cell: (r) => <Badge tone={r.status === "confirmed" ? "success" : r.status === "rejected" ? "danger" : "warning"}>{r.status}</Badge> },
    { key: "act", header: "Действия", align: "right", cell: (r) => (
      <div class="flex justify-end gap-1">
        <Show when={r.status === "pending" || r.status === "waitlist"}><Button size="sm" variant="secondary" onClick={() => void patchReg(r.id, { status: "confirmed" })}>Подтв.</Button></Show>
        <Show when={r.status !== "rejected" && r.status !== "cancelled"}><Button size="sm" variant="ghost" onClick={() => void patchReg(r.id, { status: "rejected" })}>Откл.</Button></Show>
      </div>
    ) },
  ];

  const routeOptions = createMemo(() => [
    { value: "", label: "Без маршрута" },
    ...(routesQ.data?.items ?? []).map((r) => ({ value: r.id, label: `${r.name} (${formatKm(r.distance_km, 1)})` })),
  ]);

  return (
    <div class="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6">
      <Show when={!isNew() && evQuery.isError}><ErrorState error={evQuery.error} onRetry={() => void evQuery.refetch()} /></Show>
      <Show when={isNew() || evQuery.data} fallback={<Show when={!isNew()}><Skeleton lines={6} /></Show>}>
        <header class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1>{isNew() ? "Новое событие" : evQuery.data!.title}</h1>
            <Show when={evQuery.data}>
              {(e) => (
                <div class="mt-1 flex flex-wrap items-center gap-2">
                  <Badge>{e().status}</Badge>
                  <Show when={e().rejection_reason}><Badge tone="danger">Отклонено: {e().rejection_reason}</Badge></Show>
                </div>
              )}
            </Show>
          </div>
          <Show when={evQuery.data}>
            {(e) => (
              <div class="flex flex-wrap gap-2">
                <ButtonLink href={`/organizer/events/${e().id}/route`} variant="secondary" icon="map">Редактор маршрута</ButtonLink>
                <Show when={e().status === "published"}><ButtonLink href={`/events/${e().slug}`} variant="secondary" icon="external">Открыть страницу</ButtonLink></Show>
                <Show when={e().status === "draft" || e().status === "rejected"}><Button variant="primary" icon="check" loading={submitBusy()} onClick={() => void submitForReview()}>На модерацию</Button></Show>
                <Show when={e().status === "published"}><Button variant="danger" onClick={() => setCancelOpen(true)}>Отменить событие</Button></Show>
              </div>
            )}
          </Show>
        </header>

        <Tabs label="Разделы события" value={isNew() ? "basic" : tab()} onChange={(v) => setSp({ tab: v }, { replace: true })}
          items={[
            { value: "basic", label: "Основное", icon: "file-text" },
            { value: "distances", label: "Дистанции", icon: "map", hidden: isNew() },
            { value: "registrations", label: "Заявки", icon: "users", hidden: isNew(), count: evQuery.data ? evQuery.data.counters.pending + evQuery.data.counters.confirmed : undefined },
            { value: "results", label: "Результаты", icon: "trophy", hidden: isNew() },
            { value: "team", label: "Объявления и команда", icon: "bell", hidden: isNew() },
          ]}
          panels={{
            basic: () => (
              <div class="grid gap-5 lg:grid-cols-[1fr_320px]">
                <Card>
                  <form class="flex flex-col gap-4" onSubmit={saveBasic} novalidate>
                    <TextField label="Название" required value={title()} onInput={setTitle} />
                    <TextField label="Краткий анонс" value={summary()} onInput={setSummary} maxLength={500} />
                    <div class="grid gap-4 sm:grid-cols-3">
                      <SelectField label="Дисциплина" value={discId()} onChange={setDiscId} options={(dict.data?.disciplines ?? []).map((d) => ({ value: d.code, label: d.title }))} />
                      <SelectField label="Формат" value={fmtId()} onChange={setFmtId} options={(dict.data?.event_formats ?? []).map((f) => ({ value: f.code, label: f.title }))} />
                      <SelectField label="Регистрация" value={regMode()} onChange={(v) => setRegMode(v as RegistrationMode)}
                        options={[{ value: "auto", label: "Авто (auto)" }, { value: "manual", label: "По заявкам (manual)" }, { value: "external", label: "Внешняя (external)" }, { value: "open", label: "Свободный сбор (open)" }]} />
                    </div>
                    <div class="grid gap-4 sm:grid-cols-2">
                      <TextField label="Старт (МСК)" type="datetime-local" required value={startAt()} onInput={setStartAt} />
                      <TextField label="Финиш (МСК)" type="datetime-local" required value={endAt()} onInput={setEndAt} />
                      <TextField label="Открытие регистрации" type="datetime-local" value={regOpens()} onInput={setRegOpens} />
                      <TextField label="Дедлайн регистрации" type="datetime-local" value={regDeadline()} onInput={setRegDeadline} />
                    </div>
                    <div class="grid gap-4 sm:grid-cols-2">
                      <TextField label="Широта старта (lat)" value={lat()} onInput={setLat} />
                      <TextField label="Долгота старта (lon)" value={lon()} onInput={setLon} />
                      <TextField label="Точка старта" value={spName()} onInput={setSpName} placeholder="Напр. Театральная площадь" />
                      <TextField label="Адрес старта" value={spAddr()} onInput={setSpAddr} />
                    </div>
                    <div class="grid gap-4 sm:grid-cols-2">
                      <TextField label="Ссылка на внешнюю регистрацию" value={extUrl()} onInput={setExtUrl} />
                      <TextField label="Взнос / примечание" value={feeNote()} onInput={setFeeNote} />
                    </div>
                    <Checkbox checked={waitlist()} onChange={setWaitlist} label="Включить лист ожидания при заполнении лимита" />
                    <TextArea label="Регламент и описание (Markdown)" rows={8} value={descMd()} onInput={setDescMd} />
                    <Button type="submit" loading={savingBasic()} class="self-start">{isNew() ? "Создать черновик" : "Сохранить"}</Button>
                  </form>
                </Card>
                <Show when={!isNew() && evQuery.data}>
                  <Card class="flex h-fit flex-col gap-3">
                    <h3>Обложка (1600×900 WebP)</h3>
                    <Show when={evQuery.data!.cover_url}><img src={evQuery.data!.cover_url!} alt="" class="aspect-video w-full rounded-xl object-cover" /></Show>
                    <FileDropzone accept="image/jpeg,image/png,image/webp" extensions={[".jpg", ".jpeg", ".png", ".webp"]} maxBytes={5 * 1024 * 1024}
                      label="Загрузить обложку" hint="JPEG, PNG или WebP до 5 МБ" busy={coverBusy()} onFile={uploadCover} />
                  </Card>
                </Show>
              </div>
            ),
            distances: () => (
              <Card class="flex flex-col gap-4">
                <For each={dists()}>
                  {(d, idx) => (
                    <div class="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-5">
                      <TextField label="Название" class="sm:col-span-2" value={d.title} onInput={(v) => setDists((xs) => xs.map((x, i) => (i === idx() ? { ...x, title: v } : x)))} />
                      <SelectField label="Маршрут" value={d.route_id} options={routeOptions()} onChange={(v) => setDists((xs) => xs.map((x, i) => (i === idx() ? { ...x, route_id: v } : x)))} />
                      <TextField label="Лимит мест" type="number" value={d.capacity} onInput={(v) => setDists((xs) => xs.map((x, i) => (i === idx() ? { ...x, capacity: v } : x)))} />
                      <div class="flex items-end gap-2">
                        <TextField label="Лимит (мин)" type="number" class="flex-1" value={d.time_limit_minutes} onInput={(v) => setDists((xs) => xs.map((x, i) => (i === idx() ? { ...x, time_limit_minutes: v } : x)))} />
                        <Show when={dists().length > 1}><Button size="sm" variant="ghost" icon="trash" onClick={() => setDists((xs) => xs.filter((_, i) => i !== idx()))}>Удал.</Button></Show>
                      </div>
                    </div>
                  )}
                </For>
                <div class="flex flex-wrap gap-2">
                  <Button variant="secondary" icon="plus" onClick={() => setDists((xs) => [...xs, { title: "", route_id: "", capacity: "", time_limit_minutes: "" }])}>Добавить дистанцию</Button>
                  <Button variant="primary" loading={savingDists()} onClick={() => void saveDists()}>Сохранить дистанции</Button>
                </div>
              </Card>
            ),
            registrations: () => (
              <div class="flex flex-col gap-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap gap-2">
                    <Chip selected={regStatus() === null} onToggle={() => setRegStatus(null)}>Все</Chip>
                    <Chip selected={regStatus() === "pending"} onToggle={() => setRegStatus("pending")}>На рассмотрении</Chip>
                    <Chip selected={regStatus() === "confirmed"} onToggle={() => setRegStatus("confirmed")}>Подтверждённые</Chip>
                    <Chip selected={regStatus() === "waitlist"} onToggle={() => setRegStatus("waitlist")}>Лист ожидания</Chip>
                  </div>
                  <ButtonLink href={`/api/v1/organizer/events/${params.id}/registrations.csv`} external variant="secondary" size="sm" icon="download">Экспорт CSV</ButtonLink>
                </div>
                <Show when={!regsQ.isPending} fallback={<Skeleton lines={5} />}>
                  <DataTable caption="Заявки участников" rows={regsQ.data?.items ?? []} rowKey={(r) => r.id} columns={regCols}
                    empty={<EmptyState icon="users" title="Заявок нет" />} />
                </Show>
              </div>
            ),
            results: () => (
              <div class="flex flex-col gap-4">
                <Card class="flex flex-col gap-3">
                  <h3>Загрузка протокола хронометража (CSV)</h3>
                  <FileDropzone accept=".csv,text/csv" extensions={[".csv"]} maxBytes={5 * 1024 * 1024} label="Перетащите CSV-протокол"
                    hint="UTF-8 или Windows-1251; колонки ФИО / № / время / дистанция" busy={resBusy()} onFile={uploadResultsCsv} />
                  <Show when={evQuery.data?.protocol_status === "preliminary"}>
                    <Button variant="ghost" size="sm" class="self-start" onClick={() => void resetResults()}>Сбросить предварительные результаты</Button>
                  </Show>
                </Card>
                <Show when={preview()}>
                  {(p) => (
                    <Card class="flex flex-col gap-4">
                      <div class="flex flex-wrap items-center gap-2">
                        <Badge tone="accent">Строк: {p().summary.total}</Badge>
                        <Badge tone="success">Сопоставлено: {p().summary.matched}</Badge>
                        <Badge tone="warning">Не сопоставлено: {p().summary.unmatched}</Badge>
                        <Show when={p().summary.with_errors > 0}><Badge tone="danger">Ошибок: {p().summary.with_errors}</Badge></Show>
                      </div>
                      <DataTable caption="Предпросмотр результатов" rows={p().rows} rowKey={(r) => String(r.row)} dense columns={[
                        { key: "row", header: "#", cell: (r) => r.row },
                        { key: "bib", header: "№", cell: (r) => (r.bib ?? "—") as string },
                        { key: "name", header: "В файле", cell: (r) => r.name },
                        { key: "match", header: "Заявка", cell: (r) => (r.matched ? `${r.matched.name} (${r.matched.method})` : "—") },
                        { key: "st", header: "Статус", cell: (r) => STATUS_LABEL[r.status] },
                        { key: "t", header: "Время", align: "right", cell: (r) => formatRaceTime(r.finish_time_ms) },
                        { key: "err", header: "Замечания", cell: (r) => <span class="text-xs text-danger">{[...r.errors, ...r.warnings].join("; ") || "—"}</span> },
                      ]} />
                      <Checkbox checked={markDns()} onChange={setMarkDns} label="Отметить подтверждённых участников без строки в файле как DNS" />
                      <div class="flex flex-wrap gap-2">
                        <Button variant="secondary" loading={resBusy()} onClick={() => void commitResults("preliminary")}>Опубликовать предварительные</Button>
                        <Button variant="primary" loading={resBusy()} onClick={() => void commitResults("final")}>Опубликовать финальный протокол</Button>
                      </div>
                    </Card>
                  )}
                </Show>
              </div>
            ),
            team: () => (
              <div class="grid gap-5 lg:grid-cols-2">
                <Card class="flex flex-col gap-3">
                  <h3>Новое объявление участникам</h3>
                  <form class="flex flex-col gap-3" onSubmit={postAnn}>
                    <TextField label="Заголовок" required value={annTitle()} onInput={setAnnTitle} />
                    <TextArea label="Текст (Markdown)" required rows={4} value={annBody()} onInput={setAnnBody} />
                    <Checkbox checked={annPinned()} onChange={setAnnPinned} label="Закрепить сверху" />
                    <Button type="submit" class="self-start">Опубликовать</Button>
                  </form>
                </Card>
                <Card class="flex flex-col gap-3">
                  <h3>Команда события</h3>
                  <form class="flex flex-wrap items-end gap-2" onSubmit={addCollab}>
                    <TextField label="E-mail коллеги" type="email" required class="min-w-[200px] flex-1" value={collabEmail()} onInput={setCollabEmail} />
                    <SelectField label="Роль" value={collabRole()} onChange={(v) => setCollabRole(v as "co_organizer" | "timer")}
                      options={[{ value: "co_organizer", label: "Соорганизатор" }, { value: "timer", label: "Судья / хронометрист" }]} />
                    <Button type="submit">Добавить</Button>
                  </form>
                  <For each={collabQ.data ?? []}>
                    {(c) => (
                      <div class="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-sm">
                        <div><b>{c.name}</b> <span class="text-xs text-muted">({c.role})</span></div>
                        <Button size="sm" variant="ghost" icon="trash" onClick={() => void (async () => {
                          await api.delete(`/organizer/events/${params.id}/collaborators/${c.user_id}`);
                          void qc.invalidateQueries({ queryKey: qk.organizer.collaborators(params.id ?? "") });
                        })()}>Убрать</Button>
                      </div>
                    )}
                  </For>
                </Card>
              </div>
            ),
          }} />
      </Show>

      <Dialog open={cancelOpen()} onOpenChange={setCancelOpen} title="Отменить событие?" size="sm"
        footer={<><Button variant="ghost" onClick={() => setCancelOpen(false)}>Назад</Button><Button variant="danger" onClick={() => void cancelEvent()}>Отменить событие</Button></>}>
        <TextArea label="Причина отмены (будет отправлена участникам)" required value={cancelReason()} onInput={setCancelReason} />
      </Dialog>
    </div>
  );
}
