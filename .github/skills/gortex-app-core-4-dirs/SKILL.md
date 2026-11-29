---
name: gortex-app-core-4-dirs
description: "Work in the app/core +4 dirs area — 202 symbols across 17 files (82% cohesion)"
---

# app/core +4 dirs

202 symbols | 17 files | 82% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/api_deps.py`
- `backend/app/core/audit.py`
- `backend/app/core/errors.py`
- `backend/app/core/ids.py`
- `backend/app/core/markdown.py`
- `backend/app/core/principal.py`
- `backend/app/core/text.py`
- `backend/app/modules/events/domain.py`
- `backend/app/modules/events/policies.py`
- `backend/app/modules/events/repository.py`
- `backend/app/modules/events/router.py`
- `backend/app/modules/events/schemas.py`
- `backend/app/modules/events/service.py`
- `backend/tests/unit/test_events_domain.py`
- `external-call::dep:uuid_utils.compat.uuid7`
- `external-call::stdlib:nh3`

## Key Files

| File | Symbols |
|------|---------|
| `` | uuid.uuid4, keys, uuid4 |
| `backend/app/api_deps.py` | request, client_ip |
| `backend/app/core/audit.py` | ip, session, actor_id, entity_type, action, ... |
| `backend/app/core/errors.py` | not_found, what |
| `backend/app/core/ids.py` | new_id |
| `backend/app/core/markdown.py` | source, render_markdown |
| `backend/app/core/principal.py` | Principal, is_admin, has_role, minimum |
| `backend/app/core/text.py` | clean_str, value |
| `backend/app/modules/events/domain.py` | status, action, transition |
| `backend/app/modules/events/policies.py` | organizer_id, collab_role, cap, organizer_id, has_cap, ... |
| `backend/app/modules/events/repository.py` | list_announcements, v, slug_exists, user_id, event_id, ... |
| `backend/app/modules/events/router.py` | get_events_service, create_event, event_id, event_calendar, principal, ... |
| `backend/app/modules/events/schemas.py` | EventUpdateIn, OrganizerEventOut, CancelIn, _EventFields, EventCreateIn, ... |
| `backend/app/modules/events/service.py` | cap, organizer_get, domain_can_view, a, submit, ... |
| `backend/tests/unit/test_events_domain.py` | action, new, test_stranger_cannot_see_foreign_draft_but_sees_public, status, test_valid_transitions, ... |
| `external-call::dep:uuid_utils.compat.uuid7` | uuid_utils.compat.uuid7 |
| `external-call::stdlib:nh3` | nh3 |

## Entry Points

- `backend/app/modules/events/service.py::EventsService.moderate`
- `backend/tests/unit/test_events_domain.py::test_capability_matrix`

## Connected Communities

- **. +10 dirs** (22 cross-edges)
- **modules/events +8 dirs** (9 cross-edges)
- **modules/events +4 dirs · sqlalchemy.text** (6 cross-edges)
- **modules/events · organizer_list** (2 cross-edges)
- **. +3 dirs · json_response** (2 cross-edges)
- **modules/events +4 dirs · _detail** (2 cross-edges)
- **app/core +2 dirs** (2 cross-edges)
- **app/core +6 dirs** (1 cross-edges)
- **modules/weather +4 dirs** (1 cross-edges)
- **. +2 dirs · slugify** (1 cross-edges)
- **. +1 dirs · insert** (1 cross-edges)
- **. +3 dirs · prometheus_metrics** (1 cross-edges)
- **app/geo +4 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-13")
explore(operation:"context", task:"understand app/core +4 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"backend/app/modules/events/service.py::EventsService.moderate"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
