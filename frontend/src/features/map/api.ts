import { createQuery, keepPreviousData } from "@tanstack/solid-query";
import type { Accessor } from "solid-js";
import { api } from "../../shared/api/session";
import { qk } from "../../shared/api/keys";
import type { MapOut } from "../../shared/api/types";
export { mapOutToLayers } from "./layers";
import { toApiQuery, type BoardFilters } from "../events-board/filters";

export function useMapQuery(bbox: Accessor<string | null>, filters: Accessor<BoardFilters>) {
  return createQuery(() => ({
    queryKey: qk.events.map(bbox() ?? "", filters()),
    queryFn: ({ signal }) => api.get<MapOut>("/events/map", { query: { ...toApiQuery(filters()), bbox: bbox() ?? undefined }, signal }),
    enabled: !!bbox(),
    placeholderData: keepPreviousData,          // при панорамировании старые маркеры остаются до прихода новых (без мерцания)
    staleTime: 30_000,
  }));
}
