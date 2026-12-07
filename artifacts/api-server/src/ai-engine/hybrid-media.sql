CREATE TABLE IF NOT EXISTS echo_hybrid_group_media_context (
 owner_id text NOT NULL, universe_id text NOT NULL, group_id text NOT NULL, message_id text NOT NULL,
 attachment_hash text NOT NULL, evidence text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,group_id,message_id,attachment_hash),
 FOREIGN KEY(owner_id,universe_id) REFERENCES echo_universes(owner_id,universe_id) ON DELETE CASCADE
);
