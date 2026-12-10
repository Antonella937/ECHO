-- Apply explicitly to the isolated ECHO pilot before enabling distributed presence.
BEGIN;
CREATE TABLE IF NOT EXISTS echo_texts_presence (
 owner_id text NOT NULL,
 universe_id text NOT NULL,
 actor_id text NOT NULL,
 thread_id text NOT NULL,
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(owner_id,universe_id,actor_id,thread_id)
);
CREATE INDEX IF NOT EXISTS echo_texts_presence_expiry ON echo_texts_presence(expires_at);
COMMIT;
