-- Transport Feedback — initial schema
-- Domain: routes -> trips -> feedback (1..5 rating + category + comment) with a
-- server-enforced feedback window, one-feedback-per-trip rule, acknowledgment
-- lifecycle that requires an official response, and per-route aggregates.

CREATE TABLE IF NOT EXISTS schema_migrations (
  filename   text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  role          text NOT NULL CHECK (role IN ('admin','staff','passenger')),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

-- Only the SHA-256 hash of a session token is ever stored; the raw token lives
-- in the client's httpOnly cookie and never touches the database.
CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

-- A transport line (bus/metro/tram/ferry). Retired lines are flagged inactive
-- rather than deleted so historical feedback keeps its context.
CREATE TABLE routes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL,
  name       text NOT NULL,
  mode       text NOT NULL CHECK (mode IN ('bus','metro','tram','ferry')),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (char_length(code) BETWEEN 2 AND 12),
  CHECK (char_length(name) BETWEEN 2 AND 120)
);
CREATE UNIQUE INDEX routes_code_unique ON routes (lower(code));
CREATE INDEX routes_mode_idx ON routes (mode);

-- One scheduled departure of a route. Feedback is only allowed inside the
-- window [departs_at, departs_at + 14 days] - enforced by the service layer.
CREATE TABLE trips (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id    uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  departs_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trips_route_idx ON trips (route_id, departs_at DESC);
CREATE INDEX trips_departs_idx ON trips (departs_at DESC);

-- One rating per passenger per trip, backed by the unique index below so
-- concurrent duplicate submissions cannot both land.
CREATE TABLE feedback (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id      uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  passenger_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating       smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  category     text NOT NULL
               CHECK (category IN ('punctuality','cleanliness','safety','staff','information','comfort')),
  comment      text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'open'
               CHECK (status IN ('open','acknowledged','resolved')),
  response     text NOT NULL DEFAULT '',
  responded_by uuid REFERENCES users(id),
  responded_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (char_length(comment) <= 2000),
  CHECK (char_length(response) <= 2000),
  -- An official response is part of acknowledging/resolving: no status beyond
  -- `open` may exist without one (also asserted friendlier in the service).
  CHECK (status = 'open' OR char_length(response) > 0),
  CHECK (responded_at IS NULL OR char_length(response) > 0)
);
CREATE UNIQUE INDEX feedback_one_per_trip_passenger
  ON feedback (trip_id, passenger_id);
CREATE INDEX feedback_passenger_idx ON feedback (passenger_id, created_at DESC);
CREATE INDEX feedback_status_idx ON feedback (status, created_at DESC);
CREATE INDEX feedback_trip_idx ON feedback (trip_id);
-- Fast "needs a response" queue.
CREATE INDEX feedback_open_idx ON feedback (created_at) WHERE status = 'open';

-- Append-only audit trail of what happened to a feedback entry.
CREATE TABLE feedback_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id uuid NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  type        text NOT NULL CHECK (type IN ('created','status_changed','responded')),
  from_value  text,
  to_value    text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_events_idx ON feedback_events (feedback_id, created_at);
