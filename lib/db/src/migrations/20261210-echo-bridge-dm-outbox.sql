-- Apply only before the private bridge rollout. No existing content is modified.
CREATE TABLE IF NOT EXISTS echo_bridge_dm_outbox (
 owner_id text NOT NULL,
 universe_id text NOT NULL,
 character_id text NOT NULL,
 message_id text NOT NULL,
 kin_id text NOT NULL,
 job_id uuid NOT NULL UNIQUE,
 prompt text NOT NULL CHECK (length(prompt) BETWEEN 1 AND 24000),
 replay_attempts integer NOT NULL DEFAULT 0 CHECK (replay_attempts BETWEEN 0 AND 3),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,character_id,message_id)
);
