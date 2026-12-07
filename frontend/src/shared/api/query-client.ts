import { QueryClient } from "@tanstack/solid-query";
import { ApiError } from "./client";

/** Ошибки 4xx (кроме сетевых) повторять бессмысленно; сетевые и 5xx — максимум 2 повтора. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 0,                    // данные считаются устаревшими сразу: показываем кэш, но перепроверяем
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: true,      // вернулись во вкладку — сверились с сервером
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
    },
    mutations: { retry: false },
  },
});
