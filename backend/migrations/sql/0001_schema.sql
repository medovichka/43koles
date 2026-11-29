-- ИС «43Колеса». Начальная схема (19 базовых таблиц). PostgreSQL 16 + PostGIS 3.
-- Все времена — timestamptz (UTC). Именование snake_case. PK — UUID v7 (генерируется приложением,
-- fallback-функция uuid_generate_v7() в БД).

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE OR REPLACE FUNCTION uuid_generate_v7() RETURNS uuid AS $$
BEGIN
  RETURN encode(
    set_bit(
      set_bit(
        overlay(uuid_send(gen_random_uuid())
                placing substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3)
                FROM 1 FOR 6),
        52, 1),
      53, 1),
    'hex')::uuid;
END
$$ LANGUAGE plpgsql VOLATILE;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

-- ───────────────────────── Группа A. Справочники и пользователи ─────────────────────────

CREATE TABLE disciplines (
  code        text PRIMARY KEY CHECK (code ~ '^[a-z_]+$'),
  title       text NOT NULL,
  color_token text NOT NULL,
  sort_order  integer NOT NULL DEFAULT 0
);

CREATE TABLE event_formats (
  code                 text PRIMARY KEY CHECK (code ~ '^[a-z_]+$'),
  title                text NOT NULL,
  result_kind          text NOT NULL CHECK (result_kind IN ('ranked', 'pass_fail', 'participation')),
  supports_checkpoints boolean NOT NULL DEFAULT false,
  sort_order           integer NOT NULL DEFAULT 0
);

CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  email             citext NOT NULL UNIQUE,
  password_hash     text NOT NULL,
  last_name         text NOT NULL CHECK (char_length(last_name) BETWEEN 1 AND 100),
  first_name        text NOT NULL CHECK (char_length(first_name) BETWEEN 1 AND 100),
  middle_name       text CHECK (middle_name IS NULL OR char_length(middle_name) <= 100),
  city              text CHECK (city IS NULL OR char_length(city) <= 100),
  birth_year        smallint CHECK (birth_year IS NULL OR birth_year BETWEEN 1900 AND 2100),
  gender            text CHECK (gender IS NULL OR gender IN ('m', 'f')),
  role              text NOT NULL DEFAULT 'athlete' CHECK (role IN ('athlete', 'organizer', 'admin')),
  email_verified_at timestamptz,
  vk_user_id        bigint UNIQUE,
  avatar_file_id    uuid,
  profile_public    boolean NOT NULL DEFAULT false,
  pd_consent_at     timestamptz,
  token_version     integer NOT NULL DEFAULT 0,
  blocked_at        timestamptz,
  deleted_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_fullname_trgm ON users USING gin ((last_name || ' ' || first_name) gin_trgm_ops);
CREATE INDEX users_role_idx ON users (role) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE files (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  owner_id      uuid REFERENCES users (id) ON DELETE SET NULL,
  kind          text NOT NULL CHECK (kind IN ('gpx', 'cover', 'avatar', 'protocol')),
  storage_key   text NOT NULL UNIQUE,
  original_name text,
  mime          text NOT NULL,
  size_bytes    bigint NOT NULL CHECK (size_bytes >= 0),
  sha256        char(64) NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX files_owner_idx ON files (owner_id);
CREATE INDEX files_sha256_idx ON files (sha256);

ALTER TABLE users ADD CONSTRAINT users_avatar_file_fk
  FOREIGN KEY (avatar_file_id) REFERENCES files (id) ON DELETE SET NULL;

CREATE TABLE refresh_tokens (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  family_id   uuid NOT NULL,
  token_hash  char(64) NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  replaced_by uuid,
  user_agent  text,
  ip          inet,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_expires_idx ON refresh_tokens (expires_at);

CREATE TABLE one_time_tokens (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose    text NOT NULL CHECK (purpose IN ('email_verify', 'password_reset', 'vk_link')),
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX one_time_tokens_user_purpose_idx ON one_time_tokens (user_id, purpose);
CREATE INDEX one_time_tokens_expires_idx ON one_time_tokens (expires_at);

CREATE TABLE organizer_applications (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  motivation  text NOT NULL CHECK (char_length(motivation) BETWEEN 20 AND 2000),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES users (id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX organizer_applications_one_pending ON organizer_applications (user_id) WHERE status = 'pending';
CREATE INDEX organizer_applications_status_idx ON organizer_applications (status, created_at);
CREATE TRIGGER trg_org_apps_updated_at BEFORE UPDATE ON organizer_applications FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ───────────────────────── Группа B. Маршруты и события ─────────────────────────

CREATE TABLE routes (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  created_by        uuid REFERENCES users (id) ON DELETE SET NULL,
  name              text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  source            text NOT NULL CHECK (source IN ('gpx', 'valhalla', 'manual')),
  geometry          geometry(LineString, 4326) NOT NULL,
  geometry_preview  geometry(LineString, 4326) NOT NULL,
  distance_km       numeric(7, 2) NOT NULL CHECK (distance_km >= 0),
  ascent_m          integer NOT NULL DEFAULT 0 CHECK (ascent_m >= 0),
  descent_m         integer NOT NULL DEFAULT 0 CHECK (descent_m >= 0),
  ele_min_m         integer,
  ele_max_m         integer,
  elevation_profile jsonb NOT NULL DEFAULT '[]'::jsonb,
  grades_100m       jsonb NOT NULL DEFAULT '[]'::jsonb,
  max_grade_pct     numeric(5, 2),
  surface_breakdown jsonb,
  elevation_source  text CHECK (elevation_source IS NULL OR elevation_source IN ('gpx', 'valhalla')),
  routing_profile   jsonb,
  waypoints         jsonb,
  gpx_file_id       uuid REFERENCES files (id) ON DELETE SET NULL,
  previous_route_id uuid REFERENCES routes (id),
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX routes_geometry_gix ON routes USING gist (geometry);
CREATE INDEX routes_created_by_idx ON routes (created_by, created_at DESC);
CREATE INDEX routes_previous_idx ON routes (previous_route_id) WHERE previous_route_id IS NOT NULL;

CREATE OR REPLACE FUNCTION routes_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'routes are immutable: create a new revision (previous_route_id)'
    USING ERRCODE = 'check_violation';
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_routes_immutable BEFORE UPDATE ON routes FOR EACH ROW EXECUTE FUNCTION routes_immutable();

CREATE TABLE route_points (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  route_id         uuid NOT NULL REFERENCES routes (id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('checkpoint', 'feed', 'water', 'danger', 'poi')),
  name             text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  location         geometry(Point, 4326) NOT NULL,
  distance_km      numeric(7, 2),
  open_offset_min  integer,
  close_offset_min integer,
  CONSTRAINT route_points_window_chk CHECK (
    open_offset_min IS NULL OR close_offset_min IS NULL OR open_offset_min <= close_offset_min)
);
CREATE INDEX route_points_route_idx ON route_points (route_id, distance_km);
CREATE INDEX route_points_location_gix ON route_points USING gist (location);

CREATE TABLE events (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  slug                  text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 120),
  organizer_id          uuid NOT NULL REFERENCES users (id),
  title                 text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  summary               text CHECK (summary IS NULL OR char_length(summary) <= 500),
  description_md        text NOT NULL DEFAULT '',
  description_html      text NOT NULL DEFAULT '',
  discipline_id         text NOT NULL REFERENCES disciplines (code),
  format_id             text NOT NULL REFERENCES event_formats (code),
  status                text NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'pending_review', 'published', 'rejected', 'completed', 'cancelled')),
  rejection_reason      text,
  cancel_reason         text,
  start_at              timestamptz NOT NULL,
  end_at                timestamptz NOT NULL,
  timezone              text NOT NULL DEFAULT 'Europe/Kirov',
  registration_mode     text NOT NULL DEFAULT 'auto' CHECK (registration_mode IN ('auto', 'manual', 'external', 'open')),
  registration_opens_at timestamptz,
  registration_deadline timestamptz,
  waitlist_enabled      boolean NOT NULL DEFAULT false,
  start_point           geometry(Point, 4326),
  start_point_name      text,
  start_address         text,
  cover_file_id         uuid REFERENCES files (id) ON DELETE SET NULL,
  external_url          text CHECK (external_url IS NULL OR external_url ~ '^https?://'),
  fee_note              text,
  weather_snapshot      jsonb,
  published_at          timestamptz,
  search                tsvector GENERATED ALWAYS AS (
                          setweight(to_tsvector('russian', coalesce(title, '')), 'A') ||
                          setweight(to_tsvector('russian', coalesce(summary, '')), 'B') ||
                          setweight(to_tsvector('russian', coalesce(start_point_name, '') || ' ' || coalesce(start_address, '')), 'C')
                        ) STORED,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_dates_chk CHECK (end_at > start_at),
  CONSTRAINT events_deadline_chk CHECK (registration_deadline IS NULL OR registration_deadline <= start_at),
  CONSTRAINT events_reg_window_chk CHECK (
    registration_opens_at IS NULL OR registration_deadline IS NULL OR registration_opens_at < registration_deadline)
);
CREATE INDEX events_status_start_idx ON events (status, start_at);
CREATE INDEX events_discipline_start_idx ON events (discipline_id, start_at);
CREATE INDEX events_format_start_idx ON events (format_id, start_at);
CREATE INDEX events_start_point_gix ON events USING gist (start_point);
CREATE INDEX events_search_gin ON events USING gin (search);
CREATE INDEX events_organizer_idx ON events (organizer_id, start_at DESC);
CREATE TRIGGER trg_events_updated_at BEFORE UPDATE ON events FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE event_distances (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  event_id           uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  title              text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  route_id           uuid REFERENCES routes (id) ON DELETE NO ACTION,
  capacity           integer CHECK (capacity IS NULL OR capacity > 0),
  registered_count   integer NOT NULL DEFAULT 0 CHECK (registered_count >= 0),
  start_at           timestamptz,
  time_limit_minutes integer CHECK (time_limit_minutes IS NULL OR time_limit_minutes > 0),
  sort_order         integer NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_distances_event_title_uq UNIQUE (event_id, title),
  CONSTRAINT event_distances_id_event_uq UNIQUE (id, event_id),
  CONSTRAINT event_distances_capacity_chk CHECK (capacity IS NULL OR registered_count <= capacity)
);
CREATE INDEX event_distances_event_idx ON event_distances (event_id, sort_order);
CREATE INDEX event_distances_route_idx ON event_distances (route_id) WHERE route_id IS NOT NULL;
CREATE TRIGGER trg_event_distances_updated_at BEFORE UPDATE ON event_distances FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE favorite_events (
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  event_id   uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, event_id)
);
CREATE INDEX favorite_events_event_idx ON favorite_events (event_id);

-- ───────────────── Группа C. Регистрации, результаты, погода, уведомления, аудит ─────────────────

CREATE TABLE event_registrations (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  event_id          uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  distance_id       uuid NOT NULL,
  user_id           uuid NOT NULL REFERENCES users (id),
  status            text NOT NULL CHECK (status IN ('pending', 'confirmed', 'waitlist', 'cancelled', 'rejected')),
  bib_number        integer CHECK (bib_number IS NULL OR bib_number > 0),
  waiver_accepted_at timestamptz,
  note              text CHECK (note IS NULL OR char_length(note) <= 500),
  created_at        timestamptz NOT NULL DEFAULT now(),
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_registrations_distance_fk FOREIGN KEY (distance_id, event_id)
    REFERENCES event_distances (id, event_id),
  CONSTRAINT event_registrations_bib_uq UNIQUE (event_id, bib_number)
);
CREATE UNIQUE INDEX event_registrations_active_uq ON event_registrations (event_id, user_id)
  WHERE status IN ('pending', 'confirmed', 'waitlist');
CREATE INDEX event_registrations_waitlist_idx ON event_registrations (distance_id, created_at) WHERE status = 'waitlist';
CREATE INDEX event_registrations_event_status_idx ON event_registrations (event_id, status);
CREATE INDEX event_registrations_user_idx ON event_registrations (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION touch_status_changed_at() RETURNS trigger AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.status_changed_at := now();
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER trg_event_registrations_status BEFORE UPDATE ON event_registrations
  FOR EACH ROW EXECUTE FUNCTION touch_status_changed_at();

CREATE TABLE event_results (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  event_id            uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  distance_id         uuid NOT NULL,
  registration_id     uuid REFERENCES event_registrations (id) ON DELETE SET NULL,
  user_id             uuid REFERENCES users (id) ON DELETE SET NULL,
  participant_name    text NOT NULL,
  bib_number          integer,
  gender              text CHECK (gender IS NULL OR gender IN ('m', 'f')),
  category            text,
  status              text NOT NULL CHECK (status IN ('finished', 'dnf', 'dns', 'dsq', 'otl')),
  finish_time_ms      bigint CHECK (finish_time_ms IS NULL OR finish_time_ms >= 0),
  rank_overall        integer CHECK (rank_overall IS NULL OR rank_overall > 0),
  rank_gender         integer CHECK (rank_gender IS NULL OR rank_gender > 0),
  splits              jsonb,
  credited_distance_km numeric(7, 2),
  credited_ascent_m   integer,
  published_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_results_distance_fk FOREIGN KEY (distance_id, event_id)
    REFERENCES event_distances (id, event_id)
);
CREATE UNIQUE INDEX event_results_registration_uq ON event_results (registration_id) WHERE registration_id IS NOT NULL;
CREATE UNIQUE INDEX event_results_rank_uq ON event_results (distance_id, rank_overall) WHERE rank_overall IS NOT NULL;
CREATE INDEX event_results_event_idx ON event_results (event_id, distance_id);
CREATE INDEX event_results_user_finished_idx ON event_results (user_id) WHERE status = 'finished';
CREATE INDEX event_results_name_trgm ON event_results USING gin (participant_name gin_trgm_ops);

CREATE TABLE event_protocols (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  event_id     uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  file_id      uuid REFERENCES files (id) ON DELETE SET NULL,
  kind         text NOT NULL CHECK (kind IN ('preliminary', 'final')),
  published_by uuid REFERENCES users (id) ON DELETE SET NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX event_protocols_final_uq ON event_protocols (event_id) WHERE kind = 'final';
CREATE INDEX event_protocols_event_idx ON event_protocols (event_id, published_at DESC);

CREATE TABLE weather_cache (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lat_key            numeric(5, 2) NOT NULL,
  lon_key            numeric(6, 2) NOT NULL,
  forecast_at        timestamptz NOT NULL,
  temperature_c      real,
  precipitation_mm   real,
  precipitation_prob smallint,
  wind_speed_ms      real,
  wind_gust_ms       real,
  wind_dir_deg       smallint,
  weather_code       smallint,
  fetched_at         timestamptz NOT NULL DEFAULT now(),
  model              text,
  CONSTRAINT weather_cache_cell_uq UNIQUE (lat_key, lon_key, forecast_at)
);
CREATE INDEX weather_cache_forecast_idx ON weather_cache (forecast_at);

CREATE TABLE notifications (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  channel         text NOT NULL CHECK (channel IN ('vk', 'email', 'telegram')),
  type            text NOT NULL,
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedup_key       text NOT NULL UNIQUE,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped', 'dead')),
  attempts        integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  sent_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_pending_idx ON notifications (next_attempt_at) WHERE status = 'pending';
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_cleanup_idx ON notifications (created_at) WHERE status <> 'pending';

CREATE TABLE user_notification_settings (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('vk', 'email', 'telegram', 'in_app')),
  type    text NOT NULL DEFAULT '*',
  enabled boolean NOT NULL,
  PRIMARY KEY (user_id, channel, type)
);

CREATE TABLE audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id    uuid REFERENCES users (id) ON DELETE SET NULL,
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   uuid,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip          inet,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id, created_at);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_id, created_at);
CREATE INDEX audit_log_created_idx ON audit_log (created_at);

-- ───────────────────────── Функции и представления ─────────────────────────

-- Фаза события вычисляется на лету и никогда не хранится.
CREATE OR REPLACE FUNCTION event_phase(e events) RETURNS text AS $$
  SELECT CASE
    WHEN e.status = 'cancelled' THEN 'cancelled'
    WHEN e.status = 'completed' OR e.end_at <= now() THEN 'finished'
    WHEN e.start_at <= now() THEN 'in_progress'
    WHEN e.registration_deadline IS NOT NULL AND e.registration_deadline <= now() THEN 'registration_closed'
    WHEN e.registration_opens_at IS NOT NULL AND e.registration_opens_at > now() THEN 'registration_soon'
    ELSE 'registration_open'
  END
$$ LANGUAGE sql STABLE;

CREATE VIEW v_user_stats_yearly AS
SELECT r.user_id,
       EXTRACT(YEAR FROM (e.start_at AT TIME ZONE e.timezone))::integer AS season_year,
       count(*) FILTER (WHERE r.status <> 'dns')                      AS starts,
       count(*) FILTER (WHERE r.status = 'finished')                  AS finishes,
       COALESCE(sum(r.credited_distance_km) FILTER (WHERE r.status = 'finished'), 0) AS total_km,
       COALESCE(sum(r.credited_ascent_m) FILTER (WHERE r.status = 'finished'), 0)    AS total_ascent_m,
       avg(r.credited_distance_km) FILTER (WHERE r.status = 'finished') AS avg_distance_km
  FROM event_results r
  JOIN events e ON e.id = r.event_id
 WHERE r.user_id IS NOT NULL AND e.status = 'completed'
 GROUP BY r.user_id, EXTRACT(YEAR FROM (e.start_at AT TIME ZONE e.timezone));

-- ───────────────────────── Сиды справочников ─────────────────────────

INSERT INTO disciplines (code, title, color_token, sort_order) VALUES
  ('road',   'Шоссе',  'sky',     1),
  ('mtb',    'МТБ',    'emerald', 2),
  ('gravel', 'Гравий', 'amber',   3);

INSERT INTO event_formats (code, title, result_kind, supports_checkpoints, sort_order) VALUES
  ('race',        'Гонка с общим стартом', 'ranked',        false, 1),
  ('time_trial',  'Разделка',              'ranked',        false, 2),
  ('criterium',   'Критериум',             'ranked',        false, 3),
  ('xc_marathon', 'МТБ-марафон',           'ranked',        false, 4),
  ('brevet',      'Бревет',                'pass_fail',     true,  5),
  ('group_ride',  'Любительский заезд',    'participation', false, 6),
  ('training',    'Тренировка',            'participation', false, 7);
