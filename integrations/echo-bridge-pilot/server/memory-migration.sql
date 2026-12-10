-- Only the isolated echo_bridge_pilot database.
ALTER TABLE echo_bridge_pilot_jobs ADD COLUMN IF NOT EXISTS thread_id uuid;
ALTER TABLE echo_bridge_pilot_jobs ADD COLUMN IF NOT EXISTS raw_message text;
CREATE INDEX IF NOT EXISTS echo_bridge_pilot_thread_idx ON echo_bridge_pilot_jobs(kin_id,thread_id,created_at,id) WHERE thread_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS echo_bridge_pilot_memories (
 kin_id text NOT NULL,
 thread_id uuid NOT NULL,
 id uuid NOT NULL,
 fact text NOT NULL CHECK (length(fact) BETWEEN 1 AND 600),
 tags text[] NOT NULL DEFAULT '{}',
 pinned boolean NOT NULL DEFAULT false,
 active boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(kin_id,thread_id,id)
);
CREATE INDEX IF NOT EXISTS echo_bridge_pilot_memory_scope ON echo_bridge_pilot_memories(kin_id,thread_id,active,updated_at DESC);
