---
name: gortex-shared-api-2-dirs
description: "Work in the shared/api +2 dirs area — 59 symbols across 5 files (84% cohesion)"
---

# shared/api +2 dirs

59 symbols | 5 files | 84% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `frontend/src/shared/api/client.ts`
- `frontend/src/shared/api/session.ts`
- `frontend/src/shared/api/types.ts`
- `frontend/tests/client.test.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | finally |
| `frontend/src/shared/api/client.ts` | extra, code, path, e, opts, ... |
| `frontend/src/shared/api/session.ts` | initSession, s |
| `frontend/src/shared/api/types.ts` | FieldError |
| `frontend/tests/client.test.ts` | status, code, body, headers, json, ... |

## Connected Communities

- **. +4 dirs · map** (2 cross-edges)
- **. +2 dirs · readCookie** (2 cross-edges)
- **features/profile +8 dirs** (1 cross-edges)
- **features/events-board +3 dirs · get** (1 cross-edges)
- **. +1 dirs · buildQuery** (1 cross-edges)
- **shared/ui +4 dirs** (1 cross-edges)
- **. +4 dirs · checkPassword** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-161")
explore(operation:"context", task:"understand shared/api +2 dirs", format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
