-- Explicit per-character photo sharing and paid camera opt-ins, off by default.
CREATE TABLE IF NOT EXISTS echo_character_camera_preferences (
 owner_id text NOT NULL, universe_id text NOT NULL, character_id text NOT NULL,
 gallery_enabled boolean NOT NULL DEFAULT false,
 generation_enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,character_id)
);
