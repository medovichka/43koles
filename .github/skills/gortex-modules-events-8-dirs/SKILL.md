---
name: gortex-modules-events-8-dirs
description: "Work in the modules/events +8 dirs area — 160 symbols across 24 files (76% cohesion)"
---

# modules/events +8 dirs

160 symbols | 24 files | 76% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/core/config.py`
- `backend/app/core/http_cache.py`
- `backend/app/core/security.py`
- `backend/app/geo/elevation.py`
- `backend/app/geo/gpx.py`
- `backend/app/integrations/valhalla.py`
- `backend/app/modules/events/domain.py`
- `backend/app/modules/events/filters.py`
- `backend/app/modules/events/ics.py`
- `backend/app/modules/events/repository.py`
- `backend/app/modules/events/router.py`
- `backend/app/modules/events/service.py`
- `backend/app/modules/registrations/calendar_token.py`
- `backend/app/modules/registrations/csv_export.py`
- `backend/app/modules/registrations/repository.py`
- `backend/app/modules/users/repository.py`
- `backend/migrations/_sql.py`
- `backend/tests/unit/test_core.py`
- `backend/tests/unit/test_events_domain.py`
- `backend/tests/unit/test_events_filters.py`
- `backend/tests/unit/test_geo.py`
- `backend/tests/unit/test_ics.py`
- `backend/tests/unit/test_registrations_domain.py`

## Key Files

| File | Symbols |
|------|---------|
| `` | endswith, findall, loads, insert, escape, ... |
| `backend/app/core/config.py` | routing_bbox, _load_file_secrets |
| `backend/app/core/http_cache.py` | etag, _matches, header |
| `backend/app/core/security.py` | validate_password_strength, email, password, names |
| `backend/app/geo/elevation.py` | step_m, ele, ele, fill_gaps, ele, ... |
| `backend/app/geo/gpx.py` | name, text, to_gpx_xml, points, _float, ... |
| `backend/app/integrations/valhalla.py` | encode_polyline6, coords |
| `backend/app/modules/events/domain.py` | start_at, deadline, phases, archived, validate_dates, ... |
| `backend/app/modules/events/filters.py` | q, prefix_tsquery, build_where, f, EventFilters, ... |
| `backend/app/modules/events/ics.py` | value, events, now, e, base_url, ... |
| `backend/app/modules/events/repository.py` | user_id, limit, limit, cursor, list_page, ... |
| `backend/app/modules/events/router.py` | svc, body, request, limit, status, ... |
| `backend/app/modules/events/service.py` | load, load |
| `backend/app/modules/registrations/calendar_token.py` | parse_user_id, token |
| `backend/app/modules/registrations/csv_export.py` | value, safe_cell |
| `backend/app/modules/registrations/repository.py` | distance_id, my_list, q, status, limit, ... |
| `backend/app/modules/users/repository.py` | role, search, q, blocked, limit, ... |
| `backend/migrations/_sql.py` | script, split_sql |
| `backend/tests/unit/test_core.py` | test_strong_password_ok, test_sql_splitter_keeps_dollar_blocks_and_comments |
| `backend/tests/unit/test_events_domain.py` | test_date_validation, test_phase_filter_sql_covers_every_phase_and_rejects_unknown |
| `backend/tests/unit/test_events_filters.py` | test_unknown_phase_rejected, test_default_board_filter, test_archived_none_removes_archive_filter, test_all_filters_use_bind_parameters_only, test_prefix_tsquery_is_injection_safe, ... |
| `backend/tests/unit/test_geo.py` | test_ascent_hysteresis_ignores_noise_but_keeps_real_climbs, test_fill_gaps_and_resample |
| `backend/tests/unit/test_ics.py` | test_escape_text, test_calendar_structure, test_fold_respects_75_octets_and_utf8, test_utc_conversion |
| `backend/tests/unit/test_registrations_domain.py` | test_csv_injection_neutralised, safe, raw |

## Entry Points

- `backend/app/modules/registrations/repository.py::RegistrationRepository.organizer_list`
- `backend/app/modules/events/service.py::load_L134`

## Connected Communities

- **modules/events +4 dirs · sqlalchemy.text** (10 cross-edges)
- **. +10 dirs** (8 cross-edges)
- **app/geo +4 dirs** (4 cross-edges)
- **. +1 dirs · insert** (2 cross-edges)
- **app/core +2 dirs** (2 cross-edges)
- **app/integrations +3 dirs** (2 cross-edges)
- **modules/events +4 dirs · _detail** (1 cross-edges)
- **modules/events +1 dirs · phase** (1 cross-edges)
- **app/core +4 dirs** (1 cross-edges)
- **. +1 dirs · build** (1 cross-edges)
- **. +1 dirs · _ele_at** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-63")
explore(operation:"context", task:"understand modules/events +8 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"backend/app/modules/registrations/repository.py::RegistrationRepository.organizer_list"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
