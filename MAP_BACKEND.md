# MAP_BACKEND — `backend/`

FastAPI-приложение, модульный монолит. Префикс API — `/api/v1` (`app/main.py:API_PREFIX`);
служебные `/healthz`, `/readyz`, `/metrics` — без префикса. Python 3.12, async SQLAlchemy + asyncpg,
Valkey, TaskIQ, Alembic.

Слои внутри модуля и правило зависимостей:

```
router.py     HTTP, Depends, Problem Details; без бизнес-логики
service.py    правила сценария, транзакция, аудит, постановка уведомлений
domain.py / logic.py / filters.py / policies.py    чистые правила без БД (unit-тесты)
repository.py SQL: SQLAlchemy Core/ORM, PostGIS
schemas.py    Pydantic-модели запросов/ответов (контракт)
models.py     ORM-модели (только там, где без них нельзя)
```

`app/api_deps.py` — корень композиции зависимостей: `get_cache`, `get_file_service`, `client_ip`,
`principal_optional`, `require_user`, `require_role`, `require_exact_role`, `require_verified`.
Все роутеры берут сессию/пользователя/роли отсюда, не из своих модулей.

---

## 1. Точка входа

| Файл | Назначение | Трогать, когда |
|---|---|---|
| `app/main.py` | `create_app()`: lifespan (настройка логов, argon2 cost, `Cache`, закрытие engine), middleware (`BodySizeLimit`, `RequestContext`), `install_error_handlers`, `include_routers` + `_register_optional_routers` (динамический импорт роутеров с пропуском ещё не написанных), OpenAPI `/api/openapi.json`, docs `/api/docs`, `redirect_slashes=False` (иначе цикл редиректов за TLS-прокси). | добавить модуль/роутер, поменять middleware или лимит тела |
| `app/api_deps.py` | FastAPI-зависимости и иерархия ролей для всех модулей. | новая роль/проверка доступа в роутерах |

Пустовые `__init__.py`: `app/`, `app/core/`, `app/geo/`, `app/integrations/`, `app/modules/` и во всех
модулях — маркеры пакетов, править не нужно.

---

## 2. `app/core/` — инфраструктурное ядро (без домена)

| Файл | Назначение | Трогать, когда |
|---|---|---|
| `config.py` | `Settings` (pydantic-settings, префикс `K43_`), `_load_file_secrets` (`K43_<NAME>_FILE` для Docker secrets), `get_settings()` (кэш). | новая env-переменная, смена дефолтов |
| `db.py` | `AsyncEngine`, `async_sessionmaker`, `get_session()`, `session_scope()`, `ping_db()`, `dispose_engine()`. | пул соединений, транзакционные границы |
| `orm.py` | `Base` декларативных моделей (схема живёт в SQL-миграциях, не в metadata). | новый ORM-модуль |
| `errors.py` | `AppError` + реестр кодов/HTTP-статусов (`ERRORS`, `TYPE_BASE`), хелперы `not_found`, `validation_error`. Чистый модуль. | новый код ошибки (там же тест в `test_core.py`) |
| `problem.py` | RFC 9457 `application/problem+json`: `problem_response`, глобальные обработчики, `errors[]` по полям. | формат ошибок API |
| `security.py` | argon2id (`hash_password`, `verify_password`, `password_needs_rehash`), JWT HS256 с `kid` и предыдущими ключами (`create_access_token`, `decode_access_token`), sha256, одноразовые токены, CSRF double-submit (`csrf_valid`, `new_csrf_token`), проверка Origin, словарь слабых паролей + эвристики (`validate_password_strength`). | вход, токены, пароли, CSRF |
| `rate_limit.py` | Скользящее окно в Valkey ZSET, fail-open при недоступности Valkey, `global_rate_limit` (глобальная зависимость приложения), `LoginThrottle`, `client_ip`. | лимиты, анти-брутфорс |
| `cache.py` | Обёртка над Valkey: сериализация, TTL, деградация. | новый кэшируемый ресурс |
| `http_cache.py` | HTTP-кэш-заголовки (ETag/Cache-Control) для публичных ответов. | кэш на CDN/браузере |
| `pagination.py` | Курсорная пагинация: `encode_cursor`, `decode_cursor`, `clamp_limit`. Чистые функции. | формат страниц |
| `schemas.py` | `Page[T]` (`items`, `next_cursor`, `has_more`), `build_page`. | общий конверт ответов |
| `principal.py` | `Principal`, `ROLE_LEVEL`, `role_at_least`, `role_is`. Чистый модуль. | иерархия ролей |
| `middleware.py` | `RequestContextMiddleware` (request_id, JSON access log, метрики), `BodySizeLimitMiddleware`. | логирование, лимит размера тела (GPX) |
| `logging.py` | JSON-логи, `request_id` в контексте, `redact()` (секреты, Bearer, пароли). | формат логов, новые секретные поля |
| `metrics.py` | Prometheus: латентность HTTP, деградации кэша, очередь/lag/dead outbox, кэш погоды и маршрутов. | новая метрика/алерт |
| `audit.py` | `write_audit()` — запись `audit_log` в той же транзакции, что и изменение. | новое админ-действие |
| `ids.py` | `new_id()` — UUID v7 (хронологическая локальность индексов). | не менять |
| `markdown.py` | Markdown → безопасный HTML: сырой HTML выключен в парсере + белый список nh3 (`render_markdown`). | описания событий, объявления |
| `text.py` | `transliterate`, `slugify`, `normalize_name`, `utcnow`, `clean_str`, `SLUG_RE`. | слаги, нормализация имён |
| `common_passwords.py` | `COMMON_PASSWORDS` — короткий словарь; эвристики в `security.py`. | пополнение словаря |

---

## 3. `app/geo/` — чистая геометрия (без I/O, покрыта `tests/unit/test_geo.py`)

| Файл | Назначение |
|---|---|
| `haversine.py` | `haversine_km`, `cumulative_km`, `path_length_km`, `round_km`; R = 6371.0088 км. |
| `gpx.py` | Безопасный разбор GPX: defusedxml (XXE/entity expansion), лимиты `MAX_BYTES`/`MAX_POINTS`/`MIN_POINTS`, детекция «скачков» (`JUMP_KM`), `TrackPoint`, `Waypoint`, `ParsedGpx`, `parse_gpx`, `clean_points`, `elevation_coverage`, `to_gpx_xml`. |
| `elevation.py` | Профиль высот: `fill_gaps` → `resample` (25 м) → `median_filter` (5) → `moving_average` (~100 м) → `ascent_descent` с гистерезисом 3 м → `grades` по 100 м. Все константы сверху файла. |
| `analysis.py` | Единый конвейер трека (`analyze_track`, `TrackAnalysis`): сервер всегда пересчитывает метрики сам; `height_sample_indices`, `needs_external_elevation`, `MAX_PROFILE_POINTS`. |
| `simplify.py` | Дуглас–Пекер без рекурсии (`douglas_peucker`), `simplify_preview`, `decimate_profile`. |
| `locate.py` | `locate_on_track` — привязка точки к километражу ломаной (расстановка КП/питания), `Located`. |
| `brevet.py` | Окна КП бреветов по правилам ACP: `ACP_BANDS`, `nominal_distance`, `compute_windows`, `absolute_time`, `format_offset`. |
| `__init__.py` | пустой. |

Трогать: правила пересчёта метрик, парсинг GPX, окна бреветов. После правок — `pytest tests/unit/test_geo.py`.

---

## 4. `app/integrations/` — адаптеры внешнего мира (Ports & Adapters)

| Файл | Назначение | Трогать, когда |
|---|---|---|
| `base.py` | Порты: `OutboundMessage`, `ChannelError`, `NotificationChannel`. | новый канал доставки |
| `email.py` | `SmtpMailer` + `get_mailer()`: письма авторизации напрямую и канал уведомлений. | SMTP, шаблоны писем (тексты — в модулях) |
| `open_meteo.py` | `OpenMeteoClient`/`WeatherProvider`: пакетный прогноз по сетке, `parse_location`, `parse_response`, `WeatherUnavailable`, `MAX_*`. | источник погоды/высот |
| `valhalla.py` | `ValhallaClient`/`RoutingEngine`: маршруты (`PROFILES`), map matching и покрытие, высоты; `decode_polyline6`/`encode_polyline6`, `costing_options`, `surface_breakdown_from_edges`, `merge_matches`, `chunk_with_overlap`. | маршрутизация, покрытие, полилинии |
| `storage.py` | `FileStorage` (порт), `LocalVolumeStorage`, `make_storage_key`; S3-адаптер подключается без правок бизнес-логики. | хранилище файлов |
| `vk.py` | `VkChannel` (сообщения сообщества), `VkIdClient` (OAuth2 PKCE вход), `VkProfile`. | вход через VK, VK-уведомления |
| `__init__.py` | пустой. | — |

---

## 5. `app/modules/` — домены

Обзор: модуль = папка с одинаковым набором файлов. `repository.py`, `schemas.py`, `router.py` есть
почти везде; `domain.py`/`logic.py`/`filters.py`/`policies.py` — только где есть чистые правила.

| Модуль | Отвечает за | API-поверхность (роутеры) |
|---|---|---|
| `auth` | вход/регистрация/сессии/пароли/VK | `/api/v1/auth/*` |
| `users` | профиль, аватар, статистика, календарь | `/api/v1/users/*` |
| `events` | события: афиша, карта, карточка, кабинет организатора, модерация, SEO | `public_router`, `organizer_router`, `me_router` (в `/api/v1`), `share_router` (без префикса) |
| `routes` | сохранённые маршруты, GPX, профиль, окна ACP | `/api/v1/routes/*` (чтение), `/api/v1/organizer/routes*` (мои/upload/save), `POST /api/v1/routing/acp-windows` — окна ACP лежат здесь, а не в `routing/` |
| `routing` | прокси маршрутизации редактора (Valhalla + кэш) | `/api/v1/routing/*` |
| `registrations` | заявки, слоты, лист ожидания, CSV, календарь | `router` + `organizer_router` |
| `results` | протоколы: preview → commit, места, статистика | `router` + `organizer_router` |
| `weather` | прогноз события из кэша | `/api/v1/events/{event_id}/weather` |
| `notifications` | outbox, in-app, настройки, VK-привязка, SSE | `router` + `vk_router` |
| `admin` | модерация событий и заявок организаторов, пользователи, аудит, служебные эндпоинты | `router`, `applications_router`, `system` (`/healthz` и др.) |
| `files` | загрузка/обработка файлов (без роутера: вызывается модулями) | — |

### auth

| Файл | Назначение |
|---|---|
| `router.py` | Обработчики `register`, `login`, `refresh`, `extend_token`, `logout`, `list_accounts`, `switch_account`, `verify_email`, `resend_email`, `forgot_password`, `reset_password`, `change_password`, `vk_exchange`. Cookie сессий `kolesa_sessions` (до `MAX_SAVED_ACCOUNTS` аккаунтов), установка/сброс cookie. |
| `service.py` | `AuthService`: регистрация, вход, ротация refresh c детекцией кражи, сброс/смена пароля, `RESEND_COOLDOWN_S`, отправка писем в обход outbox (`send_pending_mail`). |
| `deps.py` | `csrf_protected()` — строгий Origin + double-submit CSRF для cookie-эндпоинтов (`refresh`, `logout`). |
| `repository.py` | `AuthRepository`: пользователи, refresh-токены (хеши), one-time токены. |
| `models.py` | ORM `RefreshToken`, `OneTimeToken`. |
| `schemas.py` | `RegisterIn`, `LoginIn`, `SessionOut`, `SavedAccountOut`, `SwitchAccountIn`, `TokenIn`, `EmailIn`, `PasswordResetIn`, `PasswordChangeIn`, `LogoutIn`, `VkExchangeIn`. |
| `mail.py` | Тексты писем авторизации: `verify_email_message`, `password_reset_message`. |

### users

| Файл | Назначение |
|---|---|
| `router.py` | `get_me`, `patch_me`, `delete_me`, `put_avatar`, `delete_avatar`, `my_stats`. |
| `service.py` | `UsersService`: профиль, удаление аккаунта, кэш `auth_state` (`AUTH_STATE_TTL`), статистика (`STATS_TTL`). |
| `repository.py` | `UserRepository`: выборки, обновления, агрегаты для статистики. |
| `models.py` | ORM `User`. |
| `schemas.py` | `UserOut`, `UserUpdate`, `DeleteAccountIn`, `AdminUser*`, `Stats*`. |

### events (самый крупный домен)

| Файл | Назначение |
|---|---|
| `domain.py` | **Чистые правила**: `STATUSES`/`TRANSITIONS` (автомат: draft→pending_review→published/rejected→completed/cancelled), `check_edit` (что можно править в опубликованном: `CRITICAL_FIELDS` vs `DESCRIPTIVE_FIELDS`), `compute_phase` и `PHASE_SQL`/`phases_predicate`, `validate_dates`, `registration_window_state`, `archived_predicate`. |
| `filters.py` | Сборка WHERE для публичной доски **только** из статических фрагментов и bind-параметров: `build_where`, `EventFilters`, `prefix_tsquery`, `parse_bbox`. |
| `policies.py` | Авторизация ресурса «событие»: `capabilities`, `can_view_event`, `has_cap`, `PUBLIC_STATUSES`. |
| `ics.py` | iCalendar RFC 5545 без зависимостей: `escape_text`, `fold_line` (75 октетов), `vevent`, `build_calendar`. |
| `service.py` | `EventsService`: афиша/карта/карточка, кабинет организатора, модерация, SEO, обложки, дистанции, объявления, соорганизаторы. Бизнес-правила делегирует в `domain.py`. |
| `repository.py` | `EventRepository`: `EVENT_SELECT`, `UPDATABLE`, выборки доски/карты/деталей, PostGIS. |
| `router.py` | `board_filters`, `dictionaries`, `list_events`, `events_map`, `event_detail`, `event_announcements`, `event_calendar`, `my_favorites`, `add_favorite`, `remove_favorite`, `organizer_events`, `create_event`, `organizer_event`, `update_event`, `delete_event`, `put_cover`, `delete_cover`, `put_distances`, `submit_event`, `cancel_event`, `post_announcement`, `remove_announcement`, collaborators, `share_event`, `sitemap`. |
| `schemas.py` | `EventCard`, `EventDetail`, `EventCreateIn`, `EventUpdateIn`, `DistanceIn`, `MapOut`, `OrganizerEvent*`, `Announcement*`, `Collaborator*`, `CancelIn`. |

### routes

| Файл | Назначение |
|---|---|
| `router.py` | `get_route`, `get_geojson`, `get_elevation`, `get_gpx`, `my_routes`, `upload_gpx`, `save_route`, `acp_windows`; приватный роутер (`PRIVATE`). |
| `service.py` | `RoutesService`: загрузка GPX, сохранение маршрута редактора, метрики/GeoJSON/профиль/GPX, маппинг `GeoError` → `AppError`. |
| `repository.py` | `RouteRepository`, `linestring_wkt`, колонки `ROUTE_COLS`; маршруты и точки PostGIS. |
| `policies.py` | `can_view_route`, `can_see_waypoints`, `can_revise_route`. |
| `schemas.py` | `RoutePointIn/Out`, `RouteSaveIn`, `RouteOut`, `GpxUploadOut`, `ElevationOut`, `AcpIn/Out`, `MAX_TRACK_POINTS`. |

### routing

| Файл | Назначение |
|---|---|
| `logic.py` | `cache_key`, `check_bounds` (область обслуживания), `MAX_WAYPOINTS`, `HEIGHT_POINTS`. |
| `service.py` | `RoutingService`: ≤ 25 точек, проверка bbox, кэш Valkey 7 суток, деградация при падении Valhalla. |
| `router.py` | `profiles`, `route`, `match`. |
| `schemas.py` | `RouteRequest`, `RouteResponse`, `ElevationBlock`, `MatchRequest/Response`, `ProfileOut`. |

### registrations

| Файл | Назначение |
|---|---|
| `domain.py` | Статусы заявок, `ORGANIZER_TRANSITIONS`, `holds_slot`, `promoted_status`, `needs_slot_claim`, `frees_slot`, `can_user_cancel`. |
| `service.py` | `RegistrationsService`: атомарный захват слота, лист ожидания FIFO, решения организатора, CSV, календарная подписка, уведомления. |
| `repository.py` | `RegistrationRepository`, `EVENT_BASIC`. |
| `router.py` | `register`, `cancel_mine`, `participants`, `my_registrations`, `calendar_link`, `calendar_ics`, `organizer_registrations`, `organizer_registrations_csv`, `organizer_patch`. |
| `csv_export.py` | `build_csv` (UTF-8 BOM, `;`, защита от формульной инъекции `safe_cell`). |
| `calendar_token.py` | `make_token`/`verify_token` — подписанный токен `/users/me/calendar.ics?token=`. |
| `schemas.py` | `RegistrationIn/Out`, `Participant*`, `RegistrationPatch`, `MyRegistrationItem`, `CalendarLinkOut`. |

### results

| Файл | Назначение |
|---|---|
| `csv_import.py` | Чистый парсер протокола: кодировки (UTF-8/BOM, cp1251), разделители (`;`, `,`, TAB), RU/EN заголовки, `parse_time_ms`, `ParsedRow`, `validate_for_kind`. |
| `matching.py` | Сопоставление строк с заявками: по номеру → по имени (`name_key`, `name_score`) → нечётко (`FUZZY_THRESHOLD`), `match_rows`, `resolve_distance`. |
| `ranking.py` | `assign_ranks` (места, ничьи, пол), `credited` (зачтённые км только за финиш). |
| `service.py` | `ResultsService`: preview (кэш `PREVIEW_PREFIX`) → commit (места, протокол, `completed`, статистика, уведомления), `reset`. |
| `repository.py` | `ResultsRepository`: `event_results`, `event_protocols`. |
| `router.py` | `results`, `protocol`, `my_results`, `preview`, `commit`, `reset`. |
| `schemas.py` | `ResultRowOut`, `Preview*`, `OverrideIn`, `ResultsCommitIn`, `CommitOut`, `MyResult*`. |

### weather

| Файл | Назначение |
|---|---|
| `logic.py` | Сетка кэша `grid_key`, `ttl_for`, `available_from`, `forecast_window`, `summarize`, `wmo_info`, `badge_from_row`, `detect_threats` (пороги `PRECIP_PROB_THRESHOLD`, `GUST_THRESHOLD_MS`), `ATTRIBUTION`. |
| `service.py` | `WeatherService`: Valkey → `weather_cache` → синхронный Open-Meteo (2 с), stale-деградация; прогрев и алерты. |
| `repository.py` | `WeatherRepository`: таблица `weather_cache`. |
| `router.py` | `event_weather`. |

### notifications

| Файл | Назначение |
|---|---|
| `policy.py` | Чистые правила: `RETRY_SCHEDULE`, `retry_delay`, `resolve_channels`, `channel_enabled`, `dedup_key`, `extract_link_code`, `classify_vk_error`, `LINK_CODE_RE`. |
| `templates.py` | `CATALOG`/`TYPES` — тексты для VK, e-mail и In-App из одного шаблона (`render`). |
| `service.py` | `NotificationsService` + `enqueue_for_user/event`: транзакционный outbox, In-App, публикация в Valkey для SSE, привязка VK, `dispatch_due`. |
| `repository.py` | `NotificationRepository`, `outbox_stats` (для метрик). |
| `router.py` | `inbox`, `unread`, `read`, `notifications_stream` (SSE), `get_settings`, `put_settings`, `vk_link_code`, `vk_unlink`, `vk_callback`. |
| `schemas.py` | `InAppOut`, `MarkReadIn`, `UnreadOut`, `SettingItem`, `SettingsIn`, `VkLinkOut`. |

### admin

| Файл | Назначение |
|---|---|
| `service.py` | `AdminService`: заявки организаторов, модерация событий, пользователи, аудит. |
| `repository.py` | `AdminRepository`. |
| `router.py` | `apply_organizer`, `my_applications`, `admin_events`, `approve_event`, `reject_event`, `unpublish_event`, `admin_applications`, `approve_application`, `reject_application`, `admin_users`, `admin_create_user`, `admin_patch_user`, `admin_audit_log`. |
| `schemas.py` | `ReasonIn`, `ModerationOut`, `OrganizerApplication*`, `AuditLogOut`. |
| `system.py` | Служебные эндпоинты только для внутренней сети: `healthz`, `readyz` (проверка Valhalla), `prometheus_metrics`; подключаются без `/api/v1`. |

### files

| Файл | Назначение |
|---|---|
| `service.py` | `FileService`: magic bytes, лимиты, перекодирование изображений, дедупликация по sha256. |
| `magic.py` | `detect_image_type`, `looks_like_gpx`, `looks_like_csv` — расширению и Content-Type не доверяем. |
| `images.py` | `process_image`: проверка, EXIF-поворот, обрезка, WebP без метаданных; `AVATAR_SIZE`, `COVER_SIZE`. |
| `repository.py` | `FileRepository`. |
| `models.py` | ORM `FileRecord`. |

---

## 6. `app/workers/` — фоновые задачи (TaskIQ)

| Файл | Назначение |
|---|---|
| `broker.py` | `broker` + `scheduler` (Valkey), хуки старта/остановки. Запуск: `taskiq worker app.workers.broker:broker app.workers.tasks`, `taskiq scheduler ...`. |
| `tasks.py` | `dispatch_outbox` (доставка уведомлений с ретраями), `snapshot_and_protocol_reminders`, `send_event_reminders`, `warm_weather_and_alerts`, `daily_cleanup`, `_cache_from`. |

Расписание — в `scheduler` этого же брокера; при добавлении задачи не забудьте зарегистрировать её в
списке команд контейнера `worker`/`scheduler` в `docker-compose.yml`.

---

## 7. `backend/migrations/` — схема БД

| Файл | Назначение |
|---|---|
| `sql/0001_schema.sql` | 19 таблиц + PostGIS + сиды справочников (`disciplines`, `event_formats`): users, files, refresh_tokens, one_time_tokens, organizer_applications, routes, route_points, events, event_distances, favorite_events, event_registrations, event_results, event_protocols, weather_cache, notifications, user_notification_settings, audit_log. |
| `sql/0002_extensions_v11.sql` | v1.1: `event_announcements`, `event_collaborators`, `in_app_notifications`. |
| `_sql.py` | `run_sql_file`, `split_sql` — загрузка сырых SQL в alembic (`$$`-блоки и комментарии сохраняются). |
| `versions/0001_initial_schema.py` | Обёртка: `run_sql_file('0001_schema.sql')`; `downgrade` намеренно бросает `RuntimeError`. |
| `versions/0002_extensions_v11.py` | Обёртка для `0002_extensions_v11.sql`. |
| `env.py` | Alembic async, URL из `K43_DATABASE_URL`. |
| `script.py.mako` | Шаблон новых ревизий. |
| `../alembic.ini` | `script_location = migrations`, логи только в stderr. |

Новое изменение схемы: `migrations/sql/0003_<тема>.sql` + тонкая ревизия в `versions/0003_*.py`
(`run_sql_file`). Только вперёд (expand-contract), откатов нет.

---

## 8. `backend/tests/`

`tests/unit/` — чистая логика, без БД и сети (главный быстрый контур проверки):

| Файл | Что проверяет |
|---|---|
| `test_core.py` | коды ошибок/статусы, JWT (в т.ч. ротация ключей, `alg=none`, подпись), CSRF/Origin, пароли, курсоры, редакция логов, slug, сплиттер SQL. |
| `test_events_domain.py` | автомат статусов, фазы, правила правок, валидация дат, окно регистрации, IDOR/матрица прав. |
| `test_events_filters.py` | WHERE только на bind-параметрах, предикаты фаз, инъекции, whitelist покрытия. |
| `test_geo.py` | гаверсинус/точность, GPX (namespaces, XXE, лимиты, скачки), высоты/гистерезис, Дуглас–Пекер, окна ACP. |
| `test_ics.py` | экранирование, folding 75 октетов, UTC, структура календаря. |
| `test_notifications.py` | все шаблоны рендерятся без пустых плейсхолдеров, ретраи, приоритет каналов, dedup, классификация ошибок VK. |
| `test_registrations_domain.py` | начальный/продвинутый статус, переходы организатора, слоты, CSV-инъекции и формат. |
| `test_results_logic.py` | время, кодировки/разделители, RU/EN заголовки, валидация, матчинг/нечёткость, места/ничьи, зачёт км. |
| `test_routing_pure.py` | polyline6 (в т.ч. эталонный вектор), профили, покрытие, чанки, привязка КП. |
| `test_routing_service.py` | ключ кэша, проверка bbox. |
| `test_weather_logic.py` | сетка, TTL, окно, ветер, WMO, сводка, угрозы, бейдж, парсинг Open-Meteo. |
| `test_auth_accounts.py` | cookie `kolesa_sessions` (защитный парсинг, лимит), запрет выдачи роли admin через API, дефолтная роль при создании. |

`tests/integration/`, `tests/contract/` — только `__init__.py`, тестов нет.

---

## 9. Служебные файлы `backend/`

| Файл | Назначение |
|---|---|
| `cli.py` | `python cli.py <команда>`: `create-role-user`, `create-admin`, `recalc-caches`, `check-health`. |
| `Dockerfile` | `python:3.12-slim`, установка пакета, непривилегированный `kolesa` (uid 10001), `/var/lib/kolesa/files`, порт 8000. Комментарий в конце упоминает `app.workers.schedule` — фактически расписание в `app.workers.tasks`. |
| `pyproject.toml` | зависимости + extras `dev` (pytest, ruff, mypy), конфиг ruff/mypy/pytest. |
| `setup.cfg` | фикс setuptools для плоского layout: пакет только `app*`. |
| `.env.example` | полный список `K43_*` (env, БД, Valkey, JWT + ротация `K43_JWT_PREVIOUS_KEYS`, SMTP, VK, лимиты, bbox). Копировать в `.env`; `.env` в git не лежит. |
| `backend/scripts/setup-venv.sh` | создание venv + `pip install -e .[dev]`. |
| `backend/scripts/extract_region_pbf.py` | вырез PBF по `K43_ROUTING_BOUNDS` через python-osmium (без root и osmium-tool). |
| `backend/scripts/valhalla_dev_stub.py` | dev-заглушка Valhalla на 127.0.0.1:8002 для запуска без Docker (route/height/trace/status). |
| `kolesa43_backend.egg-info/`, `uv.lock`, `.pytest_cache/`, `.mypy_cache/`, `.ruff_cache/`, `.venv/` | сгенерированное/локальное, не редактировать. |

---

## 10. Чек-лист «добавить эндпоинт»

1. `schemas.py` — вход/выход (Pydantic), имена в snake_case, лимиты в константах.
2. `router.py` — обработчик, зависимости из `api_deps` (`require_user`/`require_role`), `AppError` для ошибок,
   `response_model`, курсорная пагинация для списков.
3. `service.py` — сценарий, транзакция, `write_audit`, `enqueue_for_*` при необходимости.
4. Чистое правило (если есть) — в `domain.py`/`logic.py`/`policies.py` + unit-тест.
5. `repository.py` — SQL, никакого форматирования строк с пользовательскими значениями.
6. Новый модуль — добавить кортеж в `_register_optional_routers` (`app/main.py`) и строку в `MAP_BACKEND.md`.
7. `frontend/src/shared/api/types.ts` — зеркало ответа; `features/<домен>/api.ts` — хук.
