CREATE TABLE IF NOT EXISTS echo_hybrid_shared_channels (
 owner_id text NOT NULL, universe_id text NOT NULL, channel_kind text NOT NULL CHECK(channel_kind IN ('group','scene')),
 channel_id text NOT NULL, kindroid_group_id text NOT NULL UNIQUE, roster jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,channel_kind,channel_id),
 FOREIGN KEY(owner_id,universe_id) REFERENCES echo_universes(owner_id,universe_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS echo_hybrid_shared_turns (
 kindroid_group_id text NOT NULL REFERENCES echo_hybrid_shared_channels(kindroid_group_id) ON DELETE CASCADE,
 turn_key text NOT NULL, payload_hash text NOT NULL, status text NOT NULL CHECK(status IN ('sending','generating','completed','ambiguous','context_rate_limited','reply_rate_limited')),
 reply_text text, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(kindroid_group_id,turn_key)
);
