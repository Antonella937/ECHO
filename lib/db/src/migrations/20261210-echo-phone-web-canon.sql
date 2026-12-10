-- Isolated owner/universe/character public web evidence. Apply to staging first.
CREATE TABLE IF NOT EXISTS echo_phone_web_settings (
 owner_id text NOT NULL, universe_id text NOT NULL, character_id text NOT NULL,
 enabled boolean NOT NULL DEFAULT false, public_name text NOT NULL DEFAULT '',
 professional_team text NOT NULL DEFAULT '', canon_enabled boolean NOT NULL DEFAULT false,
 share_team boolean NOT NULL DEFAULT false,
 auto_refresh boolean NOT NULL DEFAULT false,
 budget_day date, budget_used integer NOT NULL DEFAULT 0 CHECK(budget_used BETWEEN 0 AND 5),
 PRIMARY KEY(owner_id,universe_id,character_id)
);
CREATE TABLE IF NOT EXISTS echo_phone_web_search (
 owner_id text NOT NULL, universe_id text NOT NULL, character_id text NOT NULL,
 id text NOT NULL, query text NOT NULL, kind text NOT NULL CHECK(kind IN ('web','career','team')),
 status text NOT NULL CHECK(status IN ('pending','done','failed')), results jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,character_id,id)
);
CREATE INDEX IF NOT EXISTS echo_phone_web_search_daily ON echo_phone_web_search(owner_id,universe_id,character_id,created_at);
CREATE TABLE IF NOT EXISTS echo_phone_canon_reference (
 owner_id text NOT NULL, universe_id text NOT NULL, character_id text NOT NULL,
 id text NOT NULL, identity text NOT NULL, kind text NOT NULL CHECK(kind IN ('career','team')),
 title text NOT NULL, url text NOT NULL, snippet text NOT NULL, found_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'candidate' CHECK(status IN ('candidate','approved','dismissed')),
 PRIMARY KEY(owner_id,universe_id,character_id,id),
 UNIQUE(owner_id,universe_id,character_id,kind,identity,url)
);
