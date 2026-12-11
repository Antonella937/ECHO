-- Explicit per-character photo sharing and paid camera opt-ins, off by default.
CREATE TABLE IF NOT EXISTS echo_character_camera_preferences (
 owner_id text NOT NULL, universe_id text NOT NULL, character_id text NOT NULL,
 gallery_enabled boolean NOT NULL DEFAULT false,
 generation_enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,character_id)
);

-- Native group turns enqueue their own exact message. No history scraping.
CREATE TABLE IF NOT EXISTS echo_group_camera_jobs (
 owner_id text NOT NULL, universe_id text NOT NULL, group_id text NOT NULL,
 message_id text NOT NULL, character_id text NOT NULL, body_hash text NOT NULL,
 audience jsonb NOT NULL, status text NOT NULL DEFAULT 'pending'
 CHECK(status IN ('pending','processing','attached','skipped','uncertain')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,group_id,message_id)
);
