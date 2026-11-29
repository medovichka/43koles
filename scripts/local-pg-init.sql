-- ИС «43Колеса» — локальная подготовка пустой БД (запускать от суперпользователя PostgreSQL).
-- Кластер уже должен существовать (см. scripts/local-pg-init.sh).
-- Идемпотентно: повторный запуск ничего не ломает.

\set ON_ERROR_STOP on

-- Роль и БД приложения: генерация UUID и триггеры создаются в схеме public от имени владельца.
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', 'kolesa', 'kolesa')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kolesa')
\gexec

SELECT format('ALTER ROLE %I PASSWORD %L', 'kolesa', 'kolesa')
\gexec

SELECT format('CREATE DATABASE %I OWNER %I ENCODING %L TEMPLATE template0', 'kolesa', 'kolesa', 'UTF8')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'kolesa')
\gexec

-- Расширения ставить может только суперпользователь; alembic 0001 повторяет IF NOT EXISTS — это безопасно.
\connect kolesa
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;

\echo 'DB "kolesa" is ready (role kolesa / password kolesa, extensions postgis, pg_trgm, citext)'
