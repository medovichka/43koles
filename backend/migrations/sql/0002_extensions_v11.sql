-- Расширения v1.1: объявления, соорганизаторы, In-App уведомления.

CREATE TABLE event_announcements (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  event_id   uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  author_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body_md    text NOT NULL CHECK (char_length(body_md) BETWEEN 1 AND 5000),
  body_html  text NOT NULL,
  pinned     boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_announcements_event_idx ON event_announcements (event_id, pinned DESC, created_at DESC);

CREATE TABLE event_collaborators (
  event_id   uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('co_organizer', 'timer')),
  added_by   uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX event_collaborators_user_idx ON event_collaborators (user_id);

CREATE TABLE in_app_notifications (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type       text NOT NULL,
  title      text NOT NULL,
  body       text NOT NULL DEFAULT '',
  link_url   text,
  dedup_key  text UNIQUE,
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX in_app_notifications_user_idx ON in_app_notifications (user_id, created_at DESC);
CREATE INDEX in_app_notifications_unread_idx ON in_app_notifications (user_id) WHERE read_at IS NULL;
