# ИС «43Колеса» — локальные настройки для запуска без Docker.
# Использование:  source scripts/dev-env.sh
# Отличия от backend/.env.example: хост-имена db/cache → localhost, файлы и БД — в $HOME.

export K43_ENV=dev
export K43_DEBUG=true
export K43_DATABASE_URL="postgresql+asyncpg://kolesa:kolesa@localhost:5432/kolesa"

# Valkey необязателен: без него core/cache.py деградирует (кэш и точный rate limit отключаются).
export K43_VALKEY_URL="redis://localhost:6379/0"

export K43_JWT_SECRET="dev-only-$(printf 'k%.0s' {1..40})"
export K43_JWT_KID=k1

# Локальный HTTP: защищённая cookie не отправится по http://localhost.
export K43_COOKIE_SECURE=false
export K43_PUBLIC_BASE_URL="http://localhost:5173"
export K43_ALLOWED_ORIGINS='["http://localhost:5173","http://localhost:8080"]'

# /var/lib доступен только root — файлы кладём в домашний каталог.
export K43_STORAGE_DIR="$HOME/.local/share/kolesa/files"

# SMTP не настроен: письма подтверждения e-mail и сброса пароля будут только в логах/БД.
export K43_SMTP_HOST=""

# Valhalla не поднята: /routing/* вернёт 503 routing_unavailable (ожидаемое поведение, деградация).
export K43_VALHALLA_URL="http://localhost:8002"
