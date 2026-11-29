---
name: gortex-3-dirs-json-response
description: "Work in the . +3 dirs · json_response area — 46 symbols across 9 files (73% cohesion)"
---

# . +3 dirs · json_response

46 symbols | 9 files | 73% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/core/http_cache.py`
- `backend/app/modules/auth/router.py`
- `backend/app/modules/auth/schemas.py`
- `backend/app/modules/events/repository.py`
- `backend/app/modules/events/router.py`
- `backend/app/modules/events/service.py`
- `external-call::dep:fastapi.Response`
- `external-call::dep:fastapi.encoders.jsonable_encoder`

## Key Files

| File | Symbols |
|------|---------|
| `` | hashlib, hexdigest, sha1 |
| `backend/app/core/http_cache.py` | status_code, request, cache_control, personalised, filename, ... |
| `backend/app/modules/auth/router.py` | body, body, verify_email, svc, svc, ... |
| `backend/app/modules/auth/schemas.py` | PasswordResetIn, TokenIn |
| `backend/app/modules/events/repository.py` | event_id, delete |
| `backend/app/modules/events/router.py` | svc, user, user, request, request, ... |
| `backend/app/modules/events/service.py` | sitemap_xml |
| `external-call::dep:fastapi.Response` | fastapi.Response |
| `external-call::dep:fastapi.encoders.jsonable_encoder` | fastapi.encoders.jsonable_encoder |

## Connected Communities

- **modules/events +8 dirs** (3 cross-edges)
- **app/core +4 dirs** (2 cross-edges)
- **modules/events +4 dirs · sqlalchemy.text** (2 cross-edges)
- **. +10 dirs** (2 cross-edges)
- **. +1 dirs · insert** (1 cross-edges)
- **. +2 dirs · _reject** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-95")
explore(operation:"context", task:"understand . +3 dirs · json_response", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
