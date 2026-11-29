# Локальная Valhalla — настоящая маршрутизация по дорогам

В dev-окружении поднимается **настоящая Valhalla** через rootless `podman` (без Docker-демона и без root).
Граф собран из OSM-выреза вокруг Кировской области; высоты — из SRTM (скачиваются Valhalla сама).

## Запуск

```bash
./scripts/valhalla-up.sh      # поднять (готовый граф → несколько секунд)
./scripts/valhalla-down.sh    # остановить
podman logs -f kolesa-valhalla
```

Проверка: `curl -s localhost:8002/status` → 200; `curl -s localhost:8000/readyz` → `"valhalla": true`.

## Что уже сделано

| Артефакт | Где | Размер |
|---|---|---|
| PBF Поволжья (исходник) | `data/osm-full/volga-fed-district-latest.osm.pbf` | 745 МБ |
| Вырез региона | `data/valhalla/kirov.osm.pbf` | 130 МБ |
| Собранный граф | `data/valhalla/valhalla_tiles.tar` | 62 МБ |
| Админ-данные, таймзоны | `data/valhalla/admin_data`, `timezone_data` | — |

bbox выреза — `46.5,56.5,52.5,60.0` (Киров и окрестности в пределах `K43_ROUTING_BOUNDS`).

## Как пересобрать граф

```bash
# 1) новый вырез области (bbox можно передать аргументом --bbox west,south,east,north)
backend/.venv/bin/python backend/scripts/extract_region_pbf.py \
  --src data/osm-full/volga-fed-district-latest.osm.pbf \
  --dst data/valhalla/kirov.osm.pbf --bbox 46.5,56.5,52.5,60.0

# 2) пересборка: удалить старые тайлы и поднять контейнер — он соберёт заново
rm -rf data/valhalla/valhalla_tiles data/valhalla/valhalla_tiles.tar \
       data/valhalla/admin_data data/valhalla/timezone_data data/valhalla/file_hashes.txt
./scripts/valhalla-up.sh
```

## Требования

- `podman` (rootless работает из коробки): `sudo pacman -S podman`
- `python-osmium` в venv бэкенда — для выреза PBF без `osmium-tool`:
  `backend/.venv/bin/python -m pip install osmium` (уже установлен)

## Ограничения

- Вырез покрывает **Киров и окрестности**; точки вне `K43_ROUTING_BOUNDS` вернут `422 route_out_of_bounds`.
- Для всей Кировской области с buffer смежных регионов: пересобери вырез с
  `--bbox 44.0,54.5,56.0,62.5` — граф станет ~380 МБ исходника и сборка займёт ~15 минут.
- `data/` в `.gitignore` — 1,8 ГБ в репозиторий не попадает.
