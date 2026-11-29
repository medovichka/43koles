---
name: gortex-shared-ui-4-dirs
description: "Work in the shared/ui +4 dirs area — 94 symbols across 6 files (79% cohesion)"
---

# shared/ui +4 dirs

94 symbols | 6 files | 79% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `frontend/src/features/route-editor/model.ts`
- `frontend/src/shared/lib/coords.ts`
- `frontend/src/shared/ui/overlays.tsx`
- `frontend/src/shared/ui/toast.tsx`
- `frontend/tests/tokens.test.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | slice, matchAll, ok, filter, reverse, ... |
| `frontend/src/features/route-editor/model.ts` | validCoord, s, s, PointKind, setMode, ... |
| `frontend/src/shared/lib/coords.ts` | parts, raw, parseBbox |
| `frontend/src/shared/ui/overlays.tsx` | TabsProps, Tabs, props, TabItem |
| `frontend/src/shared/ui/toast.tsx` | ToastRegion |
| `frontend/tests/tokens.test.ts` | body, selector, vars, block, start, ... |

## Connected Communities

- **. +4 dirs · map** (4 cross-edges)
- **features/profile +8 dirs** (3 cross-edges)
- **features/events-board +5 dirs** (2 cross-edges)
- **features/events-board +4 dirs** (1 cross-edges)
- **. +2 dirs · setPoints** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-152")
explore(operation:"context", task:"understand shared/ui +4 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
