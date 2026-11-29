/** Иерархия ключей кэша TanStack Query: инвалидация префиксом (`["events"]` сбрасывает всё, связанное с событиями). */
import type { BoardFilters } from "../../features/events-board/filters";

export const qk = {
  dictionaries: ["dictionaries"] as const,
  events: {
    all: ["events"] as const,
    board: (f: BoardFilters) => ["events", "board", f] as const,
    map: (bbox: string, f: BoardFilters) => ["events", "map", bbox, f] as const,
    detail: (slug: string) => ["events", "detail", slug] as const,
    weather: (id: string) => ["events", "weather", id] as const,
    announcements: (id: string) => ["events", "announcements", id] as const,
    participants: (id: string) => ["events", "participants", id] as const,
    results: (id: string) => ["events", "results", id] as const,
    favorites: ["events", "favorites"] as const,
  },
  routes: {
    detail: (id: string) => ["routes", id] as const,
    geojson: (id: string, detail: string) => ["routes", id, "geojson", detail] as const,
    elevation: (id: string) => ["routes", id, "elevation"] as const,
    mine: ["routes", "mine"] as const,
  },
  me: {
    all: ["me"] as const,
    stats: (year: number | null) => ["me", "stats", year] as const,
    registrations: (status: string | null) => ["me", "registrations", status] as const,
    results: ["me", "results"] as const,
    notifications: ["me", "notifications"] as const,
    notificationSettings: ["me", "notification-settings"] as const,
  },
  organizer: {
    all: ["organizer"] as const,
    events: (status: string | null) => ["organizer", "events", status] as const,
    event: (id: string) => ["organizer", "event", id] as const,
    registrations: (id: string, status: string | null, distanceId: string | null) => ["organizer", "registrations", id, status, distanceId] as const,
    collaborators: (id: string) => ["organizer", "collaborators", id] as const,
  },
  admin: {
    all: ["admin"] as const,
    queue: ["admin", "events", "pending"] as const,
    applications: (status: string) => ["admin", "applications", status] as const,
    users: (q: string) => ["admin", "users", q] as const,
    audit: (q: string) => ["admin", "audit", q] as const,
  },
};
