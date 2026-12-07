CREATE TABLE IF NOT EXISTS echo_hybrid_peer_bridges (
 owner_id text NOT NULL, universe_id text NOT NULL, kindroid_character_id text NOT NULL,
 kyrune_character_id text NOT NULL, kindroid_group_id text NOT NULL UNIQUE, kin_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,kindroid_character_id,kyrune_character_id),
 FOREIGN KEY(owner_id,universe_id) REFERENCES echo_universes(owner_id,universe_id) ON DELETE CASCADE,
 CHECK(kindroid_character_id<>kyrune_character_id)
);
CREATE TABLE IF NOT EXISTS echo_hybrid_peer_receipts (
 kindroid_group_id text NOT NULL REFERENCES echo_hybrid_peer_bridges(kindroid_group_id) ON DELETE CASCADE,
 incoming_id text NOT NULL, payload_hash text NOT NULL, status text NOT NULL,
 reply_text text, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(kindroid_group_id,incoming_id),
 CHECK(status IN ('sending','context_sent','generating','completed','context_rate_limited','reply_rate_limited','ambiguous'))
);
