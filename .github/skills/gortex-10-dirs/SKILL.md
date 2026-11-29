---
name: gortex-10-dirs
description: "Work in the . +10 dirs area — 232 symbols across 33 files (77% cohesion)"
---

# . +10 dirs

232 symbols | 33 files | 77% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/api_deps.py`
- `backend/app/core/errors.py`
- `backend/app/core/orm.py`
- `backend/app/core/principal.py`
- `backend/app/core/problem.py`
- `backend/app/core/security.py`
- `backend/app/core/text.py`
- `backend/app/integrations/valhalla.py`
- `backend/app/main.py`
- `backend/app/modules/auth/deps.py`
- `backend/app/modules/auth/models.py`
- `backend/app/modules/auth/repository.py`
- `backend/app/modules/auth/router.py`
- `backend/app/modules/auth/service.py`
- `backend/app/modules/events/filters.py`
- `backend/app/modules/events/router.py`
- `backend/app/modules/files/magic.py`
- `backend/app/modules/files/repository.py`
- `backend/app/modules/files/service.py`
- `backend/app/modules/routes/service.py`
- `backend/app/modules/users/models.py`
- `backend/app/modules/users/repository.py`
- `backend/app/modules/users/service.py`
- `backend/cli.py`
- `backend/tests/unit/test_core.py`
- `external-call::dep:app.integrations.vk.VkIdClient`
- `external-call::dep:argon2.PasswordHasher`
- `external-call::dep:fastapi.Depends`
- `external-call::dep:fastapi.FastAPI`
- `external-call::dep:sqlalchemy.select`
- `external-call::dep:sqlalchemy.update`
- `external-call::stdlib:jwt`

## Key Files

| File | Symbols |
|------|---------|
| `` | secrets, lower, token_urlsafe, values, choice, ... |
| `backend/app/api_deps.py` | settings, session, require_user, require_role, dependency, ... |
| `backend/app/core/errors.py` | __init__, validation_error, detail, message, errors, ... |
| `backend/app/core/orm.py` | Base |
| `backend/app/core/principal.py` | role_at_least, role, minimum |
| `backend/app/core/problem.py` | install_error_handlers, app |
| `backend/app/core/security.py` | origin_allowed, origin, verify_password, sha256_hex, value, ... |
| `backend/app/core/text.py` | utcnow |
| `backend/app/integrations/valhalla.py` | status |
| `backend/app/main.py` | create_app |
| `backend/app/modules/auth/deps.py` | settings, request, csrf_protected |
| `backend/app/modules/auth/models.py` | RefreshToken, OneTimeToken |
| `backend/app/modules/auth/repository.py` | purpose, consume_one_time, token_hash, purpose, get_refresh_for_update, ... |
| `backend/app/modules/auth/router.py` | bg, resend_email, files, user, get_auth_service, ... |
| `backend/app/modules/auth/service.py` | refresh, client, vk_exchange, logout, new, ... |
| `backend/app/modules/events/filters.py` | value, parse_bbox |
| `backend/app/modules/events/router.py` | f, _need_user, principal |
| `backend/app/modules/files/magic.py` | data, looks_like_csv |
| `backend/app/modules/files/repository.py` | file_id, get |
| `backend/app/modules/files/service.py` | store_protocol, name, raw, limit, _check_size, ... |
| `backend/app/modules/routes/service.py` | exc, geo_error_to_app |
| `backend/app/modules/users/models.py` | User |
| `backend/app/modules/users/repository.py` | get_by_vk_id, get_by_email, user_id, add, user_id, ... |
| `backend/app/modules/users/service.py` | blocked, user_id, admin_update, invalidate_auth_state, role, ... |
| `backend/cli.py` | first_name, last_name, create_admin, password, email |
| `backend/tests/unit/test_core.py` | test_access_token_key_rotation, test_alg_none_rejected, test_tokens_are_unique_and_hashable, ok, test_unknown_error_code_rejected, ... |
| `external-call::dep:app.integrations.vk.VkIdClient` | app.integrations.vk.VkIdClient |
| `external-call::dep:argon2.PasswordHasher` | argon2.PasswordHasher |
| `external-call::dep:fastapi.Depends` | fastapi.Depends |
| `external-call::dep:fastapi.FastAPI` | fastapi.FastAPI |
| `external-call::dep:sqlalchemy.select` | sqlalchemy.select |
| `external-call::dep:sqlalchemy.update` | sqlalchemy.update |
| `external-call::stdlib:jwt` | jwt |

## Entry Points

- `backend/app/modules/users/service.py::UsersService.admin_update`

## Connected Communities

- **modules/events +8 dirs** (13 cross-edges)
- **modules/weather +4 dirs** (6 cross-edges)
- **app/integrations +3 dirs** (5 cross-edges)
- **app/core +4 dirs** (5 cross-edges)
- **app/geo +4 dirs** (4 cross-edges)
- **app/core +3 dirs** (3 cross-edges)
- **modules/files +3 dirs** (2 cross-edges)
- **modules/users** (2 cross-edges)
- **app/core +6 dirs** (2 cross-edges)
- **modules/routes +5 dirs** (2 cross-edges)
- **modules/events +4 dirs · sqlalchemy.text** (2 cross-edges)
- **modules/users +3 dirs** (2 cross-edges)
- **. +2 dirs · csrf_valid** (2 cross-edges)
- **. +2 dirs · alembic.context** (1 cross-edges)
- **. +3 dirs · json_response** (1 cross-edges)
- **app/core** (1 cross-edges)
- **. +3 dirs · _register_optional_routers** (1 cross-edges)
- **app/core +2 dirs** (1 cross-edges)
- **. +2 dirs · make_storage_key** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-9")
explore(operation:"context", task:"understand . +10 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"backend/app/modules/users/service.py::UsersService.admin_update"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
