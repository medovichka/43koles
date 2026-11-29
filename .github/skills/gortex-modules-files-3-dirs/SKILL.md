---
name: gortex-modules-files-3-dirs
description: "Work in the modules/files +3 dirs area — 67 symbols across 10 files (84% cohesion)"
---

# modules/files +3 dirs

67 symbols | 10 files | 84% cohesion

## When to Use

Use this skill when working on files in:
- ``
- `backend/app/api_deps.py`
- `backend/app/integrations/storage.py`
- `backend/app/modules/files/images.py`
- `backend/app/modules/files/magic.py`
- `backend/app/modules/files/models.py`
- `backend/app/modules/files/repository.py`
- `backend/app/modules/files/service.py`
- `external-call::dep:PIL.Image`
- `external-call::dep:PIL.ImageOps`

## Key Files

| File | Symbols |
|------|---------|
| `` | BytesIO |
| `backend/app/api_deps.py` | get_file_service, settings, session |
| `backend/app/integrations/storage.py` | get_storage, delete, key, key, url_for, ... |
| `backend/app/modules/files/images.py` | target, quality, ProcessedImage, crop, raw, ... |
| `backend/app/modules/files/magic.py` | detect_image_type, data |
| `backend/app/modules/files/models.py` | FileRecord |
| `backend/app/modules/files/repository.py` | __init__, older_than_hours, limit, add, orphans, ... |
| `backend/app/modules/files/service.py` | session, owner_id, FileService, raw, original_name, ... |
| `external-call::dep:PIL.Image` | PIL.Image |
| `external-call::dep:PIL.ImageOps` | PIL.ImageOps |

## Entry Points

- `backend/app/modules/files/repository.py::FileRepository.orphans`

## Connected Communities

- **. +10 dirs** (8 cross-edges)
- **modules/events +4 dirs · sqlalchemy.text** (1 cross-edges)
- **. +2 dirs · make_storage_key** (1 cross-edges)
- **app/core +6 dirs** (1 cross-edges)

## How to Explore

```
analyze(operation:"communities", id:"community-20")
explore(operation:"context", task:"understand modules/files +3 dirs", format:"gcx")
relations(operation:"usages", target:{symbol:"backend/app/modules/files/repository.py::FileRepository.orphans"}, format:"gcx")
```

_`format: "gcx"` returns the [GCX1 compact wire format](../../docs/wire-format.md) — round-trippable, ~27% fewer tokens than JSON. Drop it for JSON output; agents using `@gortex/wire` or the Go `github.com/gortexhq/gcx-go` package decode either._
