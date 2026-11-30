import { createInfiniteQuery, createMutation, createQuery, keepPreviousData, useQueryClient } from "@tanstack/solid-query";
import type { Accessor } from "solid-js";
import { ApiError } from "../../shared/api/client";
import { api } from "../../shared/api/session";
import { qk } from "../../shared/api/keys";
import type {
  Announcement, ElevationOut, ProtocolFile, EventDetail, GeoJsonRoute, MyRegistration, ParticipantsOut, RegistrationOut, ResultsOut, RouteOut, WeatherOut,
} from "../../shared/api/types";
import { toast } from "../../shared/ui/toast";
import { patchEventInCaches } from "../events-board/api";

export function useEventQuery(slug: Accessor<string>) {
  return createQuery(() => ({
    queryKey: qk.events.detail(slug()),
    queryFn: ({ signal }) => api.get<EventDetail>(`/events/${encodeURIComponent(slug())}`, { signal }),
    retry: (count, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && count < 2,
  }));
}

export const useWeatherQuery = (id: Accessor<string | undefined>) => createQuery(() => ({
  queryKey: qk.events.weather(id() ?? ""), enabled: !!id(), staleTime: 5 * 60_000,
  queryFn: ({ signal }) => api.get<WeatherOut>(`/events/${id()}/weather`, { signal }),
}));

export const useAnnouncementsQuery = (id: Accessor<string | undefined>, enabled: Accessor<boolean>) => createQuery(() => ({
  queryKey: qk.events.announcements(id() ?? ""), enabled: !!id() && enabled(),
  queryFn: ({ signal }) => api.get<Announcement[]>(`/events/${id()}/announcements`, { signal }),
}));

export function useParticipantsQuery(id: Accessor<string | undefined>, enabled: Accessor<boolean>) {
  return createInfiniteQuery(() => ({
    queryKey: qk.events.participants(id() ?? ""), enabled: !!id() && enabled(),
    queryFn: ({ pageParam, signal }) => api.get<ParticipantsOut>(`/events/${id()}/participants`, { query: { cursor: pageParam, limit: 100 }, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: ParticipantsOut) => last.next_cursor ?? undefined,
  }));
}

export const useResultsQuery = (id: Accessor<string | undefined>, enabled: Accessor<boolean>, distanceId: Accessor<string | null>, q: Accessor<string>) => createQuery(() => ({
  queryKey: [...qk.events.results(id() ?? ""), distanceId(), q()], enabled: !!id() && enabled(), staleTime: 5 * 60_000,
  queryFn: ({ signal }) => api.get<ResultsOut>(`/events/${id()}/results`, { query: { distance_id: distanceId() ?? undefined, q: q() || undefined }, signal }),
}));

export const useProtocolQuery = (id: Accessor<string | undefined>, enabled: Accessor<boolean>) => createQuery(() => ({
  queryKey: [...qk.events.results(id() ?? ""), "protocol"], enabled: !!id() && enabled(), staleTime: 5 * 60_000,
  queryFn: ({ signal }) => api.get<ProtocolFile[]>(`/events/${id()}/protocol`, { signal }),
}));

// Маршруты неизменяемы (ревизии) → кэшируем «навсегда». При переключении дистанции старые данные
// остаются на экране (keepPreviousData), пока грузятся новые: карта и профиль не мигают пустотой.
export const useRouteQuery = (id: Accessor<string | null | undefined>) => createQuery(() => ({
  queryKey: qk.routes.detail(id() ?? ""), enabled: !!id(), staleTime: Infinity, placeholderData: keepPreviousData,
  queryFn: ({ signal }) => api.get<RouteOut>(`/routes/${id()}`, { signal }),
}));
export const useRouteGeoQuery = (id: Accessor<string | null | undefined>) => createQuery(() => ({
  queryKey: qk.routes.geojson(id() ?? "", "full"), enabled: !!id(), staleTime: Infinity, placeholderData: keepPreviousData,
  queryFn: ({ signal }) => api.get<GeoJsonRoute>(`/routes/${id()}/geojson`, { query: { detail: "full" }, signal }),
}));
export const useElevationQuery = (id: Accessor<string | null | undefined>) => createQuery(() => ({
  queryKey: qk.routes.elevation(id() ?? ""), enabled: !!id(), staleTime: Infinity, placeholderData: keepPreviousData,
  queryFn: ({ signal }) => api.get<ElevationOut>(`/routes/${id()}/elevation`, { signal }),
}));

// ───────────── регистрация ─────────────
export interface RegisterInput { eventId: string; distanceId: string; note: string; waiver: boolean }

const REG_TOAST: Record<RegistrationOut["status"], string> = {
  confirmed: "Вы зарегистрированы. Увидимся на старте!", pending: "Заявка отправлена организатору на рассмотрение.",
  waitlist: "Мест нет — вы в листе ожидания. Сообщим, если место освободится.", cancelled: "", rejected: "",
};

export function useRegister(slug: Accessor<string>) {
  const qc = useQueryClient();
  return createMutation(() => ({
    mutationFn: (i: RegisterInput) => api.post<RegistrationOut>(`/events/${i.eventId}/registrations`, { distance_id: i.distanceId, waiver_accepted: i.waiver, note: i.note.trim() || null }),
    onSuccess: (reg, i) => {
      const my: MyRegistration = { id: reg.id, status: reg.status, distance_id: reg.distance_id, bib_number: reg.bib_number };
      patchEventInCaches(qc, i.eventId, { my_registration_status: reg.status });
      qc.setQueryData<EventDetail>(qk.events.detail(slug()), (old) => (old ? { ...old, my_registration: my, my_registration_status: reg.status } : old));
      toast.success(REG_TOAST[reg.status]);
    },
    // состояние слотов могло измениться — подтягиваем актуальное и в успехе, и в ошибке (capacity_exceeded, already_registered…)
    onSettled: () => { void qc.invalidateQueries({ queryKey: qk.events.detail(slug()) }); void qc.invalidateQueries({ queryKey: ["events", "board"] }); void qc.invalidateQueries({ queryKey: qk.me.all }); },
  }));
}

export function useCancelRegistration(slug: Accessor<string>) {
  const qc = useQueryClient();
  return createMutation(() => ({
    mutationFn: (eventId: string) => api.delete<void>(`/events/${eventId}/registrations/me`),
    onSuccess: (_v, eventId) => {
      patchEventInCaches(qc, eventId, { my_registration_status: null });
      qc.setQueryData<EventDetail>(qk.events.detail(slug()), (old) => (old ? { ...old, my_registration: null, my_registration_status: null } : old));
      toast.success("Заявка отменена");
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: qk.events.detail(slug()) }); void qc.invalidateQueries({ queryKey: ["events", "board"] }); void qc.invalidateQueries({ queryKey: qk.me.all }); },
  }));
}
