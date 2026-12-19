import { For, Show, createSignal } from "solid-js";
import { A, useSearchParams } from "@solidjs/router";
import { createQuery, keepPreviousData, useQueryClient } from "@tanstack/solid-query";
import { usePageTitle } from "../app/title";
import { api } from "../shared/api/session";
import { qk } from "../shared/api/keys";
import type {
  AdminUserOut, AuditLogOut, OrganizerApplicationAdminOut, OrganizerEventListItem, Page,
} from "../shared/api/types";

/** Роли, назначаемые из веб-интерфейса: администраторов создают только через CLI (cli.py create-admin). */
type AssignableRole = "athlete" | "organizer";
import { dateLeafParts, formatDateTime } from "../shared/lib/format";
import { DateLeaf, PageHeader, StatTile } from "../shared/ui/layout";

const REJECT_REASONS = [
  "Не указана точка старта или маршрут",
  "Нет регламента и условий участия",
  "Некорректные дата или время",
  "Дубликат уже опубликованного события",
];
import { Button, ButtonLink } from "../shared/ui/button";
import { Badge, Card, Chip, DisciplineBadge, EmptyState, ErrorState, ROLE_LABEL, Skeleton } from "../shared/ui/display";
import { SelectField, TextArea, TextField } from "../shared/ui/fields";
import { Dialog, Tabs } from "../shared/ui/overlays";
import { DataTable, type Column } from "../shared/ui/table";
import { toast } from "../shared/ui/toast";

export default function AdminPage() {
  usePageTitle("Панель модерации");
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const tab = () => (Array.isArray(sp.tab) ? sp.tab[0] : sp.tab) ?? "events";

  const [rejectTarget, setRejectTarget] = createSignal<{ kind: "event" | "app"; id: string; title: string } | null>(null);
  const [reason, setReason] = createSignal("");

  const eventsQ = createQuery(() => ({
    // Очередь и заявки грузятся всегда: их счётчики видны на вкладках и в шапке, а не только внутри вкладки
    queryKey: qk.admin.queue,
    queryFn: ({ signal }) => api.get<Page<OrganizerEventListItem>>("/admin/events", { query: { status: "pending_review", limit: 50 }, signal }),
  }));
  const appsQ = createQuery(() => ({
    queryKey: qk.admin.applications("pending"),
    queryFn: ({ signal }) => api.get<Page<OrganizerApplicationAdminOut>>("/admin/organizer-applications", { query: { status: "pending", limit: 50 }, signal }),
  }));
  const [userSearch, setUserSearch] = createSignal("");
  const usersQ = createQuery(() => ({
    queryKey: qk.admin.users(userSearch()), enabled: tab() === "users",
    queryFn: ({ signal }) => api.get<Page<AdminUserOut>>("/admin/users", { query: { q: userSearch() || undefined, limit: 50 }, signal }),
    placeholderData: keepPreviousData,   // ввод в поиске не сбрасывает таблицу в скелетон
  }));
  const [auditAction, setAuditAction] = createSignal("");
  const auditQ = createQuery(() => ({
    queryKey: qk.admin.audit(auditAction()), enabled: tab() === "audit",
    queryFn: ({ signal }) => api.get<Page<AuditLogOut>>("/admin/audit-log", { query: { action: auditAction() || undefined, limit: 50 }, signal }),
    placeholderData: keepPreviousData,
  }));

  const approveEvent = async (id: string) => {
    try {
      await api.post(`/admin/events/${id}/approve`);
      toast.success("Событие опубликовано");
      void qc.invalidateQueries({ queryKey: qk.admin.all });
      void qc.invalidateQueries({ queryKey: qk.events.all });   // статус события изменился — сбросить ленту/карту
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка одобрения"); }
  };

  const approveApp = async (id: string) => {
    try {
      await api.post(`/admin/organizer-applications/${id}/approve`);
      toast.success("Заявка одобрена, роль организатора выдана");
      void qc.invalidateQueries({ queryKey: qk.admin.all });
      void qc.invalidateQueries({ queryKey: qk.events.all });   // статус события изменился — сбросить ленту/карту
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка одобрения"); }
  };

  const confirmReject = async (e: SubmitEvent) => {
    e.preventDefault();
    const t = rejectTarget();
    if (!t || reason().trim().length < 3) return toast.error("Укажите причину (минимум 3 символа)");
    try {
      const path = t.kind === "event" ? `/admin/events/${t.id}/reject` : `/admin/organizer-applications/${t.id}/reject`;
      await api.post(path, { reason: reason().trim() });
      toast.success("Отклонено");
      setRejectTarget(null); setReason("");
      void qc.invalidateQueries({ queryKey: qk.admin.all });
      void qc.invalidateQueries({ queryKey: qk.events.all });   // статус события изменился — сбросить ленту/карту
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка отклонения"); }
  };

  const patchUser = async (id: string, body: { role?: AssignableRole; blocked?: boolean }) => {
    try {
      await api.patch(`/admin/users/${id}`, body);
      toast.success("Пользователь обновлён");
      void qc.invalidateQueries({ queryKey: qk.admin.all });
      void qc.invalidateQueries({ queryKey: qk.events.all });   // статус события изменился — сбросить ленту/карту
    } catch (err) { toast.error(err instanceof Error ? err.message : "Ошибка обновления"); }
  };

  const userCols: Column<AdminUserOut>[] = [
    { key: "user", header: "Пользователь", cell: (u) => <div><b>{u.last_name} {u.first_name}</b><p class="text-xs text-muted">{u.email}</p></div> },
    { key: "role", header: "Роль", cell: (u) => (
      // Аккаунты администраторов через веб-интерфейс не меняются: роль admin назначается только из CLI
      u.role === "admin"
        ? <Badge tone="accent">{ROLE_LABEL.admin}</Badge>
        : <SelectField label="Роль" hideLabel value={u.role} onChange={(r) => void patchUser(u.id, { role: r as AssignableRole })}
            options={[{ value: "athlete", label: ROLE_LABEL.athlete }, { value: "organizer", label: ROLE_LABEL.organizer }]} />
    ) },
    { key: "st", header: "Статус", cell: (u) => (u.blocked_at ? <Badge tone="danger">Заблокирован</Badge> : <Badge tone="success">Активен</Badge>) },
    { key: "act", header: "Блокировка", align: "right", cell: (u) => (
      u.role === "admin" ? <span class="text-xs text-muted">—</span> : (
        <Button size="sm" variant={u.blocked_at ? "secondary" : "danger"} onClick={() => void patchUser(u.id, { blocked: !u.blocked_at })}>
          {u.blocked_at ? "Разблокировать" : "Заблокировать"}
        </Button>
      )
    ) },
  ];

  // ── создание аккаунта (участник/организатор) ──
  const [createOpen, setCreateOpen] = createSignal(false);
  const [cEmail, setCEmail] = createSignal("");
  const [cPass, setCPass] = createSignal("");
  const [cLast, setCLast] = createSignal("");
  const [cFirst, setCFirst] = createSignal("");
  const [cCity, setCCity] = createSignal("");
  const [cRole, setCRole] = createSignal<AssignableRole>("organizer");
  const [cErr, setCErr] = createSignal<string | undefined>();
  const [creating, setCreating] = createSignal(false);

  const createUser = async (e: SubmitEvent) => {
    e.preventDefault();
    setCErr(undefined);
    setCreating(true);
    try {
      await api.post("/admin/users", {
        email: cEmail().trim(), password: cPass(), last_name: cLast().trim(), first_name: cFirst().trim(),
        city: cCity().trim() || null, role: cRole(),
      });
      toast.success(cRole() === "organizer" ? "Организатор создан" : "Пользователь создан");
      setCreateOpen(false);
      setCEmail(""); setCPass(""); setCLast(""); setCFirst(""); setCCity(""); setCRole("organizer");
      void qc.invalidateQueries({ queryKey: qk.admin.all });
      void qc.invalidateQueries({ queryKey: qk.events.all });   // статус события изменился — сбросить ленту/карту
    } catch (err) {
      setCErr(err instanceof Error ? err.message : "Ошибка создания");
    } finally {
      setCreating(false);
    }
  };

  const auditCols: Column<AuditLogOut>[] = [
    { key: "ts", header: "Время", cell: (a) => formatDateTime(a.created_at) },
    { key: "act", header: "Действие", cell: (a) => <code class="text-xs">{a.action}</code> },
    { key: "ent", header: "Объект", cell: (a) => `${a.entity_type}${a.entity_id ? `:${a.entity_id.slice(0, 8)}` : ""}` },
    { key: "actor", header: "Субъект", cell: (a) => a.actor_email ?? a.actor_id ?? "system" },
    { key: "ip", header: "IP", hideBelow: "md", cell: (a) => a.ip ?? "—" },
  ];

  return (
    <div class="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5 md:py-8">
      <PageHeader title="Модерация" description="Проверка событий перед публикацией, заявки организаторов, пользователи и журнал действий." />
      <div class="grid grid-cols-2 gap-2 md:gap-3">
        <StatTile label="Событий ждут проверки" icon="flag" tone={(eventsQ.data?.items.length ?? 0) > 0 ? "warning" : "success"} value={eventsQ.isPending ? "…" : String(eventsQ.data?.items.length ?? 0)} href="/admin?tab=events" />
        <StatTile label="Заявок организаторов" icon="user" tone={(appsQ.data?.items.length ?? 0) > 0 ? "warning" : "success"} value={appsQ.isPending ? "…" : String(appsQ.data?.items.length ?? 0)} href="/admin?tab=applications" />
      </div>
      <Tabs label="Разделы администрирования" value={tab()} onChange={(v) => setSp({ tab: v }, { replace: true })}
        items={[
          { value: "events", label: "События на модерации", icon: "flag", count: eventsQ.data?.items.length },
          { value: "applications", label: "Заявки организаторов", icon: "user", count: appsQ.data?.items.length },
          { value: "users", label: "Пользователи", icon: "users" },
          { value: "audit", label: "Журнал аудита", icon: "shield" },
        ]}
        panels={{
          events: () => (
            <Show when={!eventsQ.isError} fallback={<ErrorState error={eventsQ.error} onRetry={() => void eventsQ.refetch()} />}>
              <Show when={!eventsQ.isPending} fallback={<Skeleton lines={4} />}>
                <Show when={eventsQ.data?.items.length} fallback={<EmptyState icon="check-circle" title="Очередь пуста" description="Все события проверены. Новые появятся здесь, когда организатор отправит их на модерацию." />}>
                  <ul class="flex flex-col gap-3">
                    <For each={eventsQ.data!.items}>
                      {(ev) => (
                        <li><Card class="row-card flex flex-wrap items-center gap-3">
                          {(() => { const l = dateLeafParts(ev.start_at); return <DateLeaf day={l.day} month={l.month} weekday={l.weekday} />; })()}
                          <div class="min-w-0 flex-1">
                            <div class="mb-1"><DisciplineBadge code={ev.discipline.code} title={ev.discipline.title} /></div>
                            <A href={`/events/${ev.slug}`} class="row-link text-base font-bold text-fg no-underline hover:text-accent hover:no-underline">{ev.title}</A>
                            <p class="mt-0.5 text-sm text-muted">Старт {formatDateTime(ev.start_at)}</p>
                          </div>
                          <div class="flex w-full gap-2 sm:w-auto">
                            <Button size="sm" variant="secondary" icon="x" class="flex-1 sm:flex-none" onClick={() => setRejectTarget({ kind: "event", id: ev.id, title: ev.title })}>Вернуть</Button>
                            <Button size="sm" variant="primary" icon="check" class="flex-1 sm:flex-none" onClick={() => void approveEvent(ev.id)}>Опубликовать</Button>
                          </div>
                        </Card></li>
                      )}
                    </For>
                  </ul>
                </Show>
              </Show>
            </Show>
          ),
          applications: () => (
            <Show when={!appsQ.isError} fallback={<ErrorState error={appsQ.error} onRetry={() => void appsQ.refetch()} />}>
              <Show when={!appsQ.isPending} fallback={<Skeleton lines={4} />}>
                <Show when={appsQ.data?.items.length} fallback={<EmptyState icon="user" title="Нет ожидающих заявок" />}>
                  <ul class="flex flex-col gap-3">
                    <For each={appsQ.data!.items}>
                      {(a) => (
                        <li><Card class="flex flex-col gap-2">
                          <div class="flex flex-wrap items-center justify-between gap-2">
                            <div><b>{a.user.last_name} {a.user.first_name}</b> <span class="text-sm text-muted">({a.user.email})</span></div>
                            <span class="text-xs text-muted">{formatDateTime(a.created_at)}</span>
                          </div>
                          <p class="rounded-xl bg-surface-2 p-3 text-sm">{a.motivation}</p>
                          <div class="flex gap-2">
                            <Button size="sm" variant="secondary" icon="x" onClick={() => setRejectTarget({ kind: "app", id: a.id, title: a.user.email })}>Отклонить</Button>
                            <Button size="sm" variant="primary" icon="check" onClick={() => void approveApp(a.id)}>Выдать роль организатора</Button>
                          </div>
                        </Card></li>
                      )}
                    </For>
                  </ul>
                </Show>
              </Show>
            </Show>
          ),
          users: () => (
            <div class="flex flex-col gap-4">
              <div class="flex flex-wrap items-end justify-between gap-3">
                <TextField type="search" label="Поиск по имени или e-mail" class="w-full max-w-sm" value={userSearch()} onInput={setUserSearch} />
                <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>Создать организатора / участника</Button>
              </div>
              <Show when={!usersQ.isPending} fallback={<Skeleton lines={5} />}>
                <DataTable caption="Пользователи" rows={usersQ.data?.items ?? []} rowKey={(u) => u.id} columns={userCols} empty={<EmptyState icon="users" title="Не найдено" />} />
              </Show>
            </div>
          ),
          audit: () => (
            <div class="flex flex-col gap-4">
              <TextField label="Фильтр по action" class="max-w-sm" placeholder="Напр. event.approved" value={auditAction()} onInput={setAuditAction} />
              <Show when={!auditQ.isPending} fallback={<Skeleton lines={5} />}>
                <DataTable caption="Журнал аудита" rows={auditQ.data?.items ?? []} rowKey={(a) => String(a.id)} columns={auditCols} empty={<EmptyState icon="shield" title="Записей нет" />} />
              </Show>
            </div>
          ),
        }}
        fallback={() => <Skeleton lines={5} />} />

      <Dialog open={createOpen()} onOpenChange={setCreateOpen} title="Создать аккаунт" size="sm"
        description="Администратора можно создать только из CLI. Пользователь сразу с подтверждённым e-mail.">
        <form class="flex flex-col gap-3" onSubmit={createUser} novalidate>
          <SelectField label="Роль" value={cRole()} onChange={(v) => setCRole(v as AssignableRole)}
            options={[{ value: "organizer", label: "Организатор (organizer)" }, { value: "athlete", label: "Участник (athlete)" }]} />
          <TextField label="E-mail" type="email" required value={cEmail()} onInput={setCEmail} error={cErr()} />
          <TextField label="Пароль" type="password" required autocomplete="new-password" hint="Не короче 10 символов." value={cPass()} onInput={setCPass} />
          <div class="grid grid-cols-2 gap-3">
            <TextField label="Фамилия" required value={cLast()} onInput={setCLast} />
            <TextField label="Имя" required value={cFirst()} onInput={setCFirst} />
          </div>
          <TextField label="Город" value={cCity()} onInput={setCCity} />
          <div class="mt-2 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Отмена</Button>
            <Button type="submit" variant="primary" loading={creating()}>Создать</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={!!rejectTarget()} onOpenChange={(o) => !o && setRejectTarget(null)} title={rejectTarget()?.kind === "event" ? "Вернуть событие на доработку" : "Отклонить заявку"} description={rejectTarget()?.title} size="sm">
        <form class="flex flex-col gap-4" onSubmit={confirmReject}>
          {/* Частые причины одним нажатием — организатор получает понятное замечание, модератор не печатает одно и то же */}
          <Show when={rejectTarget()?.kind === "event"}>
            <div class="flex flex-wrap gap-2" role="group" aria-label="Частые причины">
              <For each={REJECT_REASONS}>{(r) => <Chip selected={reason() === r} onToggle={() => setReason(r)}>{r}</Chip>}</For>
            </div>
          </Show>
          <TextArea label="Причина (увидит организатор)" required rows={3} value={reason()} onInput={setReason} />
          <div class="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRejectTarget(null)}>Отмена</Button>
            <Button type="submit" variant="danger">{rejectTarget()?.kind === "event" ? "Вернуть на доработку" : "Отклонить заявку"}</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
