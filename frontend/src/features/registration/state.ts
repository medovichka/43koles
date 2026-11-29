/** Какое состояние блока регистрации показывать на странице события. Чистые функции — покрыты тестами. */
import type { DistanceOut, Phase, RegistrationMode, RegistrationStatus } from "../../shared/api/types.ts";

export type RegistrationUiState = "my" | "cancelled" | "finished" | "in_progress" | "external" | "soon" | "closed" | "guest" | "unverified" | "form";

export interface StateInput {
  phase: Phase;
  mode: RegistrationMode;
  authed: boolean;
  emailVerified: boolean;
  myStatus: RegistrationStatus | null | undefined;
}

export function registrationUiState(i: StateInput): RegistrationUiState {
  if (i.myStatus === "pending" || i.myStatus === "confirmed" || i.myStatus === "waitlist") return "my";   // своё состояние важнее статуса события
  if (i.phase === "cancelled") return "cancelled";
  if (i.phase === "finished") return "finished";
  if (i.phase === "in_progress") return "in_progress";
  if (i.mode === "external") return "external";
  if (i.phase === "registration_soon") return "soon";
  if (i.phase === "registration_closed") return "closed";
  if (!i.authed) return "guest";
  if (!i.emailVerified) return "unverified";
  return "form";
}

export type Availability = { state: "open" | "full_waitlist" | "full"; label: string; selectable: boolean };

/** Доступность дистанции для записи: свободно / лист ожидания / мест нет. */
export function distanceAvailability(d: Pick<DistanceOut, "capacity" | "free_slots">, waitlistEnabled: boolean): Availability {
  if (d.capacity === null) return { state: "open", label: "Без лимита мест", selectable: true };
  const free = d.free_slots ?? 0;
  if (free > 0) return { state: "open", label: `Свободно ${free} из ${d.capacity}`, selectable: true };
  return waitlistEnabled ? { state: "full_waitlist", label: "Мест нет · лист ожидания", selectable: true } : { state: "full", label: "Мест нет", selectable: false };
}

export function submitLabel(mode: RegistrationMode, availability: Availability | undefined): string {
  if (availability?.state === "full_waitlist") return "Встать в лист ожидания";
  return mode === "manual" ? "Отправить заявку" : "Записаться";
}

export const MY_STATUS_TEXT: Record<"pending" | "confirmed" | "waitlist", { title: string; hint: string }> = {
  confirmed: { title: "Вы зарегистрированы", hint: "Заявка подтверждена. Стартовый номер и детали придут уведомлением." },
  pending: { title: "Заявка на рассмотрении", hint: "Организатор подтвердит участие. Мы сообщим о решении." },
  waitlist: { title: "Вы в листе ожидания", hint: "Если место освободится, вы получите уведомление и участие подтвердится автоматически." },
};

/** Понятное сообщение об ошибке подачи заявки по коду ответа API. */
export function registrationErrorMessage(code: string, fallback: string): string {
  switch (code) {
    case "capacity_exceeded": return "Места на эту дистанцию только что закончились. Выберите другую дистанцию или встаньте в лист ожидания, если он доступен.";
    case "registration_closed": return "Регистрация уже закрыта.";
    case "registration_not_open": return "Регистрация ещё не открыта или ведётся на внешней площадке.";
    case "already_registered": return "Вы уже подавали заявку на это событие.";
    case "email_not_verified": return "Подтвердите e-mail по ссылке из письма, затем повторите попытку.";
    case "waiver_required": return "Необходимо принять регламент и дисклеймер.";
    default: return fallback;
  }
}
