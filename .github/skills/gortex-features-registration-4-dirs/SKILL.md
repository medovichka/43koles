---
name: gortex-features-registration-4-dirs
description: "Work in the features/registration +4 dirs area — 61 symbols across 6 files (82% cohesion)"
---

# features/registration +4 dirs

61 symbols | 6 files | 82% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `frontend/src/features/event-page/api.ts`
- `frontend/src/features/registration/RegistrationCard.tsx`
- `frontend/src/features/registration/state.ts`
- `frontend/src/features/results/ResultsTab.tsx`
- `frontend/src/shared/api/client.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | find |
| `frontend/src/features/event-page/api.ts` | qc, useRegister, slug, useCancelRegistration, qc, ... |
| `frontend/src/features/registration/RegistrationCard.tsx` | avail, myDistance, loc, loginHref, state, ... |
| `frontend/src/features/registration/state.ts` | Availability, availability, distanceAvailability, free, submitLabel, ... |
| `frontend/src/features/results/ResultsTab.tsx` | dist, km |
| `frontend/src/shared/api/client.ts` | field, fieldMessage |

## Entry Points

- `frontend/src/features/registration/RegistrationCard.tsx::RegistrationCard`
- `frontend/src/features/registration/RegistrationCard.tsx::submit`

## Connected Communities

- **shared/ui +8 dirs** (3 cross-edges)
- **shared/lib · formatDateRange** (2 cross-edges)
- **features/profile +8 dirs** (2 cross-edges)
- **shared/lib +1 dirs** (1 cross-edges)
- **features/event-page +2 dirs · formatKm** (1 cross-edges)
- **features/elevation-chart +6 dirs** (1 cross-edges)
- **features/registration +1 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-135")
explore(operation:"context", task:"understand features/registration +4 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"frontend/src/features/registration/RegistrationCard.tsx::RegistrationCard"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
