import { createInfiniteQuery, createMutation, createQuery, keepPreviousData, useQueryClient } from "@tanstack/solid-query";
import type { Accessor } from "solid-js";
import { api, updateUser } from "../../shared/api/session";
import { qk } from "../../shared/api/keys";
import type { EventCard, InAppNotification, MyRegistrationItem, Page, RegistrationStatus, ResultRow, StatsOut, UserOut, VkLinkCode } from "../../shared/api/types";
import { toast } from "../../shared/ui/toast";

export const useStatsQuery = (year: Accessor<number | null>) => createQuery(() => ({
  queryKey: qk.me.stats(year()), staleTime: 10 * 60_000, placeholderData: keepPreviousData,   // смена года не обнуляет графики
  queryFn: ({ signal }) => api.get<StatsOut>("/users/me/stats", { query: { year: year() ?? undefined }, signal }),
}));

export function useMyRegistrations(status: Accessor<RegistrationStatus | null>) {
  return createInfiniteQuery(() => ({
    queryKey: qk.me.registrations(status()),
    queryFn: ({ pageParam, signal }) => api.get<Page<MyRegistrationItem>>("/users/me/registrations", { query: { status: status() ?? undefined, cursor: pageParam, limit: 20 }, signal }),
    initialPageParam: undefined as string | undefined,
    placeholderData: keepPreviousData,
    getNextPageParam: (last: Page<MyRegistrationItem>) => last.next_cursor ?? undefined,
  }));
}

export function useMyFavorites() {
  return createInfiniteQuery(() => ({
    queryKey: qk.events.favorites,
    queryFn: ({ pageParam, signal }) => api.get<Page<EventCard>>("/users/me/favorites", { query: { cursor: pageParam, limit: 20 }, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: Page<EventCard>) => last.next_cursor ?? undefined,
  }));
}

export const useMyResults = () => createQuery(() => ({
  queryKey: qk.me.results, staleTime: 5 * 60_000,
  queryFn: ({ signal }) => api.get<Page<ResultRow & { event: { slug: string; title: string; start_at: string; timezone: string }; distance_title: string }>>("/users/me/results", { query: { limit: 50 }, signal }),
}));

export const useInbox = () => createQuery(() => ({
  queryKey: qk.me.notifications, staleTime: 2 * 60_000,
  queryFn: ({ signal }) => api.get<Page<InAppNotification>>("/users/me/notifications", { query: { limit: 30 }, signal }),
}));

export function useUpdateProfile() {
  return createMutation(() => ({
    mutationFn: (patch: Partial<Pick<UserOut, "last_name" | "first_name" | "middle_name" | "city" | "birth_year" | "gender" | "profile_public">>) => api.patch<UserOut>("/users/me", patch),
    onSuccess: (u) => { updateUser(u); toast.success("Профиль сохранён"); },
  }));
}

export function useAvatar() {
  return createMutation(() => ({
    mutationFn: async (file: File | null) => {
      if (file === null) { await api.delete("/users/me/avatar"); return null; }
      const form = new FormData();
      form.append("file", file);
      return api.request<UserOut>("PUT", "/users/me/avatar", { form });
    },
    onSuccess: (u) => { if (u) updateUser(u); toast.success(u ? "Аватар обновлён" : "Аватар удалён"); },
  }));
}

export function useVkLink() {
  const qc = useQueryClient();
  return {
    code: createMutation(() => ({ mutationFn: () => api.post<VkLinkCode>("/users/me/vk/link-code") })),
    unlink: createMutation(() => ({
      mutationFn: () => api.delete<void>("/users/me/vk"),
      onSuccess: async () => { updateUser(await api.get<UserOut>("/users/me")); void qc.invalidateQueries({ queryKey: qk.me.all }); toast.success("VK отвязан"); },
    })),
  };
}
