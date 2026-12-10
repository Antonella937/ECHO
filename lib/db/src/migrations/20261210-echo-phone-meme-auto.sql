-- Foreground autonomous meme jobs; one durable attempt per character/day.
CREATE TABLE IF NOT EXISTS echo_phone_meme_auto (
 owner_id text NOT NULL, universe_id text NOT NULL, character_id text NOT NULL,
 enabled boolean NOT NULL DEFAULT false, peer_id text NOT NULL DEFAULT '',
 send_enabled boolean NOT NULL DEFAULT false,
 PRIMARY KEY(owner_id,universe_id,character_id)
);
CREATE TABLE IF NOT EXISTS echo_phone_meme_jobs (
 owner_id text NOT NULL, universe_id text NOT NULL, character_id text NOT NULL,
 id text NOT NULL, day date NOT NULL, peer_id text NOT NULL, anchor text NOT NULL,
 status text NOT NULL CHECK(status IN ('claimed','planned','finishing','done','failed','skipped')),
 top_text text, bottom_text text, send_requested boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,character_id,id),
 UNIQUE(owner_id,universe_id,character_id,day)
);
