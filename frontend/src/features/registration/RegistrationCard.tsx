import type { Component } from "solid-js";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on } from "solid-js";
import { useLocation } from "@solidjs/router";
import { ApiError } from "../../shared/api/client";
import { api, isAuthed, user } from "../../shared/api/session";
import type { EventDetail } from "../../shared/api/types";
import { formatDateTime, formatKm, formatMeters } from "../../shared/lib/format";
import { focusFirstInvalid } from "../../shared/lib/forms";
import { Button, ButtonLink } from "../../shared/ui/button";
import { Alert, Badge, Card } from "../../shared/ui/display";
import { Checkbox, TextArea } from "../../shared/ui/fields";
import { Icon } from "../../shared/ui/icon";
import { ConfirmDialog } from "../../shared/ui/overlays";
import { cn } from "../../shared/ui/cn";
import { toast } from "../../shared/ui/toast";
import { useCancelRegistration, useRegister } from "../event-page/api";
import { MY_STATUS_TEXT, deadlineNote, distanceAvailability, registrationErrorMessage, registrationUiState, submitLabel } from "./state";

export const RegistrationCard: Component<{ event: EventDetail }> = (props) => {
  const e = () => props.event;
  const loc = useLocation();
  const reg = useRegister(() => e().slug);
  const cancel = useCancelRegistration(() => e().slug);
  const firstSelectable = () => e().distances.find((d) => distanceAvailability(d, e().waitlist_enabled).selectable)?.id ?? e().distances[0]?.id ?? "";
  const [distanceId, setDistanceId] = createSignal(firstSelectable());
  const [waiver, setWaiver] = createSignal(false);
  const [note, setNote] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const [waiverError, setWaiverError] = createSignal<string | undefined>();
  const [confirmCancel, setConfirmCancel] = createSignal(false);
  const [resending, setResending] = createSignal(false);
  const [waiverRef, setWaiverRef] = createSignal<HTMLInputElement>();
  createEffect(on(() => e().id, () => { setDistanceId(firstSelectable()); setWaiver(false); setNote(""); setError(null); }, { defer: true }));

  const my = () => e().my_registration;
  const state = createMemo(() => registrationUiState({
    phase: e().phase, mode: e().registration_mode, authed: isAuthed(), emailVerified: !!user()?.email_verified, myStatus: my()?.status ?? e().my_registration_status,
  }));
  const selected = () => e().distances.find((d) => d.id === distanceId());
  const avail = () => (selected() ? distanceAvailability(selected()!, e().waitlist_enabled) : undefined);
  const myDistance = () => e().distances.find((d) => d.id === my()?.distance_id);
  const loginHref = () => `/auth/login?next=${encodeURIComponent(loc.pathname + loc.search)}`;
  /** Дедлайн показываем рядом с кнопкой: в карточке «О событии» его никто не читает перед регистрацией. */
  const deadline = () => (state() === "form" ? deadlineNote(e().registration_deadline, new Date()) : null);

  const submit = (ev: SubmitEvent) => {
    ev.preventDefault();
    setError(null);
    if (!waiver()) {
      setWaiverError("Необходимо принять регламент и дисклеймер");
      waiverRef()?.focus();                       // фокус на ошибку, а не оставляем его на скрытой кнопке
      return;
    }
    if (!distanceId()) {
      setError("Выберите дистанцию");
      queueMicrotask(() => focusFirstInvalid());  // первое невалидное поле формы
      return;
    }
    reg.mutate({ eventId: e().id, distanceId: distanceId(), note: note(), waiver: true }, {
      onError: (err) => setError(err instanceof ApiError ? registrationErrorMessage(err.code, err.message) : "Не удалось отправить заявку"),
    });
  };

  const resend = async () => {
    setResending(true);
    try { await api.post("/auth/email/resend"); toast.success("Письмо отправлено. Проверьте почту."); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Не удалось отправить письмо"); }
    finally { setResending(false); }
  };

  return (
    <Card class="flex flex-col gap-4 border-accent/30 shadow-pop" aria-labelledby="reg-h">
      <div class="flex items-center justify-between gap-2">
        <h2 id="reg-h" class="text-xl">Запись на старт</h2>
        <Show when={e().fee_note}><Badge icon="info">{e().fee_note}</Badge></Show>
      </div>
      <Switch>
        <Match when={state() === "my"}>
          {(() => {
            const st = () => MY_STATUS_TEXT[(my()?.status ?? "pending") as "pending" | "confirmed" | "waitlist"];
            return (<>
              <Alert tone={my()?.status === "confirmed" ? "success" : "warning"} title={st().title}>{st().hint}</Alert>
              <dl class="grid grid-cols-2 gap-2 text-sm">
                <div><dt class="text-muted">Дистанция</dt><dd class="font-medium">{myDistance()?.title ?? "—"}</dd></div>
                <Show when={my()?.bib_number}><div><dt class="text-muted">Стартовый номер</dt><dd class="text-lg font-bold">{my()!.bib_number}</dd></div></Show>
              </dl>
              <Show when={e().phase !== "finished" && e().phase !== "in_progress"}>
                <Button variant="secondary" loading={cancel.isPending} onClick={() => setConfirmCancel(true)}>Отменить участие</Button>
              </Show>
              <ConfirmDialog open={confirmCancel()} onOpenChange={setConfirmCancel} title="Отменить участие?" tone="danger" confirmLabel="Отменить участие" cancelLabel="Остаться"
                loading={cancel.isPending} description="Место освободится для других участников. Подать заявку заново можно, пока регистрация открыта."
                onConfirm={() => cancel.mutate(e().id, { onSuccess: () => setConfirmCancel(false), onError: (err) => { setConfirmCancel(false); toast.error(err instanceof Error ? err.message : "Не удалось отменить заявку"); } })} />
            </>);
          })()}
        </Match>
        <Match when={state() === "cancelled"}><Alert tone="danger" title="Событие отменено">Регистрация недоступна. Следите за объявлениями организатора.</Alert></Match>
        <Match when={state() === "finished"}><Alert tone="info" title="Событие завершено">Регистрация закрыта. Результаты публикуются на вкладке «Результаты».</Alert></Match>
        <Match when={state() === "in_progress"}><Alert tone="info" title="Событие уже идёт">Регистрация закрыта.</Alert></Match>
        <Match when={state() === "external"}>
          <p class="text-sm text-muted">Регистрация проходит на внешней площадке организатора.</p>
          <Show when={e().external_url} fallback={<Alert tone="warning">Ссылка на регистрацию не указана.</Alert>}>
            <ButtonLink href={e().external_url!} external variant="primary" size="lg" icon="external" fullWidth>Перейти к регистрации</ButtonLink>
          </Show>
        </Match>
        <Match when={state() === "soon"}>
          <Alert tone="info" title="Регистрация скоро откроется">{e().registration_opens_at ? `Откроется ${formatDateTime(e().registration_opens_at!, e().timezone)}.` : "Дата открытия будет объявлена."}</Alert>
        </Match>
        <Match when={state() === "closed"}>
          <Alert tone="warning" title="Регистрация закрыта">{e().registration_deadline ? `Приём заявок завершился ${formatDateTime(e().registration_deadline!, e().timezone)}.` : ""}</Alert>
        </Match>
        <Match when={state() === "guest"}>
          <p class="text-sm text-muted">Чтобы записаться, войдите или создайте аккаунт — это бесплатно.</p>
          <div class="flex flex-wrap gap-2"><ButtonLink href={loginHref()} variant="primary" size="lg">Войти</ButtonLink><ButtonLink href="/auth/register" variant="secondary" size="lg">Регистрация</ButtonLink></div>
        </Match>
        <Match when={state() === "unverified"}>
          <Alert tone="warning" title="Подтвердите e-mail">Мы отправили письмо на <b>{user()?.email}</b>. Без подтверждения запись на старты недоступна.</Alert>
          <Button variant="secondary" loading={resending()} onClick={resend}>Отправить письмо ещё раз</Button>
        </Match>
        <Match when={state() === "form"}>
          <form class="flex flex-col gap-4" onSubmit={submit} novalidate>
            <fieldset class="flex flex-col gap-2">
              <legend class="mb-1 text-sm font-medium">Дистанция</legend>
              <div role="radiogroup" aria-label="Выберите дистанцию" class="flex flex-col gap-2">
                <For each={e().distances}>
                  {(d) => {
                    const a = () => distanceAvailability(d, e().waitlist_enabled);
                    return (
                      <label class={cn("flex min-h-tap cursor-pointer items-start gap-3 rounded-2xl border-2 p-3.5 transition-colors", distanceId() === d.id ? "border-accent bg-accent-soft/60" : "border-border hover:border-border-strong", !a().selectable && "cursor-not-allowed opacity-55")}>
                        <input type="radio" name="distance" class="mt-1 h-4 w-4 accent-[rgb(var(--accent))]" checked={distanceId() === d.id} disabled={!a().selectable} onChange={() => setDistanceId(d.id)} />
                        <span class="flex-1">
                          <span class="flex flex-wrap items-baseline gap-x-2"><b>{d.title}</b><Show when={d.route_summary}><span class="text-xs text-muted">{formatKm(d.route_summary!.distance_km, 0)} · ↑{formatMeters(d.route_summary!.ascent_m)}</span></Show></span>
                          <span class={cn("mt-0.5 block text-xs", a().state === "open" ? "text-muted" : "text-warning")}>{a().label}{d.time_limit_minutes ? ` · лимит ${Math.round(d.time_limit_minutes / 60)} ч` : ""}</span>
                        </span>
                      </label>
                    );
                  }}
                </For>
              </div>
            </fieldset>
            <TextArea label="Комментарий организатору" hint="Необязательно: клуб, пожелания по стартовой волне" rows={2} maxLength={500} value={note()} onInput={setNote} />
            <Checkbox checked={waiver()} onChange={(v) => { setWaiver(v); setWaiverError(undefined); }} error={waiverError()} ref={setWaiverRef}
              label="Я ознакомился с регламентом, принимаю риски участия в велосипедном мероприятии и подтверждаю, что мой уровень подготовки и состояние здоровья позволяют участвовать." />
            <Show when={error()}><Alert tone="danger">{error()}</Alert></Show>
            <Show when={deadline()}>
              {(d) => (
                <p class={cn("flex items-start gap-2 text-sm", d().urgency === "calm" ? "text-muted" : "font-medium text-warning")}>
                  <Icon name={d().urgency === "calm" ? "clock" : "alert"} size={16} class="mt-0.5" />
                  <span>
                    Приём заявок до {formatDateTime(e().registration_deadline!, e().timezone)}
                    <span class="block text-xs font-normal">{d().remaining === "приём заявок завершён" ? "Срок приёма заявок истёк — обновите страницу." : `· ${d().remaining}`}</span>
                  </span>
                </p>
              )}
            </Show>
            <Button type="submit" size="lg" fullWidth loading={reg.isPending} disabled={!avail()?.selectable} icon={avail()?.state === "full_waitlist" ? "clock" : "check"}>{submitLabel(e().registration_mode, avail())}</Button>
            <Show when={e().registration_mode === "manual"}><p class="flex items-start gap-2 text-xs text-muted"><Icon name="info" size={14} class="mt-0.5" />Заявки подтверждает организатор — вы получите уведомление о решении.</p></Show>
          </form>
        </Match>
      </Switch>
    </Card>
  );
};
