---
name: gortex-modules-routes-4-dirs
description: "Work in the modules/routes +4 dirs area — 48 symbols across 10 files (80% cohesion)"
---

# modules/routes +4 dirs

48 symbols | 10 files | 80% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/core/pagination.py`
- `backend/app/core/schemas.py`
- `backend/app/modules/events/router.py`
- `backend/app/modules/routes/repository.py`
- `backend/app/modules/routes/router.py`
- `backend/app/modules/routes/schemas.py`
- `backend/app/modules/routes/service.py`
- `backend/tests/unit/test_core.py`
- `external-call::dep:fastapi.Query`

## Key Files

| File | Symbols |
|------|---------|
| `` | urlsafe_b64decode, base64, decode, rstrip, urlsafe_b64encode |
| `backend/app/core/pagination.py` | token, decode_cursor, encode_cursor, values, expected_len |
| `backend/app/core/schemas.py` | cursor_of, build_page, rows, limit |
| `backend/app/modules/events/router.py` | has_free_slots, distance_min, to, q, phase, ... |
| `backend/app/modules/routes/repository.py` | cursor, limit, user_id, list_for_user |
| `backend/app/modules/routes/router.py` | cursor, user, limit, svc, my_routes |
| `backend/app/modules/routes/schemas.py` | RouteListItem |
| `backend/app/modules/routes/service.py` | cursor, limit, principal, list_mine |
| `backend/tests/unit/test_core.py` | test_cursor_roundtrip_and_validation, test_access_token_tampered_signature_rejected |
| `external-call::dep:fastapi.Query` | fastapi.Query |

## Entry Points

- `backend/tests/unit/test_core.py::test_access_token_tampered_signature_rejected`

## Connected Communities

- **. +10 dirs** (5 cross-edges)
- **modules/events +8 dirs** (4 cross-edges)
- **app/geo +4 dirs** (3 cross-edges)
- **. +1 dirs · insert** (1 cross-edges)
- **. +2 dirs · _reject** (1 cross-edges)
- **modules/events +4 dirs · sqlalchemy.text** (1 cross-edges)
- **modules/events +4 dirs · _detail** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-98")
explore(operation:"context", task:"understand modules/routes +4 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"backend/tests/unit/test_core.py::test_access_token_tampered_signature_rejected"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
