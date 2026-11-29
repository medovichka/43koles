---
name: gortex-shared-ui-8-dirs
description: "Work in the shared/ui +8 dirs area — 187 symbols across 26 files (76% cohesion)"
---

# shared/ui +8 dirs

187 symbols | 26 files | 76% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `frontend/src/app/guards.tsx`
- `frontend/src/app/layout/Shell.tsx`
- `frontend/src/app/routes.tsx`
- `frontend/src/app/title.ts`
- `frontend/src/features/event-page/ParticipantsTab.tsx`
- `frontend/src/features/event-page/api.ts`
- `frontend/src/features/profile/FavoritesTab.tsx`
- `frontend/src/features/profile/RegistrationsTab.tsx`
- `frontend/src/features/profile/api.ts`
- `frontend/src/pages/AdminPage.tsx`
- `frontend/src/pages/NotFoundPage.tsx`
- `frontend/src/pages/OrganizerEventPage.tsx`
- `frontend/src/pages/OrganizerPage.tsx`
- `frontend/src/pages/RouteEditorPage.tsx`
- `frontend/src/pages/auth/VerifyEmailPage.tsx`
- `frontend/src/shared/api/session.ts`
- `frontend/src/shared/ui/button.tsx`
- `frontend/src/shared/ui/cn.ts`
- `frontend/src/shared/ui/display.tsx`
- `frontend/src/shared/ui/dropzone.tsx`
- `frontend/src/shared/ui/fields.tsx`
- `frontend/src/shared/ui/icon.tsx`
- `frontend/src/shared/ui/overlays.tsx`
- `frontend/src/shared/ui/table.tsx`
- `frontend/src/shared/ui/toast.tsx`

## Key Files

| File | Symbols |
|------|---------|
| `` | flatMap, findIndex, size, endsWith, catch |
| `frontend/src/app/guards.tsx` | props, RequireRole, PageFallback, loc |
| `frontend/src/app/layout/Shell.tsx` | items, NavItem, Logo, loc, resend, ... |
| `frontend/src/app/routes.tsx` | preloadRoute, path, href |
| `frontend/src/app/title.ts` | title, usePageTitle |
| `frontend/src/features/event-page/ParticipantsTab.tsx` | head, distance, setDistance, ParticipantsTab, all, ... |
| `frontend/src/features/event-page/api.ts` | useParticipantsQuery, enabled, id |
| `frontend/src/features/profile/FavoritesTab.tsx` | FavoritesTab, q, items |
| `frontend/src/features/profile/RegistrationsTab.tsx` | cancel, items, setBusy, qc, toCancel, ... |
| `frontend/src/features/profile/api.ts` | status, useMyRegistrations, useMyFavorites |
| `frontend/src/pages/AdminPage.tsx` | AdminPage |
| `frontend/src/pages/NotFoundPage.tsx` | NotFoundPage |
| `frontend/src/pages/OrganizerEventPage.tsx` | OrganizerEventPage |
| `frontend/src/pages/OrganizerPage.tsx` | OrganizerPage |
| `frontend/src/pages/RouteEditorPage.tsx` | RouteEditorPage |
| `frontend/src/pages/auth/VerifyEmailPage.tsx` | result, sp, token, VerifyEmailPage |
| `frontend/src/shared/api/session.ts` | isAuthed |
| `frontend/src/shared/ui/button.tsx` | IconButtonProps, buttonClass, Spinner, Variant, variant, ... |
| `frontend/src/shared/ui/cn.ts` | parts, cn |
| `frontend/src/shared/ui/display.tsx` | props, tone, message, iconColor, ErrorState, ... |
| `frontend/src/shared/ui/dropzone.tsx` | file, name, setOver, FileDropzoneProps, props, ... |
| `frontend/src/shared/ui/fields.tsx` | i, TextArea, CheckboxProps, SelectField, SegmentedProps, ... |
| `frontend/src/shared/ui/icon.tsx` | IconProps, props, Icon, IconName, rest, ... |
| `frontend/src/shared/ui/overlays.tsx` | props, Dialog, DialogProps, ConfirmDialogProps, Drawer, ... |
| `frontend/src/shared/ui/table.tsx` | props, T, DataTable |
| `frontend/src/shared/ui/toast.tsx` | dismiss, props, id, ToastView |

## Entry Points

- `frontend/src/features/profile/RegistrationsTab.tsx::RegistrationsTab`
- `frontend/src/features/event-page/ParticipantsTab.tsx::ParticipantsTab`
- `frontend/src/shared/ui/dropzone.tsx::FileDropzone`

## Connected Communities

- **shared/ui +4 dirs** (5 cross-edges)
- **features/events-board +4 dirs** (2 cross-edges)
- **. +2 dirs · hasRole** (2 cross-edges)
- **. +2 dirs · readCookie** (1 cross-edges)
- **features/profile +7 dirs** (1 cross-edges)
- **shared/lib · formatDateRange** (1 cross-edges)
- **features/elevation-chart +6 dirs** (1 cross-edges)
- **features/events-board +5 dirs** (1 cross-edges)
- **shared/ui · show** (1 cross-edges)
- **features/profile +1 dirs · updateUser** (1 cross-edges)
- **. +4 dirs · checkPassword** (1 cross-edges)
- **features/registration +4 dirs** (1 cross-edges)
- **. +4 dirs · map** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-218")
explore(operation:"context", task:"understand shared/ui +8 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"frontend/src/features/profile/RegistrationsTab.tsx::RegistrationsTab"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
