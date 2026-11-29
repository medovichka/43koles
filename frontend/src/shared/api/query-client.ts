import { QueryClient } from "@tanstack/solid-query";
import { ApiError } from "./client";

/** Ошибки 4xx (кроме сетевых) повторять бессмысленно; сетевые и 5xx — максимум 2 повтора. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
    },
    mutations: { retry: false },
  },
});
