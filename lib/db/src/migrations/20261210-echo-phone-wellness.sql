-- Additive private fictional journal storage. Apply to staging first.
CREATE TABLE IF NOT EXISTS echo_phone_wellness (
 owner_id text NOT NULL,
 universe_id text NOT NULL,
 character_id text NOT NULL,
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 state jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (owner_id, universe_id, character_id)
);
