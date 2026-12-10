-- Additive migration for the isolated pilot database ONLY.
ALTER TABLE echo_bridge_pilot_jobs ADD COLUMN IF NOT EXISTS automatic boolean NOT NULL DEFAULT false;
ALTER TABLE echo_bridge_pilot_jobs ADD COLUMN IF NOT EXISTS wake_attempts integer NOT NULL DEFAULT 0 CHECK (wake_attempts BETWEEN 0 AND 3);
ALTER TABLE echo_bridge_pilot_jobs ADD COLUMN IF NOT EXISTS recovery_attempts integer NOT NULL DEFAULT 0 CHECK (recovery_attempts BETWEEN 0 AND 2);
ALTER TABLE echo_bridge_pilot_jobs ADD COLUMN IF NOT EXISTS next_wake_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS echo_bridge_pilot_queue_idx ON echo_bridge_pilot_jobs(kin_id,created_at,id) WHERE automatic AND status IN ('queued','started');
