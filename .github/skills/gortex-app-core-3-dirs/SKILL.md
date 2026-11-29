---
name: gortex-app-core-3-dirs
description: "Work in the app/core +3 dirs area — 50 symbols across 7 files (71% cohesion)"
---

# app/core +3 dirs

50 symbols | 7 files | 71% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/core/cache.py`
- `backend/app/core/ids.py`
- `backend/app/core/rate_limit.py`
- `backend/app/modules/auth/service.py`
- `backend/app/modules/users/repository.py`
- `backend/app/modules/users/service.py`

## Key Files

| File | Symbols |
|------|---------|
| `` | sha256, time, urandom |
| `backend/app/core/cache.py` | set_json, ns, get_json, key, value, ... |
| `backend/app/core/ids.py` | _uuid7 |
| `backend/app/core/rate_limit.py` | email, LoginThrottle, fail, _key, email, ... |
| `backend/app/modules/auth/service.py` | __init__, users, cache, settings, session |
| `backend/app/modules/users/repository.py` | auth_state, user_id |
| `backend/app/modules/users/service.py` | cache, session, user_id, auth_key, get_auth_state, ... |

## Entry Points

- `backend/app/core/rate_limit.py::LoginThrottle.check`

## Connected Communities

- **. +10 dirs** (3 cross-edges)
- **modules/events +8 dirs** (2 cross-edges)
- **. +3 dirs · json_response** (2 cross-edges)
- **. +1 dirs · insert** (2 cross-edges)
- **. +2 dirs · _reject** (1 cross-edges)
- **modules/users +3 dirs** (1 cross-edges)
- **modules/events +4 dirs · sqlalchemy.text** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-31")
explore(operation:"context", task:"understand app/core +3 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"backend/app/core/rate_limit.py::LoginThrottle.check"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
