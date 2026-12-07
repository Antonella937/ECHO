CREATE TABLE IF NOT EXISTS echo_character_engine_assignments (
  owner_id text NOT NULL,
  universe_id text NOT NULL,
  character_id text NOT NULL,
  engine text NOT NULL CHECK(engine IN ('kyrune')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,universe_id,character_id)
);
