# MAP_FRONTEND — `frontend/`

SPA на **SolidJS + TypeScript + Vite** (не React!), Tailwind с CSS-переменными, @solidjs/router,
TanStack Query (`@tanstack/solid-query`), Kobalte для a11y-примитивов, MapLibre GL, uPlot, Valibot.
Сборка статики: `npm run build` → `dist/`, который монтирует Caddy-контейнер (`scripts/deploy.sh`).

Алиас: `@` → `frontend/src` (`vite.config.ts`, `tsconfig.json`), но в коде импорты относительные —
не смешивайте стили.

Структура: `app/` — оболочка и роутинг; `shared/` — переиспользуемое; `features/` — доменные куски UI
и хуки; `pages/` — маршруты.

---

## 1. Точка входа и оболочка (`src/app/`)

| Файл | Назначение | Трогать, когда |
|---|---|---|
| `src/index.tsx` | `render(() => <App/>, #root)` + импорт `shared/styles/index.css`. | не трогать |
| `src/app/App.tsx` | `QueryClientProvider`, `Router`, `initSession()` при монтировании, тема, обёртки гостевых страниц, маппинг `pages` → пути. Страницы не держатся слоями: активна ровно одна (иначе циклы редиректов). | новый маршрут, провайдеры |
| `src/app/routes.tsx` | `pages` (компоненты), `lazy()` для всех, кроме `HomePage` (первый экран в основном бандле), `PRELOAD` (`/archive`, `/events/…`, `/auth/*`, `/me`, `/organizer/*`, `/admin`) и `preloadRoute(href)` — предзагрузка чанка по hover/focus/touch. | добавить страницу, поменять код-сплиттинг |
| `src/app/guards.tsx` | `GuestOnly`, `guard`, `exactGuard`, `PageFallback`; одноразовые переходы вместо реактивного `<Navigate>` (иначе циклы). | правила доступа к страницам |
| `src/app/layout/Shell.tsx` | Каркас: шапка/навигация, меню аккаунтов (переключение сохранённых сессий), SSE-подписка на in-app уведомления, тосты, `ErrorBoundary`, `Suspense`. | новая навигация, меню |
| `src/app/theme.ts` | Тема `dark`/`light` в `localStorage["kolesa.theme"]` + `data-theme` на `<html>`; тёмная по умолчанию, применяется в `index.html` до первого рендера. | тема |
| `src/app/title.ts` | `usePageTitle` — реактивный `<title>`. | — |

Маршруты: `/` (Home), `/archive`, `/events/:slug`, `/auth/login|register|verify-email|forgot-password|reset-password`,
`/me`, `/organizer`, `/organizer/events/:id`, `/organizer/events/:id/route` (редактор), `/admin`, `*` (404).

---

## 2. `src/shared/api/` — контракт и сессия

| Файл | Назначение |
|---|---|
| `client.ts` | `createApiClient`, `ApiError` (status/code/errors[]/requestId), `fetch`-клиент: JSON, `X-CSRF-Token`, при 401 однократный silent refresh, дедупликация параллельных refresh, повтор исходного запроса, RFC 9457 → `ApiError`. |
| `session.ts` | Сессия: `access_token` только в памяти (+ копия в `localStorage` для выживания F5), refresh — HttpOnly-cookie; единственный экземпляр клиента `api`; `login`, `logout`, `applySession`, `initSession`, `listAccounts`, `switchAccount`, `addAccount`, `updateUser`, `downloadAuthFile`, сигналы `user`, `status`, `isAuthed`, `hasRole`, cookie `CSRF_COOKIE = "kolesa_csrf"`. |
| `types.ts` | Рукописное зеркало контракта `/api/v1`: `Role`, `EventStatus`, `Phase`, `RegistrationStatus`, `EventCard`, `EventDetail`, `MapOut`, `WeatherHour`, `ResultRow`, `StatsOut`, `Page<T>` и т.д. **Обновлять одновременно с backend `schemas.py`.** |
| `keys.ts` | Иерархия ключей TanStack Query (`qk`): `["events", ...]`, `["events","detail",slug]`, погода/участники/результаты/избранное, `["dictionaries"]`, профиль. Инвалидация по префиксу. |
| `query-client.ts` | Дефолты кэша: `staleTime: 0`, `gcTime` 5 мин, `refetchOnWindowFocus`, ретраи только на сети/5xx. |
| `query-string.ts` | `buildQuery` под FastAPI: массивы повторяющимся ключом, `Date` → ISO, сортировка ключей. |
| `schema.d.ts` | Генерируется `npm run gen:api` (`openapi-typescript` из `/api/openapi.json`), в git не лежит. Пока не подключён в CI — источник правды `types.ts`. |

---

## 3. `src/shared/lib/` — чистые утилиты (покрыты `tests/`)

| Файл | Назначение |
|---|---|
| `coords.ts` | **Единственное место** перестановки координат API/GeoJSON `[lon,lat]` ↔ карта `[lat,lng]`: `lonLatToLatLng`, `latLngToLonLat`, `objToLatLng`, `boundsToBbox`, `inBbox`. |
| `geo.ts` | `haversineKm`, `cumulativeKm`, `nearestVertex`, `straightTrack` — клиентская геометрия без зависимостей. |
| `format.ts` | `ru-RU` форматирование: даты/время в часовом поясе события (`Intl`, `DEFAULT_TZ = Europe/Kirov`), `formatKm`, `formatMeters`, `formatPercent`, `formatRaceTime`, `formatSpeedKmh`, `countdown`, `pluralRu`, `formatDateRange`, `formatWind/Temp`, `zonedParts`, `zonedToUtcIso`, `addDays`, `monthKey`, `monthTitle`, `dateKey`, `lastDayOfMonth`. |
| `forms.ts` | Связка Valibot ↔ формы: `validate`, `applyApiError` (RFC 9457 `errors[]` → поля), `createFormState`, `focusFirstInvalid`, правила (`required`, `emailRule`). |
| `formFeedback.ts` | Одна polite-live-область на страницу для объявления ошибок скринридером (не по региону на поле). |
| `password.ts` | `checkPassword` (score 0..4, проблемы), `isPasswordAcceptable`, `MIN_PASSWORD_LENGTH = 10`, словарь частых паролей. Подсказка клиенту; решение — сервер. |
| `media.ts` | `useMediaQuery`, `prefersReducedMotion`. |

---

## 4. `src/shared/ui/` — UI-кит и `src/shared/styles/`

| Файл | Назначение |
|---|---|
| `button.tsx` | `Button`, `ButtonLink`, `IconButton`, `Spinner`; варианты primary/secondary/ghost/danger, размеры, `aria-busy`. |
| `fields.tsx` | `FieldShell`, `TextField`, `TextArea`, `SelectField`, `Checkbox`, `Switch`, `Segmented`, `DateRange`, `NumberRange`, `inputClass`, `errorProps` (aria-describedby/invalid). |
| `display.tsx` | `Card`, `Badge`, `DisciplineBadge`, `Chip`, `ProgressBar`, `Alert`, `EmptyState`, `ErrorState`, `Skeleton`, `LoadMore`, `disciplineIcon/Text`, `Tone`. |
| `overlays.tsx` | `Dialog`, `ConfirmDialog`, `Drawer`, `Tabs` поверх Kobalte (фокус-ловушка, Esc, aria). |
| `table.tsx` | `DataTable<T>` + `Column<T>`: сортировка, `hideBelow`, `caption`, адаптив. |
| `toast.tsx` | Императивные тосты: `toast.success/error/info`, `ToastRegion`, автоскрытие, action-кнопка. |
| `dropzone.tsx` | `FileDropzone`: accept, расширения, лимит размера, drag&drop, клавиатура, busy/error. |
| `icon.tsx` | Inline-SVG `ICONS`, `Icon`, `WEATHER_ICON`; без внешних зависимостей. |
| `cn.ts` | Склейка классов (мини-`clsx`). |
| `styles/tokens.css` | Все цвета/радиусы/тени/типографика как CSS-переменные (RGB-триплеты) для двух тем через `data-theme`. |
| `styles/index.css` | Tailwind-слои, базовые стили, `:focus-visible`, `prefers-reduced-motion`, правила `aria-invalid`, `.min-h-tap`. |

Правило: примитивы (кнопка/поле/таблица/диалог) не содержат доменной логики; доменные компоненты
живут в `features/`.

---

## 5. `src/features/` — доменные блоки

### `features/events-board/` — афиша, фильтры, архив

| Файл | Назначение |
|---|---|
| `filters.ts` | Состояние фильтров в URL: `BoardFilters`, `defaultFilters`, `parseFilters` (валидация и мусор), `toSearchParams` (только отличия от дефолта), `toApiQuery`, `toggle`, `activeFilterCount`, пресеты дат (`presetRange`, `activePreset`, `yearSpan`, `activeYear`), `PHASES`/`PHASE_LABEL`/`SURFACE_LABEL`. |
| `api.ts` | `useDictionaries`, `useBoardQuery` (infinite, `PAGE_SIZE`), `patchEventInCaches`, `useToggleFavorite`. |
| `EventCardView.tsx` | Карточка события: `PhaseBadge`, `WeatherChip`, `slotsSummary`, `EventCardView`, `EventCardSkeleton`. |
| `EventTimeline.tsx` | Список по месяцам, пустые/ошибочные состояния, «Показать ещё». |
| `FiltersPanel.tsx` | Панель фильтров (дисциплина, покрытие, фаза, даты, поиск), мобильный диалог, синхронизация с URL. |

### `features/map/` — карта (MapLibre GL за фасадом)

| Файл | Назначение |
|---|---|
| `MapController.ts` | Фасад над MapLibre: `MapController`, `MapOptions`, `MapPoi`, `PoiKind`, `KIROV_CENTER`, `KIROV_BOUNDS`, `ROUTE_MIN_ZOOM`, `fixTileUrl`, слои/маркеры/маршруты, тема, `resolveColor`. Снаружи координаты `[lat,lng]`, внутри `[lng,lat]`. |
| `maplibre-loader.ts` | `loadMapLibre()` — ленивая загрузка чанка «map-engine» вне стартового бандла. |
| `MapView.tsx` | Solid-обёртка: монтирование/уничтожение контроллера, обновление данных и темы, спиннер/ошибка. |
| `api.ts` | `useMapQuery` (bbox + фильтры, `keepPreviousData`), реэкспорт `mapOutToLayers`. |
| `layers.ts` | `mapOutToLayers`, `trackFromGeoJson`, `MapPoint`/`MapRoute` — GeoJSON ответа → доменные слои. |

### `features/event-page/` — страница события

| Файл | Назначение |
|---|---|
| `api.ts` | Хуки события: `useEventQuery`, `useWeatherQuery`, `useAnnouncementsQuery`, `useParticipantsQuery`, `useResultsQuery`, `useProtocolQuery`, `useRouteQuery`, `useRouteGeoQuery`, `useElevationQuery`, `useRegister`, `useCancelRegistration`. |
| `RouteTab.tsx` | Вкладка маршрута: профиль высот, покрытие, КП, экспорт GPX, адаптив. |
| `ParticipantsTab.tsx` | Таблица участников с фильтрами, пагинацией, статусами. |
| `ResultsTab.tsx` (в `features/results/`) | Таблица результатов, фильтры по дистанции/полу/статусу, места и отставания. |
| `WeatherPanel.tsx` | Прогноз на время старта: часы, температура, ветер, бейдж угроз, атрибуция. |
| `SurfaceBar.tsx` | Доли покрытия: цвет + текстовые проценты (не только цветом). |
| `AnnouncementsList.tsx` | Объявления организатора (markdown уже отрендерен сервером). |

### `features/registration/`

| Файл | Назначение |
|---|---|
| `state.ts` | `registrationUiState` — какое состояние блока показать (`my`, `cancelled`, `finished`, `in_progress`, `external`, `soon`, `closed`, `guest`, `unverified`, `form`); `distanceAvailability`, `submitLabel`, `deadlineNote`, `MY_STATUS_TEXT`, `registrationErrorMessage`. |
| `RegistrationCard.tsx` | Сам блок регистрации: выбор дистанции, submit/cancel, дедлайны, лист ожидания, тосты. |

### `features/results/`

| Файл | Назначение |
|---|---|
| `format.ts` | `STATUS_LABEL`, `gapToLeader`, `leaderTime`, `avgSpeed`, `placeLabel`. |
| `ResultsTab.tsx` | Публичная таблица результатов (см. выше). |

### `features/route-editor/` — редактор маршрута

| Файл | Назначение |
|---|---|
| `model.ts` | Иммутабельное состояние: `EditorState`, `Waypoint`, `ControlPoint`, `add/move/removeWaypoint`, `reverseWaypoints`, `setMode`/`setProfile`, КП (`addControlPoint`, `nextPointName`), `canRoute`, `routeInputKey`, `straightLineTrack`, черновик (`draftKey`, `serializeDraft`, `parseDraft`, `save/loadDraft`), `toSaveBody`, `MAX_WAYPOINTS = 25`, `PROFILE_LABEL`, `POINT_KIND_LABEL`. |
| `history.ts` | `History<T>` — стек undo/redo снимков, лимит. |
| `latest-runner.ts` | `createLatestRunner` — debounce + отмена устаревших запросов (`AbortController`), применяется только самый свежий результат; `debounce`. |

### `features/elevation-chart/` — профиль высот

| Файл | Назначение |
|---|---|
| `ElevationChart.tsx` | uPlot-график: выделение диапазона, подсказки, зум, доступность. |
| `geometry.ts` | `lowerBound`, `nearestIndex`, `latLngAtKm`, `eleAtKm`, `kmOfNearestVertex`, `sliceTrack` — поиск по накопленной дистанции. |
| `grades.ts` | Полосы уклонов: `GRADE_BANDS`, `gradeBand`, `gradeColor`, `gradeAtKm`, `gradientStops`, `hexToRgba`. |
| `stats.ts` | `ascentDescent` (порт серверного гистерезиса 3 м), `selectionStats` для выделенного диапазона. |

### `features/organizer/` — формы организатора

| Файл | Назначение |
|---|---|
| `event-form.ts` | Разбор/валидация формы события (повторяет backend `validate_dates`/`submit`): `parseRuDate`, `maskRuDate`, `toIso`, `isoToParts`, `isDstDay`, `eventFormErrors`, `serverErrors`, `EventDraft`, `BASIC_FIELD_ORDER`. |
| `DateTimeField.tsx` | `DatePicker`, `DateField`, `TimeField`, `DateTimeField`, `todayIso` — ввод дат по-русски с календарём. |

### `features/profile/`

| Файл | Назначение |
|---|---|
| `api.ts` | `useStatsQuery`, `useMyRegistrations`, `useMyFavorites`, `useMyResults`, `useInbox`, `useUpdateProfile`, `useAvatar`, `useVkLink`. |
| `ProfileTab.tsx` | Имя, город, пол, контакты; Valibot + `applyApiError`. |
| `SecurityTab.tsx` | Смена пароля, выход со всех устройств, удаление аккаунта. |
| `NotificationsTab.tsx` | Настройки каналов (in-app/email/VK), привязка VK (код), отметка прочитанного. |
| `RegistrationsTab.tsx` | Мои заявки и отмена. |
| `FavoritesTab.tsx` | Избранные события (переиспользует `EventCardView`). |
| `StatsTab.tsx` | Статистика по годам/дисциплинам/месяцам. |
| `OrganizerApplyCard.tsx` | Заявка на роль организатора. |

### `features/auth/`

| Файл | Назначение |
|---|---|
| `AuthLayout.tsx` | Общий каркас auth-страниц (иконка, заголовок, ошибка, футер). |
| `PasswordStrength.tsx` | Индикатор надёжности пароля (`checkPassword`). |

---

## 6. `src/pages/` — маршруты

| Файл | Маршрут | Назначение |
|---|---|---|
| `HomePage.tsx` | `/` | Афиша + карта: фильтры в URL, переключение список/карта, предзагрузка; в основном бандле. |
| `ArchivePage.tsx` | `/archive` | Прошедшие события, та же доска с пресетами. |
| `EventPage.tsx` | `/events/:slug` | Карточка события: вкладки (обзор/маршрут/участники/результаты), погода, объявления, регистрация, избранное, share. |
| `MePage.tsx` | `/me` | Кабинет: вкладки профиля/безопасности/уведомлений/заявок/избранного/статистики. |
| `OrganizerPage.tsx` | `/organizer` | Список событий организатора, статусы, создание. |
| `OrganizerEventPage.tsx` | `/organizer/events/:id` | Редактирование события, дистанции, обложка, соорганизаторы, регистрации (CSV), импорт протокола (preview/commit), объявления, модерация. |
| `RouteEditorPage.tsx` | `/organizer/events/:id/route` | Редактор маршрута: точки/КП, профили, undo/redo, дебаунс-маршрутизация, GPX upload/download, окна ACP, сохранение. |
| `AdminPage.tsx` | `/admin` | Модерация событий, заявки организаторов, пользователи, аудит. |
| `NotFoundPage.tsx` | `*` | 404. |
| `auth/LoginPage.tsx` | `/auth/login` | Вход, `safeNext`, переключение аккаунтов, VK. |
| `auth/RegisterPage.tsx` | `/auth/register` | Регистрация + сила пароля. |
| `auth/VerifyEmailPage.tsx` | `/auth/verify-email` | Подтверждение почты по токену. |
| `auth/ForgotPasswordPage.tsx` | `/auth/forgot-password` | Запрос сброса. |
| `auth/ResetPasswordPage.tsx` | `/auth/reset-password` | Новый пароль по токену. |

---

## 7. `tests/` — `node:test` + strip-types (сеть не нужна)

| Файл | Что проверяет |
|---|---|
| `client.test.ts` | клиент: refresh, дедупликация, повтор, `ApiError`, query-string. |
| `coords.test.ts` | перестановки `[lon,lat]`↔`[lat,lng]`, bbox. |
| `editor.test.ts` | `History`, модель редактора, черновики. |
| `elevation.test.ts` | геометрия профиля, уклоны, `ascentDescent`. |
| `event-page.test.ts` | `registrationUiState`, `deadlineNote`, `distanceAvailability`. |
| `filters.test.ts` | парсинг/сериализация фильтров, `buildQuery`. |
| `format.test.ts` | даты/время/часовые пояса/единицы. |
| `map-layers.test.ts` | `mapOutToLayers`. |
| `password.test.ts` | `checkPassword`. |
| `styles.test.ts` | CSS: запрещённые паттерны (inline-цвета, `dark:`), доступность. |
| `tokens.test.ts` | контраст пар токенов WCAG для обеих тем. |

---

## 8. Конфиги и скрипты

| Файл | Назначение |
|---|---|
| `package.json` | скрипты: `dev`, `build` (= `tsc --noEmit && vite build`), `preview`, `typecheck`, `test`, `gen:api`, `size`, `check`; Node ≥ 22. |
| `vite.config.ts` | плагины `solid()` + `compression` (brotli, для Caddy `precompressed br`), alias `@`, dev-прокси `/api` → `VITE_DEV_API`, `/tiles` → `VITE_DEV_TILES`. |
| `tailwind.config.ts` | все цвета — `rgb(var(--token))` из `tokens.css`, брейкпоинты, шрифты; `dark:` не используется. |
| `tsconfig.json` | strict, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, `jsxImportSource: solid-js`, типы `vite/client` + `geojson`. |
| `postcss.config.js` | tailwind + autoprefixer. |
| `index.html` | до первого рендера применяет тему из `localStorage`, метатеги, favicon. |
| `.env.example` / `.env` | `VITE_DEV_API`, `VITE_TILE_URL`, `VITE_TILE_ATTRIBUTION`, `VITE_VK_CLIENT_ID`, `VITE_VK_REDIRECT_URI`. |
| `frontend/scripts/gen-api.mjs` | `openapi-typescript` из `OPENAPI_URL` → `src/shared/api/schema.d.ts`. |
| `frontend/scripts/check-bundle-size.mjs` | бюджет 150 КБ gzip для стартового JS + отчёт по lazy-чанкам. |
| `frontend/scripts/fe-check.mjs` | синтаксическая проверка всех `.ts/.tsx` через esbuild (без типов). |
| `public/favicon.svg`, `public/robots.txt` | статика. |
| `FRONTEND_PROGRESS.md` | журнал реализации (дубль корневого `FRONTEND_PROGRESS.md`). |
| `node_modules/`, `dist/` | генерируемое, в git не лежит. |

---

## 9. Правила и грабли фронтенда

- **Solid, не React**: сигналы/`createMemo`/`createEffect`, `<For>`/`<Show>`, доступ к пропсам — геттеры
  (`props.x`), не деструктуризация. Никаких `key`/`deps`-массивов.
- **Один запрос — один ключ**: любые новые данные добавляйте в `shared/api/keys.ts`, иначе инвалидация
  после мутаций не сработает.
- **Координаты только через `shared/lib/coords.ts`** и границу `MapController`. Внутри MapLibre — `[lng,lat]`.
- **Токен не в localStorage как источник истины**: access — в памяти, refresh — HttpOnly-cookie; при 401
  клиент сам обновляет сессию. Не делайте параллельных ручных refresh.
- **Тяжёлое — лениво**: MapLibre (`maplibre-loader.ts`), uPlot и страницы — отдельные чанки; следите за
  `npm run size` (150 КБ gzip на первый экран).
- **Даты** — всегда в часовом поясе события (`event.timezone`, по умолчанию `Europe/Kirov`), не в зоне браузера.
- **Тема/цвета** — только токены из `shared/styles/tokens.css`; `styles.test.ts` падает на хардкоде цветов
  и `dark:`-классах.
- **Ошибки сервера** — `applyApiError` раскладывает `errors[]` по полям; не показывайте сырой `message`.
