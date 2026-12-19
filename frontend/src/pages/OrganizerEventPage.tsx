import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { A, useNavigate, useParams, useSearchParams } from "@solidjs/router";
import { createQuery, useQueryClient } from "@tanstack/solid-query";
import { usePageTitle } from "../app/title";
import { api, downloadAuthFile } from "../shared/api/session";
import { qk } from "../shared/api/keys";
import type {
  Collaborator, OrganizerEventOut, OrganizerRegistrationItem, Page, RegistrationMode, RegistrationStatus, ResultsPreviewOut, ResultsCommitOut, RouteListItem,
} from "../shared/api/types";
import { DEFAULT_TZ, formatDateTime, formatKm, formatRaceTime } from "../shared/lib/format";
import { ApiError } from "../shared/api/client";
import { announceFormErrors, focusById } from "../shared/lib/formFeedback";
import { DateTimeField } from "../features/organizer/DateTimeField";
import { BASIC_FIELD_ORDER, eventFormErrors, hasValue, isoToParts, parseRuDate, parseRuTime, serverErrors, toIso, type FormErrors } from "../features/organizer/event-form";
import { useDictionaries } from "../features/events-board/api";
import { STATUS_LABEL } from "../features/results/format";
import { Button, ButtonLink, IconButton } from "../shared/ui/button";
import { PageHeader, StatTile } from "../shared/ui/layout";
import { cn } from "../shared/ui/cn";
import { Alert, Badge, Card, Chip, COLLAB_ROLE_LABEL, EmptyState, ErrorState, EVENT_STATUS_LABEL, ProgressBar, REG_STATUS_LABEL, Skeleton, type Tone } from "../shared/ui/display";
import { FileDropzone } from "../shared/ui/dropzone";
import { Checkbox, FieldShell, SelectField, TextArea, TextField, errorProps, inputClass } from "../shared/ui/fields";
import { Icon } from "../shared/ui/icon";
import { Dialog, Tabs } from "../shared/ui/overlays";
import { DataTable, type Column } from "../shared/ui/table";
import { toast } from "../shared/ui/toast";

const STATUS_TONE: Record<OrganizerEventOut["status"], Tone> = {
  draft: "neutral", pending_review: "warning", published: "success", rejected: "danger", completed: "accent", cancelled: "danger",
};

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
  // Даты хранятся парой «дата» + «время» (настенное время в зоне события) — их собирает DateTimeField
  const [startDate, setStartDate] = createSignal("");
  const [startTime, setStartTime] = createSignal("");
  const [endDate, setEndDate] = createSignal("");
  const [endTime, setEndTime] = createSignal("");
  const [regMode, setRegMode] = createSignal<RegistrationMode>("auto");
  const [regOpensDate, setRegOpensDate] = createSignal("");
  const [regOpensTime, setRegOpensTime] = createSignal("");
  const [regDeadlineDate, setRegDeadlineDate] = createSignal("");
  const [regDeadlineTime, setRegDeadlineTime] = createSignal("");
  /** Ошибки по полям: клиентские (до отправки) и серверные — в одном месте */
  const [errors, setErrors] = createSignal<FormErrors>({});
  const [waitlist, setWaitlist] = createSignal(false);
  // Координаты старта не редактируются здесь: их задаёт редактор маршрута (опорная точка)
  const lat = () => evQuery.data?.start_point?.lat ?? null;
  const lon = () => evQuery.data?.start_point?.lon ?? null;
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
    const st = isoToParts(e.start_at, e.timezone);
    const en = isoToParts(e.end_at, e.timezone);
    const op = isoToParts(e.registration_opens_at, e.timezone);
    const dl = isoToParts(e.registration_deadline, e.timezone);
    setStartDate(st.date); setStartTime(st.time); setEndDate(en.date); setEndTime(en.time);
    setRegMode(e.registration_mode); setWaitlist(e.waitlist_enabled);
    setRegOpensDate(op.date); setRegOpensTime(op.time);
    setRegDeadlineDate(dl.date); setRegDeadlineTime(dl.time);
    setErrors({});
    setSpName(e.start_point_name ?? ""); setSpAddr(e.start_address ?? "");
    setExtUrl(e.external_url ?? ""); setFeeNote(e.fee_note ?? "");
    setDists(e.distances.length ? e.distances.map((d) => ({
      id: d.id, title: d.title, route_id: d.route_id ?? "", capacity: d.capacity?.toString() ?? "", time_limit_minutes: d.time_limit_minutes?.toString() ?? "",
    })) : [{ title: "Основная дистанция", route_id: "", capacity: "", time_limit_minutes: "" }]);
  });

  /** Зона события: у существующего — его собственная, у нового — зона региона по умолчанию. */
  const eventTz = () => evQuery.data?.timezone ?? DEFAULT_TZ;
  /** Дисциплину, формат и режим регистрации сервер принимает только в черновике или после отклонения. */
  const isEditableDictionaries = () => isNew() || evQuery.data?.status === "draft" || evQuery.data?.status === "rejected";

  /**
   * Сводка ошибок в порядке документа: [поле (для фокуса), подпись поля, сообщение].
   * Порядок задан BASIC_FIELD_ORDER — пользователь читает ошибки сверху вниз.
   */
  const FIELD_LABEL: Record<string, string> = {
    title: "Название", summary: "Анонс", start_date: "Старт", end_date: "Финиш", reg_opens: "Открытие регистрации",
    reg_deadline: "Дедлайн регистрации", start_point: "Точка старта", external_url: "Ссылка на регистрацию", description: "Описание",
  };
  const summaryErrors = () => {
    const e = errors();
    return BASIC_FIELD_ORDER.filter((f) => e[f]).map((f) => ({ field: f, label: FIELD_LABEL[f] ?? f, message: e[f]! }));
  };

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: qk.organizer.all });
    if (params.id) void qc.invalidateQueries({ queryKey: qk.organizer.event(params.id) });
    void qc.invalidateQueries({ queryKey: qk.events.all });
  };

  /** Итоговые значения формы для проверки и отправки. `checkPast` — только при отправке на модерацию. */
  const draft = (checkPast = false) => ({
    title: title(), summary: summary(), descriptionMd: descMd(), timezone: eventTz(), checkPast,
    start: { date: startDate(), time: startTime() }, end: { date: endDate(), time: endTime() },
    registrationMode: String(regMode()),
    regOpens: { date: regOpensDate(), time: regOpensTime() }, regDeadline: { date: regDeadlineDate(), time: regDeadlineTime() },
    startPoint: evQuery.data?.start_point ?? null, externalUrl: extUrl(),
  });
  type Draft = ReturnType<typeof draft>;

  /** Сообщения в порядке документа — по ним же идёт фокус и сводка. */
  const orderedMessages = (found: FormErrors) => BASIC_FIELD_ORDER.flatMap((f) => (found[f] ? [found[f]!] : []));
  const firstFieldId = (found: FormErrors) => {
    const first = BASIC_FIELD_ORDER.find((f) => found[f]);
    return first ? `event-field-${first}` : undefined;
  };

  /**
   * Проверка перед сохранением. Ошибки приходят в одно состояние, фокус уводится на первое
   * поле в порядке документа, ошибки озвучиваются одной речевой фразой — не тостом.
   */
  const validate = (d: Draft, opts: { focus?: boolean } = {}): boolean => {
    const found = eventFormErrors(d);
    setErrors(found);
    if (!Object.keys(found).length) return true;
    const messages = orderedMessages(found);
    if (opts.focus) queueMicrotask(() => focusById(firstFieldId(found)));
    announceFormErrors(messages);
    return false;
  };

  /** Правка поля снимает его ошибку сразу — ошибка живёт до исправления, а не до следующего сохранения. */
  const clearError = (key: string) => setErrors((e) => { const { [key]: _gone, ...rest } = e; return rest; });
  const pickDate = (setter: (v: string) => void, key: string) => (iso: string) => { setter(iso); clearError(key); };
  const pickTime = (setter: (v: string) => void, key: string) => (t: string) => { setter(t); clearError(key); };

  const saveBasic = async (ev: SubmitEvent) => {
    ev.preventDefault();
    const d = draft();
    if (!validate(d, { focus: true })) return;
    const tz = d.timezone;
    setSavingBasic(true);
    const payload: Record<string, unknown> = {
      title: d.title.trim(), summary: d.summary.trim() || null, description_md: d.descriptionMd,
      start_at: toIso(d.start.date, d.start.time, tz), end_at: toIso(d.end.date, d.end.time, tz),
      registration_opens_at: hasValue(d.regOpens) ? toIso(d.regOpens.date, d.regOpens.time, tz) : null,
      registration_deadline: hasValue(d.regDeadline) ? toIso(d.regDeadline.date, d.regDeadline.time, tz) : null,
      waitlist_enabled: waitlist(),
      start_point: d.startPoint, start_point_name: spName().trim() || null, start_address: spAddr().trim() || null,
      external_url: d.externalUrl.trim() || null, fee_note: feeNote().trim() || null,
    };
    if (isNew() || evQuery.data?.status === "draft" || evQuery.data?.status === "rejected") {
      payload.discipline_id = discId(); payload.format_id = fmtId(); payload.registration_mode = regMode();
    }
    try {
      if (isNew()) {
        const created = await api.post<OrganizerEventOut>("/organizer/events", { ...payload, timezone: tz });
        toast.success("Черновик создан");
        invalidateAll();
        nav(`/organizer/events/${created.id}`, { replace: true });
      } else {
        await api.patch<OrganizerEventOut>(`/organizer/events/${params.id}`, payload);
        toast.success("Изменения сохранены");
        invalidateAll();
      }
    } catch (err) {
      // Ошибки сервера — в те же поля, что и клиентские: «before_start» у end_at подсветит финиш
      if (err instanceof ApiError && err.errors.length) {
        const mapped = serverErrors(err.errors);
        setErrors((e) => ({ ...e, ...mapped }));
        queueMicrotask(() => focusById(firstFieldId(mapped)));
        announceFormErrors(orderedMessages(mapped));
        toast.error(err.message);
      } else {
        toast.error(err instanceof Error ? err.message : "Ошибка сохранения");
      }
    } finally { setSavingBasic(false); }
  };

  /** Шаг дистанций: ошибка одного поля не должна стопорить сохранение всего списка молча. */
  const distErrors = () => {
    const e: FormErrors = {};
    dists().forEach((d, i) => {
      if (!d.title.trim()) e[`d_${i}_title`] = "Укажите название дистанции";
      if (d.capacity.trim() && (!/^\d+$/.test(d.capacity.trim()) || Number(d.capacity) < 1)) e[`d_${i}_capacity`] = "Целое число от 1";
      if (d.time_limit_minutes.trim() && (!/^\d+$/.test(d.time_limit_minutes.trim()) || Number(d.time_limit_minutes) < 1)) e[`d_${i}_limit`] = "Минуты, целое число от 1";
    });
    return e;
  };

  const routesQ = createQuery(() => ({
    queryKey: qk.routes.mine, enabled: !isNew(),
    queryFn: ({ signal }) => api.get<Page<RouteListItem>>("/organizer/routes", { query: { limit: 100 }, signal }),
  }));

  const saveDists = async () => {
    if (!params.id) return;
    const found = distErrors();
    setErrors((e) => ({ ...e, ...found }));
    if (Object.keys(found).length) {
      const firstId = Object.keys(found)[0]!.replace(/_/g, "-");
      queueMicrotask(() => focusById(`event-dist-${firstId}`));
      announceFormErrors(Object.values(found));
      return;
    }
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
    // Шаг «Основное» проверяем до запроса: сервер вернёт `start_at`/`start_point`, но тостом без перехода
    // к полю — пользователь не поймёт, что исправить. Черновик может готовиться задним числом, поэтому
    // проверку «старт в прошлом» включаем именно здесь.
    if (!validate(draft(true), { focus: true })) {
      if (tab() !== "basic") setSp({ tab: "basic" }, { replace: true });
      toast.error("Событие не готово: исправьте отмеченные поля");
      return;
    }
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
    { key: "st", header: "Статус", cell: (r) => <Badge tone={r.status === "confirmed" ? "success" : r.status === "rejected" ? "danger" : "warning"}>{REG_STATUS_LABEL[r.status]}</Badge> },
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

  /** Пункты чек-листа публикации (те же условия, что проверяет сервер при submit, — плюс маршрут и описание как рекомендация) */
  const readiness = createMemo(() => {
    const e = evQuery.data;
    if (!e) return [];
    const tabHref = (t: string) => `/organizer/events/${e.id}?tab=${t}`;
    return [
      { label: "Название и дата старта в будущем", ok: !!e.title && !!e.start_at && new Date(e.start_at).getTime() > Date.now(), href: tabHref("basic") },
      { label: "Точка старта (первая точка маршрута)", ok: !!e.start_point, href: `/organizer/events/${e.id}/route` },
      { label: "Хотя бы одна дистанция", ok: e.distances.length > 0, href: tabHref("distances") },
      { label: "Маршрут у каждой дистанции", ok: e.distances.length > 0 && e.distances.every((d) => d.route_id), href: tabHref("distances") },
      { label: "Описание и регламент", ok: e.description_md.trim().length > 0, href: tabHref("basic") },
      { label: "Ссылка на внешнюю регистрацию", ok: e.registration_mode !== "external" || !!e.external_url, href: tabHref("basic") },
    ];
  });
  const readyCount = () => readiness().filter((r) => r.ok).length;
  /** Обязательные для отправки пункты; маршрут и описание — рекомендации, не блокируют */
  const readyAll = () => readiness().filter((_, i) => i !== 3 && i !== 4).every((r) => r.ok);

  return (
    <div class="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5 md:py-8">
      <Show when={!isNew() && evQuery.isError}><ErrorState error={evQuery.error} onRetry={() => void evQuery.refetch()} /></Show>
      <Show when={isNew() || evQuery.data} fallback={<Show when={!isNew()}><Skeleton lines={6} /></Show>}>
        <PageHeader crumbs={[{ href: "/organizer", label: "Кабинет организатора" }, { label: isNew() ? "Новое событие" : evQuery.data!.title }]}
          title={isNew() ? "Новое событие" : evQuery.data!.title}
          description={isNew() ? "Заполните основное и сохраните черновик — затем добавите маршрут, дистанции и отправите на модерацию." : undefined}
          eyebrow={<Show when={evQuery.data}>{(e) => <Badge tone={STATUS_TONE[e().status]}>{EVENT_STATUS_LABEL[e().status]}</Badge>}</Show>}
          actions={<Show when={evQuery.data}>
            {(e) => (<>
              <ButtonLink href={`/organizer/events/${e().id}/route`} variant="secondary" icon="map">Маршрут</ButtonLink>
              <Show when={e().status === "published"}><ButtonLink href={`/events/${e().slug}`} variant="secondary" icon="external">Страница события</ButtonLink></Show>
              <Show when={e().status === "published"}><Button variant="danger" onClick={() => setCancelOpen(true)}>Отменить</Button></Show>
            </>)}
          </Show>} />

        <Show when={evQuery.data?.rejection_reason && evQuery.data?.status === "rejected"}>
          <Alert tone="danger" title="Модератор вернул событие на доработку">{evQuery.data!.rejection_reason} Исправьте замечания и отправьте снова.</Alert>
        </Show>

        {/* Чек-лист публикации: что готово и чего не хватает, ДО нажатия «На модерацию» */}
        <Show when={evQuery.data && (evQuery.data.status === "draft" || evQuery.data.status === "rejected")}>
          <Card class="flex flex-col gap-4 md:flex-row md:items-center">
            <div class="min-w-0 flex-1">
              <h2 class="text-lg">Готовность к публикации</h2>
              <p class="mt-0.5 text-sm text-muted">{readyCount()} из {readiness().length} — {readyAll() ? "можно отправлять на модерацию" : "заполните оставшиеся пункты"}</p>
              <ProgressBar class="mt-3" value={readyCount()} max={readiness().length} label="Готовность события" tone={readyAll() ? "success" : "accent"} />
              <ul class="mt-4 grid gap-2 sm:grid-cols-2">
                <For each={readiness()}>
                  {(r) => (
                    <li class="flex items-center gap-2 text-sm">
                      <span class={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", r.ok ? "bg-success/15 text-success" : "bg-surface-2 text-muted")}><Icon name={r.ok ? "check" : "minus"} size={14} /></span>
                      <Show when={!r.ok && r.href} fallback={<span class={r.ok ? "text-fg" : "text-muted"}>{r.label}</span>}>
                        <A href={r.href!} class="font-semibold">{r.label}</A>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
            </div>
            <Button variant="primary" size="lg" icon="check" loading={submitBusy()} disabled={!readyAll()} onClick={() => void submitForReview()} class="md:self-center">На модерацию</Button>
          </Card>
        </Show>

        <Show when={evQuery.data && evQuery.data.status !== "draft" && evQuery.data.status !== "rejected"}>
          <div class="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
            <StatTile label="Подтверждено" icon="users" tone="success" value={String(evQuery.data!.counters.confirmed)} href="?tab=registrations" />
            <StatTile label="На рассмотрении" icon="clock" tone={evQuery.data!.counters.pending > 0 ? "warning" : "default"} value={String(evQuery.data!.counters.pending)} href="?tab=registrations" />
            <StatTile label="Лист ожидания" icon="list" value={String(evQuery.data!.counters.waitlist)} href="?tab=registrations" />
            <StatTile label="Старт" icon="calendar" value={formatDateTime(evQuery.data!.start_at, evQuery.data!.timezone).split(",")[0] ?? ""} />
          </div>
        </Show>

        <Tabs label="Разделы события" value={isNew() ? "basic" : tab()} onChange={(v) => setSp({ tab: v }, { replace: true })}
          items={[
            { value: "basic", label: "Основное", icon: "file-text" },
            { value: "distances", label: "Дистанции", icon: "map", hidden: isNew() },
            { value: "registrations", label: "Заявки", icon: "users", hidden: isNew(), count: evQuery.data ? evQuery.data.counters.pending + evQuery.data.counters.confirmed : undefined },
            { value: "results", label: "Результаты", icon: "trophy", hidden: isNew() },
            { value: "team", label: "Объявления и команда", icon: "bell", hidden: isNew() },
          ]}
          fallback={() => <Skeleton lines={6} />}
          panels={{
            basic: () => (
              <div class="grid gap-5 lg:grid-cols-[1fr_320px]">
                <Card>
                  <form class="flex flex-col gap-5" onSubmit={saveBasic} novalidate aria-describedby={summaryErrors().length ? "event-form-errors" : undefined}>
                    {/* Сводка ошибок: по ссылке — сразу к несложному полю, а не к первому по алфавиту */}
                    <Show when={summaryErrors().length}>
                      <div id="event-form-errors" class="rounded-xl border border-danger/50 bg-danger/10 p-3 text-sm">
                        <p class="flex items-center gap-2 font-semibold text-danger"><Icon name="alert" size={18} />Проверьте поля формы</p>
                        <ul class="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-fg">
                          <For each={summaryErrors()}>
                            {(e) => <li><button type="button" class="text-left underline decoration-danger/60 underline-offset-2 hover:decoration-danger" onClick={() => focusById(`event-field-${e.field}`)}>{e.label}: {e.message}</button></li>}
                          </For>
                        </ul>
                      </div>
                    </Show>

                    <FieldShell label="Название" required error={errors().title} hint="Для календаря и заголовка страницы события">
                      {(a) => <input id={a.id} class={inputClass} value={title()} maxLength={200} placeholder="Напр. Кубок Вятки — шоссейная гонка" {...errorProps(errors().title, a.errorId, a.hintId)} onInput={(e) => { setTitle(e.currentTarget.value); if (errors().title) clearError("title"); }} />}
                    </FieldShell>

                    <FieldShell label="Краткий анонс" error={errors().summary} hint="Одно-два предложения — показываются в ленте событий">
                      {(a) => <input id={a.id} class={inputClass} value={summary()} maxLength={500} {...errorProps(errors().summary, a.errorId, a.hintId)} onInput={(e) => { setSummary(e.currentTarget.value); if (errors().summary) clearError("summary"); }} />}
                    </FieldShell>

                    <div class="grid gap-4 sm:grid-cols-3">
                      <SelectField label="Дисциплина" value={discId()} onChange={setDiscId} options={(dict.data?.disciplines ?? []).map((d) => ({ value: d.code, label: d.title }))} disabled={!isEditableDictionaries()} hint={isEditableDictionaries() ? undefined : "Фиксируется после отправки на модерацию"} />
                      <SelectField label="Формат" value={fmtId()} onChange={setFmtId} options={(dict.data?.event_formats ?? []).map((f) => ({ value: f.code, label: f.title }))} disabled={!isEditableDictionaries()} />
                      <SelectField label="Регистрация" value={regMode()} onChange={(v) => setRegMode(v as RegistrationMode)} disabled={!isEditableDictionaries()} hint={regMode() === "external" ? "Нужна ссылка на площадку" : undefined}
                        options={[{ value: "auto", label: "Мгновенное подтверждение" }, { value: "manual", label: "По заявкам организатора" }, { value: "external", label: "На внешней площадке" }, { value: "open", label: "Свободный сбор" }]} />
                    </div>

                    <div class="grid gap-5 sm:grid-cols-2">
                      <div id="event-field-start_date">
                        <DateTimeField label="Старт" required timezone={eventTz()} date={startDate()} time={startTime()}
                          onDate={pickDate(setStartDate, "start_date")} onTime={pickTime(setStartTime, "start_time")}
                          dateError={errors().start_date} timeError={errors().start_time} hint={`Время по часовому поясу события (${eventTz() === DEFAULT_TZ ? "Киров / МСК" : eventTz()})`} />
                      </div>
                      <div id="event-field-end_date">
                        <DateTimeField label="Финиш" required timezone={eventTz()} date={endDate()} time={endTime()}
                          onDate={pickDate(setEndDate, "end_date")} onTime={pickTime(setEndTime, "end_time")}
                          dateError={errors().end_date} timeError={errors().end_time} />
                      </div>
                      <div id="event-field-reg_opens">
                        <DateTimeField label="Открытие регистрации" timezone={eventTz()} date={regOpensDate()} time={regOpensTime()}
                          onDate={pickDate(setRegOpensDate, "reg_opens")} onTime={pickTime(setRegOpensTime, "reg_opens_time")}
                          dateError={errors().reg_opens} timeError={errors().reg_opens_time} hint="Необязательно. Пусто — регистрация открыта сразу после публикации" />
                      </div>
                      <div id="event-field-reg_deadline">
                        <DateTimeField label="Дедлайн регистрации" timezone={eventTz()} date={regDeadlineDate()} time={regDeadlineTime()}
                          onDate={pickDate(setRegDeadlineDate, "reg_deadline")} onTime={pickTime(setRegDeadlineTime, "reg_deadline_time")}
                          dateError={errors().reg_deadline} timeError={errors().reg_deadline_time} hint="Необязательно. Должен быть раньше старта" />
                      </div>
                    </div>

                    <div class="grid gap-4 sm:grid-cols-2">
                      <div id="event-field-start_point" class="flex flex-col gap-2">
                        <span class="text-sm font-medium text-fg">Точка старта на карте</span>
                        <Show when={lat() !== null && lon() !== null} fallback={
                          <p class="text-xs text-muted">Координаты старта ещё не заданы — задайте первую опорную точку маршрута в редакторе. Без них событие нельзя отправить на модерацию.</p>
                        }>
                          <p class="text-xs text-muted">Координаты старта привязаны к первой опорной точке маршрута: <b class="tabular-nums text-fg">{lat()!.toFixed(4)}, {lon()!.toFixed(4)}</b>. Изменить — в <A href={`/organizer/events/${params.id}/route`} class="font-medium">редакторе маршрута</A>.</p>
                        </Show>
                        <Show when={errors().start_point}><p class="text-sm text-danger">{errors().start_point}</p></Show>
                      </div>
                      <div class="flex flex-col gap-4">
                        <TextField label="Название точки старта" value={spName()} onInput={setSpName} placeholder="Напр. Театральная площадь" />
                        <TextField label="Адрес старта" value={spAddr()} onInput={setSpAddr} autocomplete="street-address" placeholder="Напр. Киров, Театральная площадь, 1" />
                      </div>
                    </div>

                    <div class="grid gap-4 sm:grid-cols-2">
                      <TextField label="Ссылка на регистрацию на внешней площадке" type="url" inputmode="url" value={extUrl()} onInput={(v) => { setExtUrl(v); clearError("external_url"); }} error={errors().external_url} placeholder="https://" hint="Только для режима «На внешней площадке»" />
                      <TextField label="Взнос / примечание" value={feeNote()} onInput={setFeeNote} placeholder="Напр. 500 ₽ с участника" />
                    </div>
                    <Checkbox checked={waitlist()} onChange={setWaitlist} label="Включить лист ожидания при заполнении лимита" />
                    <div id="event-field-description">
                      <TextArea label="Регламент и описание" rows={10} value={descMd()} onInput={(v) => { setDescMd(v); clearError("description"); }} error={errors().description}
                        hint="Markdown: заголовки, списки, ссылки. Сервер очищает разметку перед публикацией" />
                    </div>
                    <div class="flex flex-wrap items-center gap-3">
                      <Button type="submit" size="lg" loading={savingBasic()} class="self-start">{isNew() ? "Создать черновик" : "Сохранить изменения"}</Button>
                      <Show when={!isNew() && (evQuery.data?.status === "draft" || evQuery.data?.status === "rejected")}><p class="text-sm text-muted">После сохранения событие можно отправить на модерацию.</p></Show>
                    </div>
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
                    <div class="grid gap-3 rounded-2xl border border-border/70 bg-bg/40 p-4 sm:grid-cols-5">
                      <div class="flex items-center justify-between sm:col-span-5">
                        <span class="text-sm font-bold">Дистанция {idx() + 1}</span>
                        <Show when={dists().length > 1}><IconButton icon="trash" label={`Удалить дистанцию ${idx() + 1}`} class="h-9 w-9 min-h-0 min-w-0 text-danger" onClick={() => setDists((xs) => xs.filter((_, i) => i !== idx()))} /></Show>
                      </div>
                      <TextField label="Название" class="sm:col-span-2" value={d.title} onInput={(v) => setDists((xs) => xs.map((x, i) => (i === idx() ? { ...x, title: v } : x)))} />
                      <SelectField label="Маршрут" value={d.route_id} options={routeOptions()} onChange={(v) => setDists((xs) => xs.map((x, i) => (i === idx() ? { ...x, route_id: v } : x)))} />
                      <TextField label="Лимит мест" type="number" value={d.capacity} onInput={(v) => setDists((xs) => xs.map((x, i) => (i === idx() ? { ...x, capacity: v } : x)))} />
                      <div class="flex items-end gap-2">
                        <TextField label="Лимит времени, мин" type="number" class="flex-1" value={d.time_limit_minutes} onInput={(v) => setDists((xs) => xs.map((x, i) => (i === idx() ? { ...x, time_limit_minutes: v } : x)))} />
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
                  <Button variant="secondary" size="sm" icon="download"
                    onClick={() => void downloadAuthFile(`/api/v1/organizer/events/${params.id}/registrations.csv`, `registrations-${params.id}.csv`).catch((e) => toast.error(e instanceof Error ? e.message : "Ошибка скачивания"))}>Экспорт CSV</Button>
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
                      <div class="flex items-center justify-between rounded-xl border border-border/70 px-3 py-2 text-sm">
                        <div><b>{c.name}</b> <span class="text-xs text-muted">({COLLAB_ROLE_LABEL[c.role]})</span></div>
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
