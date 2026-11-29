---
name: gortex-features-events-board-5-dirs
description: "Work in the features/events-board +5 dirs area — 53 symbols across 9 files (81% cohesion)"
---

# features/events-board +5 dirs

53 symbols | 9 files | 81% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `frontend/src/features/events-board/EventTimeline.tsx`
- `frontend/src/features/events-board/FiltersPanel.tsx`
- `frontend/src/features/events-board/api.ts`
- `frontend/src/features/events-board/filters.ts`
- `frontend/src/features/profile/RegistrationsTab.tsx`
- `frontend/src/shared/api/keys.ts`
- `frontend/src/shared/ui/display.tsx`
- `frontend/vite.config.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | includes |
| `frontend/src/features/events-board/EventTimeline.tsx` | EventTimelineProps |
| `frontend/src/features/events-board/FiltersPanel.tsx` | onSearch, v, now, open, years, ... |
| `frontend/src/features/events-board/api.ts` | useDictionaries |
| `frontend/src/features/events-board/filters.ts` | Sort, toggle, yearSpan, Surface, activeYear, ... |
| `frontend/src/features/profile/RegistrationsTab.tsx` | canCancel, r |
| `frontend/src/shared/api/keys.ts` | f, events.board, f, events.map, bbox |
| `frontend/src/shared/ui/display.tsx` | l, rest, props, Chip |
| `frontend/vite.config.ts` | id, output.manualChunks |

## Entry Points

- `frontend/src/features/events-board/FiltersPanel.tsx::FiltersPanel`

## Connected Communities

- **features/events-board +1 dirs · presetRange** (2 cross-edges)
- **shared/ui +8 dirs** (2 cross-edges)
- **. +4 dirs · map** (2 cross-edges)
- **shared/ui +4 dirs** (2 cross-edges)
- **. +3 dirs · trim** (1 cross-edges)
- **features/elevation-chart +6 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-122")
explore(operation:"context", task:"understand features/events-board +5 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"frontend/src/features/events-board/FiltersPanel.tsx::FiltersPanel"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
