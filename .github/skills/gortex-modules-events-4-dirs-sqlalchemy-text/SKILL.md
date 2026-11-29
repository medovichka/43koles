---
name: gortex-modules-events-4-dirs-sqlalchemy-text
description: "Work in the modules/events +4 dirs · sqlalchemy.text area — 60 symbols across 7 files (64% cohesion)"
---

# modules/events +4 dirs · sqlalchemy.text

60 symbols | 7 files | 64% cohesion

## When to Use

Use this skill when working on files in:
- `backend/app/modules/auth/repository.py`
- `backend/app/modules/events/repository.py`
- `backend/app/modules/events/router.py`
- `backend/app/modules/events/schemas.py`
- `backend/app/modules/registrations/repository.py`
- `backend/app/modules/users/repository.py`
- `external-call::dep:sqlalchemy.text`

## Key Files

| File | Symbols |
|------|---------|
| `backend/app/modules/auth/repository.py` | now, purge_expired |
| `backend/app/modules/events/repository.py` | dictionaries, add_announcement, a |
| `backend/app/modules/events/router.py` | body, event_id, post_announcement, user, svc |
| `backend/app/modules/events/schemas.py` | AnnouncementIn |
| `backend/app/modules/registrations/repository.py` | distance, distance_id, distance_id, user_id, user_id, ... |
| `backend/app/modules/users/repository.py` | user_id, anonymize_results, anonymize_account |
| `external-call::dep:sqlalchemy.text` | sqlalchemy.text |

## How to Explore

```
analyze(operation:"communities", id:"community-97")
explore(operation:"context", task:"understand modules/events +4 dirs · sqlalchemy.text", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
