---
name: gortex-app-geo-4-dirs
description: "Work in the app/geo +4 dirs area — 87 symbols across 13 files (78% cohesion)"
---

# app/geo +4 dirs

87 symbols | 13 files | 78% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/geo/analysis.py`
- `backend/app/geo/gpx.py`
- `backend/app/geo/haversine.py`
- `backend/app/geo/simplify.py`
- `backend/app/integrations/valhalla.py`
- `backend/app/modules/events/domain.py`
- `backend/tests/unit/test_core.py`
- `backend/tests/unit/test_events_domain.py`
- `backend/tests/unit/test_geo.py`
- `backend/tests/unit/test_routing_pure.py`
- `external-call::dep:defusedxml.ElementTree`
- `external-call::stdlib:pytest`

## Key Files

| File | Symbols |
|------|---------|
| `` | rsplit, ceil, pop |
| `backend/app/geo/analysis.py` | points, analyze_track, external_ele, TrackAnalysis, needs_external_elevation, ... |
| `backend/app/geo/gpx.py` | GeoError, __init__, details, name, ParsedGpx, ... |
| `backend/app/geo/haversine.py` | points, value, round_km, path_length_km, cumulative_km, ... |
| `backend/app/geo/simplify.py` | max_points, decimate_profile, profile |
| `backend/app/integrations/valhalla.py` | decode_polyline6, encoded |
| `backend/app/modules/events/domain.py` | status, changed_fields, check_edit |
| `backend/tests/unit/test_core.py` | pw, test_weak_passwords_rejected |
| `backend/tests/unit/test_events_domain.py` | test_published_descriptive_edit_is_free_critical_is_reported, status, action, test_draft_and_rejected_fully_editable, test_invalid_transitions_raise_409, ... |
| `backend/tests/unit/test_geo.py` | points, test_ascent_within_10_percent_on_noisy_climb, test_trksegs_are_glued, test_invalid_gpx_rejected, lat0, ... |
| `backend/tests/unit/test_routing_pure.py` | test_polyline6_known_vector, test_polyline6_roundtrip_with_negative_and_large_deltas |
| `external-call::dep:defusedxml.ElementTree` | defusedxml.ElementTree |
| `external-call::stdlib:pytest` | pytest |

## Connected Communities

- **modules/events +8 dirs** (18 cross-edges)
- **. +10 dirs** (3 cross-edges)
- **app/geo +2 dirs** (3 cross-edges)
- **. +2 dirs · douglas_peucker** (2 cross-edges)
- **app/core +4 dirs** (1 cross-edges)
- **modules/files +3 dirs** (1 cross-edges)
- **. +1 dirs · grades** (1 cross-edges)
- **modules/routes +5 dirs** (1 cross-edges)
- **. +1 dirs · median_filter** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-58")
explore(operation:"context", task:"understand app/geo +4 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
