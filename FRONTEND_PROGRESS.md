# ИС «43Колеса» — frontend: журнал реализации

Стек (спецификация, раздел 7): **SolidJS + TypeScript + Vite**, Tailwind (токены-CSS-переменные), @solidjs/router,
TanStack Query (solid-query), Kobalte (a11y-примитивы), Leaflet (+markercluster), uPlot, Valibot.
Контракт — REST `/api/v1` backend (`../backend`).

## Проверка (в песочнице нет сети → npm-пакеты не ставились)
* `npm test` — чистая логика на `node:test` (запуск .ts через strip-types): токены/контраст WCAG, координаты, форматы/часовые пояса,
  фильтры↔URL, профиль высот и бинарный поиск, undo/redo и модель редактора маршрутов, debounce+отмена запросов, API-клиент
  (silent refresh, дедупликация, CSRF, problem+json).
* Типы чистых модулей: `strict` + `noUncheckedIndexedAccess` + `erasableSyntaxOnly` — без ошибок.
* TSX-компоненты: проверялись только синтаксис и разрешение импортов/экспортов (`fe_check`); **сборка Vite и типизация Solid-кода
  не запускались** — первым делом после `npm install`: `npm run typecheck && npm test && npm run build`.

## Решения и отклонения от спецификации
* HTTP-клиент — собственный (`shared/api/client.ts`), с тем же контрактом интерцептора, что у `openapi-fetch`;
  типы — рукописное зеркало (`shared/api/types.ts`); `npm run gen:api` генерирует `schema.d.ts` из OpenAPI.
* Форматирование дат — `Intl` с IANA-поясом события (вместо date-fns-tz): ноль зависимостей, покрыто тестами.
* Toast и иконки — собственные (aria-live, inline-SVG), Tabs/Dialog/Drawer — Kobalte.
* Фильтры доски в URL: `discipline=…&format=…&phase=…&q&from&to&dmin&dmax&amin&amax&surface&reg&free&fav&sort`;
  в API уходят как `discipline[]`, `format[]`, `phase[]`, … (как в OpenAPI backend).

## Статус
### Готово
- ✅ Каркас, токены (тёмная + светлая «На солнце», контраст WCAG AA проверен тестом), конфиги Vite/Tailwind/TS, скрипты `gen:api`, `size` (бюджет 150 КБ gzip)
- ✅ Чистая логика + тесты: координаты, форматы/часовые пояса, фильтры↔URL, быстрые периоды, профиль высот/бинарный поиск/уклоны,
  история undo/redo и модель редактора маршрутов, debounce+отмена запросов, API-клиент (silent refresh, дедупликация, CSRF, problem+json),
  пароль, слои карты, состояние блока регистрации, срез трека, таблица результатов
- ✅ UI-библиотека: Button/IconButton/ButtonLink, Field-компоненты, Chip/Badge/Card/Skeleton/Progress/Alert/EmptyState/ErrorState,
  Dialog/Drawer/Tabs (Kobalte), Toast (aria-live), DataTable, FileDropzone, иконки
- ✅ Оболочка: Shell (шапка, нижняя навигация, баннер подтверждения e-mail), роутинг с ленивыми страницами и предзагрузкой по наведению, охранники ролей, тема
- ✅ Авторизация: вход, регистрация (оценка пароля, согласие 152-ФЗ), подтверждение e-mail, восстановление и сброс пароля
- ✅ Главная: лента с липкими месяцами + карта Leaflet (кластеры, превью маршрутов, синхронизация наведения/клика), фильтры в URL, архив
- ✅ Страница события: описание, блок регистрации (все состояния), погода, маршрут (карта ⇄ профиль высот uPlot, выделение участка, КП/окна ACP),
  участники, результаты, объявления, избранное, .ics, «поделиться»
- ✅ Личный кабинет: заявки, статистика, избранное, профиль/аватар/приватность, уведомления + привязка VK, безопасность, заявка на статус организатора

### Готово (страницы-заглушки реализованы)
1. `RouteEditorPage` — редактор на карте: дебаунс 400 мс + AbortController → `POST /routing/route`, перетаскивание/вставка
   опорных точек (≤25), режимы «по дорогам / прямые линии», КП/питание/вода/опасные участки, undo/redo,
   автосохранение черновика, загрузка GPX, профиль высот, окна ACP, сохранение → `POST /organizer/routes`.
2. `OrganizerPage` + `OrganizerEventPage` — список событий, мастер (основное → дистанции → заявки → результаты → объявления/команда),
   обложка, модерация/отмена, заявки (таблица, bib, CSV), результаты (CSV-превью → публикация).
3. `AdminPage` — очередь модерации, заявки организаторов, пользователи (роль/блокировка), журнал аудита.
   В `MapController` добавлены `onMapClick` и `setEditorWaypoints`; в `types.ts` — типы результатов предпросмотра,
   `OrganizerApplication*`, `AuditLogOut`.

### Осталось (в порядке приоритета)
4. Вход через VK ID (PKCE) — страница-callback и `POST /auth/vk/exchange`.
5. Service Worker (v1.1): кэш ассетов (`workbox-build` уже в devDependencies).
6. E2E/компонентные тесты (Playwright), аудит a11y (axe) и Lighthouse на реальной сборке.

### Принятые допущения по контракту (сверить с OpenAPI)
`GET /events/{id}/results|protocol`, `/users/me/registrations|results|notifications`, `POST /users/me/vk/link-code`,
`POST /organizer-applications` — backend-модули registrations/results/notifications/admin реализованы; эндпоинты есть
в OpenAPI (`/api/openapi.json`). Сверить типы `shared/api/types.ts` через `npm run gen:api`.
