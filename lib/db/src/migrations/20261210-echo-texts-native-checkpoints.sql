-- Cache generated Texts answers before committing them to the phone state.
CREATE TABLE IF NOT EXISTS echo_phone_native_text_replies (
 owner_id text NOT NULL, universe_id text NOT NULL, actor_id text NOT NULL,
 peer_id text NOT NULL, attempt_id text NOT NULL, is_group boolean NOT NULL,
 anchor_id text, fingerprint text NOT NULL, members text, reply_text text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz,
 PRIMARY KEY(owner_id,universe_id,attempt_id)
);
CREATE INDEX IF NOT EXISTS echo_phone_native_text_pending_idx
 ON echo_phone_native_text_replies(created_at) WHERE delivered_at IS NULL;

ALTER TABLE echo_phone_native_text_replies ADD COLUMN IF NOT EXISTS native_group_id text, ADD COLUMN IF NOT EXISTS native_kin_id text, ADD COLUMN IF NOT EXISTS native_dispatch_at timestamptz;
