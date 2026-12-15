# Локальная Valhalla — настоящая маршрутизация по дорогам

В dev-окружении поднимается **настоящая Valhalla**. В рабочем стеке это compose-сервис `valhalla`
(образ `ghcr.io/gis-ops/docker-valhalla/valhalla:latest`), доступный api как `http://valhalla:8002`.
Граф собран из OSM-выреза Кировской области; высоты — из SRTM (лежат в `data/valhalla/elevation_data`).

## Запуск

```bash
./scripts/up.sh              # весь стек, включая Valhalla (собирает данные, если их нет)
docker compose up -d valhalla   # только Valhalla (если данные уже в data/valhalla/)
```

Проверка: `curl -s localhost:8002/status` через контейнер:
`docker compose exec valhalla curl -s http://localhost:8002/status`.

## Что где лежит

| Артефакт | Где | Размер |
|---|---|---|
| PBF Поволжья (исходник, опционально) | `data/osm/volga-fed-district-latest.osm.pbf` | 745 МБ |
| Вырез региона (bbox `46.0,55.8,54.2,61.3`) | `data/valhalla/kirov.osm.pbf` | 130 МБ |
| Собранный граф | `data/valhalla/valhalla_tiles.tar` | 62 МБ |
| Граф (распакованный), конфиг, хэши | `data/valhalla/valhalla_tiles/`, `valhalla.json`, `file_hashes.txt` | — |
| Высоты (SRTM .hgt) | `data/valhalla/elevation_data/` | 693 МБ |
| Админ-данные, таймзоны | `data/valhalla/admin_data`, `timezone_data` | — |

bbox выреза — `46.0,55.8,54.2,61.3` (Кировская область, совпадает с `scripts/up.sh` и
`K43_ROUTING_BOUNDS`).

## Как пересобрать граф

```bash
./scripts/up.sh --rebuild-valhalla    # удалит граф; compose-сервис valhalla соберёт его заново
```

## Битые высоты: «Corrupt elevation data: …/*.hgt»

В логах Valhalla `Corrupt elevation data: /custom_files/elevation_data/…hgt` означает обрезанный/повреждённый
SRTM-файл. Починка: удалить битые `.hgt` из `data/valhalla/elevation_data/` и пересобрать:

```bash
ls -l data/valhalla/elevation_data/N56/*.hgt     # нормальный размер 25 934 402 байта
rm data/valhalla/elevation_data/N56/N56E049.hgt  # битый файл
./scripts/up.sh --rebuild-valhalla
```

Даже если высоты так и не поднимутся, бэкенд считает их через Open-Meteo Elevation API (fallback),
поэтому набор высоты и `grades_100m` в маршрутах останутся корректными.

## Создание организатора

```bash
docker compose exec api python cli.py create-organizer --email org@example.ru --password 'StrongPassword123!'
# локально (без Docker)
backend/.venv/bin/python backend/cli.py create-organizer --email org@example.ru --password 'StrongPassword123!'
```

То же самое можно сделать в админке: «Модерация → Пользователи → Создать организатора / участника».
Роль `admin` через веб-интерфейс не назначается (только `cli.py create-admin`).

## Ограничения

- Вырез покрывает **Кировскую область**; точки вне `K43_ROUTING_BOUNDS` вернут `422 route_out_of_bounds`.
- `data/` в `.gitignore` — в репозиторий не попадает; на новом сервере `./scripts/up.sh` соберёт данные
  заново или примет их из `DATA_SRC=/путь/к/data ./scripts/up.sh`.
