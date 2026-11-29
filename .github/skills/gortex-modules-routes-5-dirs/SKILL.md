---
name: gortex-modules-routes-5-dirs
description: "Work in the modules/routes +5 dirs area — 139 symbols across 12 files (83% cohesion)"
---

# modules/routes +5 dirs

139 symbols | 12 files | 83% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/geo/analysis.py`
- `backend/app/integrations/storage.py`
- `backend/app/integrations/valhalla.py`
- `backend/app/modules/routes/policies.py`
- `backend/app/modules/routes/repository.py`
- `backend/app/modules/routes/router.py`
- `backend/app/modules/routes/schemas.py`
- `backend/app/modules/routes/service.py`
- `backend/app/modules/routing/schemas.py`
- `backend/app/modules/routing/service.py`
- `backend/tests/unit/test_events_domain.py`

## Key Files

| File | Symbols |
|------|---------|
| `` | sort, to_thread |
| `backend/app/geo/analysis.py` | max_points, height_sample_indices, n_points |
| `backend/app/integrations/storage.py` | key, data, save |
| `backend/app/integrations/valhalla.py` | points, coords, route, match, status, ... |
| `backend/app/modules/routes/policies.py` | principal, vis, can_revise_route, principal, created_by, ... |
| `backend/app/modules/routes/repository.py` | geometry, RouteRepository, route_id, elevation, points, ... |
| `backend/app/modules/routes/router.py` | user, svc, svc, request, body, ... |
| `backend/app/modules/routes/schemas.py` | RoutePointOut, GpxUploadOut, RouteSaveIn, ElevationOut, RouteOut, ... |
| `backend/app/modules/routes/service.py` | _to_out, principal, elevation, pts_in, engine, ... |
| `backend/app/modules/routing/schemas.py` | ElevationBlock |
| `backend/app/modules/routing/service.py` | coords, _elevation |
| `backend/tests/unit/test_events_domain.py` | test_route_visibility |

## Entry Points

- `backend/app/modules/routes/service.py::RoutesService.save_route`

## Connected Communities

- **modules/events +8 dirs** (11 cross-edges)
- **modules/events +4 dirs · sqlalchemy.text** (6 cross-edges)
- **app/core +4 dirs** (6 cross-edges)
- **app/geo +4 dirs** (5 cross-edges)
- **. +10 dirs** (4 cross-edges)
- **. +3 dirs · json_response** (4 cross-edges)
- **. +1 dirs · insert** (3 cross-edges)
- **app/geo +2 dirs** (2 cross-edges)
- **. +1 dirs · _ele_at** (1 cross-edges)
- **modules/routes +2 dirs** (1 cross-edges)
- **. +2 dirs · douglas_peucker** (1 cross-edges)
- **modules/routing +2 dirs · get_routing_service** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-24")
explore(operation:"context", task:"understand modules/routes +5 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"backend/app/modules/routes/service.py::RoutesService.save_route"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
