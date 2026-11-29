---
name: gortex-features-profile-8-dirs
description: "Work in the features/profile +8 dirs area — 138 symbols across 21 files (80% cohesion)"
---

# features/profile +8 dirs

138 symbols | 21 files | 80% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `frontend/src/features/auth/AuthLayout.tsx`
- `frontend/src/features/events-board/filters.ts`
- `frontend/src/features/profile/NotificationsTab.tsx`
- `frontend/src/features/profile/OrganizerApplyCard.tsx`
- `frontend/src/features/profile/ProfileTab.tsx`
- `frontend/src/features/profile/SecurityTab.tsx`
- `frontend/src/features/profile/api.ts`
- `frontend/src/pages/EventPage.tsx`
- `frontend/src/pages/MePage.tsx`
- `frontend/src/pages/auth/ForgotPasswordPage.tsx`
- `frontend/src/pages/auth/LoginPage.tsx`
- `frontend/src/pages/auth/RegisterPage.tsx`
- `frontend/src/pages/auth/ResetPasswordPage.tsx`
- `frontend/src/pages/auth/VerifyEmailPage.tsx`
- `frontend/src/shared/lib/forms.ts`
- `frontend/src/shared/ui/button.tsx`
- `frontend/src/shared/ui/display.tsx`
- `frontend/src/shared/ui/fields.tsx`
- `frontend/src/shared/ui/icon.tsx`
- `frontend/tests/format.test.ts`

## Key Files

| File | Symbols |
|------|---------|
| `` | replace, error, sort, isArray, values |
| `frontend/src/features/auth/AuthLayout.tsx` | props, AuthLayout |
| `frontend/src/features/events-board/filters.ts` | uniq, f, archived, x, x, ... |
| `frontend/src/features/profile/NotificationsTab.tsx` | copied, inbox, vk, onError, code, ... |
| `frontend/src/features/profile/OrganizerApplyCard.tsx` | sent, open, setOpen, setBusy, setText, ... |
| `frontend/src/features/profile/ProfileTab.tsx` | submit, avatar, u, onError, avatarError, ... |
| `frontend/src/features/profile/SecurityTab.tsx` | s, changePassword, changePassword, logoutAll, del, ... |
| `frontend/src/features/profile/api.ts` | useUpdateProfile, useInbox, qc, useVkLink, useAvatar |
| `frontend/src/pages/EventPage.tsx` | t, tab |
| `frontend/src/pages/MePage.tsx` | tab, tab, t, MePage, sp, ... |
| `frontend/src/pages/auth/ForgotPasswordPage.tsx` | submit, form, setSent, sent, ForgotPasswordPage |
| `frontend/src/pages/auth/LoginPage.tsx` | LoginPage, sp, form, submit, navigate |
| `frontend/src/pages/auth/RegisterPage.tsx` | RegisterPage, form, navigate, submit |
| `frontend/src/pages/auth/ResetPasswordPage.tsx` | ResetPasswordPage, token, navigate, sp, form, ... |
| `frontend/src/pages/auth/VerifyEmailPage.tsx` | token |
| `frontend/src/shared/lib/forms.ts` | set, values, formError, setErrors, T, ... |
| `frontend/src/shared/ui/button.tsx` | Button, rest, l, props |
| `frontend/src/shared/ui/display.tsx` | rest, Card, l, props |
| `frontend/src/shared/ui/fields.tsx` | DateRange, props, DateRangeProps, TextField, props |
| `frontend/src/shared/ui/icon.tsx` | cx, c, cy, r |
| `frontend/tests/format.test.ts` | s, flat |

## Entry Points

- `frontend/src/pages/auth/RegisterPage.tsx::RegisterPage`
- `frontend/src/features/profile/ProfileTab.tsx::ProfileTab`
- `frontend/src/features/profile/SecurityTab.tsx::SecurityTab`
- `frontend/src/features/profile/NotificationsTab.tsx::NotificationsTab`
- `frontend/src/features/profile/OrganizerApplyCard.tsx::OrganizerApplyCard`

## Connected Communities

- **shared/ui +8 dirs** (9 cross-edges)
- **. +2 dirs · hasRole** (2 cross-edges)
- **shared/lib · formatDateRange** (2 cross-edges)
- **. +1 dirs · buildQuery** (1 cross-edges)
- **pages/auth +1 dirs** (1 cross-edges)
- **. +3 dirs · trim** (1 cross-edges)
- **features/events-board +1 dirs · ArchivePage** (1 cross-edges)
- **features/profile +7 dirs** (1 cross-edges)
- **. +4 dirs · checkPassword** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-214")
explore(operation:"context", task:"understand features/profile +8 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"frontend/src/pages/auth/RegisterPage.tsx::RegisterPage"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
