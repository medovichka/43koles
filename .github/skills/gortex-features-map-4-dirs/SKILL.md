---
name: gortex-features-map-4-dirs
description: "Work in the features/map +4 dirs area — 51 symbols across 8 files (89% cohesion)"
---

# features/map +4 dirs

51 symbols | 8 files | 89% cohesion

## When to Use

Use this skill when working on files in:
- `frontend/src/features/elevation-chart/geometry.ts`
- `frontend/src/features/event-page/RouteTab.tsx`
- `frontend/src/features/map/MapController.ts`
- `frontend/src/features/map/MapView.tsx`
- `frontend/src/features/map/layers.ts`
- `frontend/src/features/route-editor/model.ts`
- `frontend/src/shared/lib/coords.ts`
- `frontend/src/shared/lib/geo.ts`

## Key Files

| File | Symbols |
|------|---------|
| `frontend/src/features/elevation-chart/geometry.ts` | distM, index, kmOfNearestVertex, points, target, ... |
| `frontend/src/features/event-page/RouteTab.tsx` | ll, onTrackHover |
| `frontend/src/features/map/MapController.ts` | MapPoi, MapOptions, PoiKind, MapController |
| `frontend/src/features/map/MapView.tsx` | MapViewProps |
| `frontend/src/features/map/layers.ts` | MapPoint, MapRoute |
| `frontend/src/features/route-editor/model.ts` | s, straightLineTrack |
| `frontend/src/shared/lib/coords.ts` | objToLatLng, latLngToObj, LatLng, p, p |
| `frontend/src/shared/lib/geo.ts` | ky, i, p, dLat, acc, ... |

## Connected Communities

- **. +4 dirs · map** (2 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-197")
explore(operation:"context", task:"understand features/map +4 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
