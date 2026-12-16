-- Публичные профили по умолчанию: имена участников видны в стартовых списках (пользователь может выключить в кабинете).
ALTER TABLE users ALTER COLUMN profile_public SET DEFAULT true;
UPDATE users SET profile_public = true WHERE profile_public = false AND deleted_at IS NULL;
