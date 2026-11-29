---
name: gortex-modules-events-4-dirs-detail
description: "Work in the modules/events +4 dirs · _detail area — 89 symbols across 10 files (78% cohesion)"
---

# modules/events +4 dirs · _detail

89 symbols | 10 files | 78% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/core/pagination.py`
- `backend/app/core/schemas.py`
- `backend/app/modules/events/repository.py`
- `backend/app/modules/events/router.py`
- `backend/app/modules/events/schemas.py`
- `backend/app/modules/events/service.py`
- `backend/app/modules/weather/repository.py`
- `backend/tests/unit/test_core.py`
- `external-call::dep:fastapi.responses.HTMLResponse`

## Key Files

| File | Symbols |
|------|---------|
| `` | dataclasses.asdict, asdict, replace |
| `backend/app/core/pagination.py` | clamp_limit, limit |
| `backend/app/core/schemas.py` | Page |
| `backend/app/modules/events/repository.py` | user_id, announcements_count, event_id, favorite_ids, event_ids, ... |
| `backend/app/modules/events/router.py` | slug, slug, share_event, request, principal, ... |
| `backend/app/modules/events/schemas.py` | OrganizerRef, EventCard, Ref, MyRegistration, MapOut, ... |
| `backend/app/modules/events/service.py` | load, now, _card, cards, limit, ... |
| `backend/app/modules/weather/repository.py` | badges, items |
| `backend/tests/unit/test_core.py` | test_limit_clamped |
| `external-call::dep:fastapi.responses.HTMLResponse` | fastapi.responses.HTMLResponse |

## Connected Communities

- **modules/events +4 dirs · sqlalchemy.text** (6 cross-edges)
- **. +10 dirs** (5 cross-edges)
- **. +3 dirs · json_response** (3 cross-edges)
- **modules/routes +4 dirs** (3 cross-edges)
- **modules/events +8 dirs** (3 cross-edges)
- **app/core +4 dirs** (2 cross-edges)
- **. +1 dirs · __call__** (1 cross-edges)
- **modules/events · set_distances** (1 cross-edges)
- **modules/events +1 dirs · phase** (1 cross-edges)
- **app/integrations +3 dirs** (1 cross-edges)
- **. +1 dirs · build** (1 cross-edges)
- **. +1 dirs · insert** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-15")
explore(operation:"context", task:"understand modules/events +4 dirs · _detail", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
