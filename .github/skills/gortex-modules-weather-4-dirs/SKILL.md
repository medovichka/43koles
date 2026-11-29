---
name: gortex-modules-weather-4-dirs
description: "Work in the modules/weather +4 dirs area — 149 symbols across 10 files (90% cohesion)"
---

# modules/weather +4 dirs

149 symbols | 10 files | 90% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/geo/brevet.py`
- `backend/app/integrations/open_meteo.py`
- `backend/app/modules/weather/logic.py`
- `backend/app/modules/weather/repository.py`
- `backend/app/modules/weather/router.py`
- `backend/app/modules/weather/service.py`
- `backend/tests/unit/test_weather_logic.py`
- `external-call::dep:app.core.metrics.WEATHER_CACHE`
- `external-call::dep:app.modules.weather.logic`

## Key Files

| File | Symbols |
|------|---------|
| `` | datetime.timedelta, datetime.datetime, timedelta, replace, fromisoformat |
| `backend/app/geo/brevet.py` | start_at, absolute_time, offset_min |
| `backend/app/integrations/open_meteo.py` | end_date, parse_response, payload, WeatherProvider, cells, ... |
| `backend/app/modules/weather/logic.py` | summarize, ttl_for, wmo_info, forecast_window, grid_key, ... |
| `backend/app/modules/weather/repository.py` | WeatherRepository, event_id, upsert, hourly, oldest_fetch, ... |
| `backend/app/modules/weather/router.py` | svc, get_weather_service, request, session, event_weather, ... |
| `backend/app/modules/weather/service.py` | cache, WeatherService, stale, source, warm_upcoming, ... |
| `backend/tests/unit/test_weather_logic.py` | hours, mm, ttl_h, test_grid_key_is_exact_decimal, expected, ... |
| `external-call::dep:app.core.metrics.WEATHER_CACHE` | app.core.metrics.WEATHER_CACHE |
| `external-call::dep:app.modules.weather.logic` | app.modules.weather.logic |

## Entry Points

- `backend/app/modules/weather/service.py::WeatherService.warm_upcoming`
- `backend/app/integrations/open_meteo.py::OpenMeteoClient.fetch_many`
- `backend/app/modules/weather/service.py::WeatherService.forecast`
- `backend/app/modules/weather/service.py::WeatherService.snapshot_finished`

## Connected Communities

- **modules/events +8 dirs** (11 cross-edges)
- **modules/events +4 dirs · sqlalchemy.text** (8 cross-edges)
- **. +10 dirs** (7 cross-edges)
- **. +1 dirs · insert** (2 cross-edges)
- **app/core +2 dirs** (2 cross-edges)
- **app/core +4 dirs** (2 cross-edges)
- **. +2 dirs · _post** (1 cross-edges)
- **app/core +6 dirs** (1 cross-edges)
- **. +3 dirs · json_response** (1 cross-edges)
- **. +1 dirs · __call__** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-87")
explore(operation:"context", task:"understand modules/weather +4 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"backend/app/modules/weather/service.py::WeatherService.warm_upcoming"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
