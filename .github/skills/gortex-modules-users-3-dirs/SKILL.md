---
name: gortex-modules-users-3-dirs
description: "Work in the modules/users +3 dirs area — 64 symbols across 9 files (74% cohesion)"
---

# modules/users +3 dirs

64 symbols | 9 files | 74% cohesion

## When to Use

Use this skill when working on files in:
- `backend/app/core/cache.py`
- `backend/app/core/rate_limit.py`
- `backend/app/modules/events/schemas.py`
- `backend/app/modules/users/repository.py`
- `backend/app/modules/users/router.py`
- `backend/app/modules/users/schemas.py`
- `backend/app/modules/users/service.py`
- `external-call::dep:app.modules.registrations.service.RegistrationsService`
- `external-call::dep:zoneinfo.ZoneInfo`

## Key Files

| File | Symbols |
|------|---------|
| `backend/app/core/cache.py` | keys, delete |
| `backend/app/core/rate_limit.py` | success, ip, email |
| `backend/app/modules/events/schemas.py` | _tz, v |
| `backend/app/modules/users/repository.py` | session, stats_by_discipline, for_update, __init__, user_id, ... |
| `backend/app/modules/users/router.py` | body, year, user, svc, request, ... |
| `backend/app/modules/users/schemas.py` | StatsMonth, StatsTotals, DeleteAccountIn, StatsDiscipline, StatsOut, ... |
| `backend/app/modules/users/service.py` | files, session, stats, user_id, user_id, ... |
| `external-call::dep:app.modules.registrations.service.RegistrationsService` | app.modules.registrations.service.RegistrationsService |
| `external-call::dep:zoneinfo.ZoneInfo` | zoneinfo.ZoneInfo |

## Connected Communities

- **. +10 dirs** (5 cross-edges)
- **modules/events +4 dirs · sqlalchemy.text** (4 cross-edges)
- **app/core +4 dirs** (3 cross-edges)
- **app/core +2 dirs** (2 cross-edges)
- **app/core +3 dirs** (2 cross-edges)
- **modules/users** (1 cross-edges)
- **. +3 dirs · prometheus_metrics** (1 cross-edges)
- **modules/routes +4 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-29")
explore(operation:"context", task:"understand modules/users +3 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
