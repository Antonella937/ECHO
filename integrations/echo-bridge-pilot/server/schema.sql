-- Isolated pilot only. Apply to an isolated Neon branch, not production.
CREATE TABLE IF NOT EXISTS echo_bridge_pilot_jobs (
  id uuid PRIMARY KEY,
  wake_hash text NOT NULL CHECK (length(wake_hash)=64),
  kin_id text NOT NULL,
  prompt text NOT NULL CHECK (length(prompt) BETWEEN 1 AND 7900),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','started','uncertain','done')),
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  completed_at timestamptz,
  answer text,
  model_ms integer CHECK (model_ms BETWEEN 0 AND 120000),
  CHECK ((status='done') = (answer IS NOT NULL AND completed_at IS NOT NULL))
);
-- One generation at a time for this single-Kin pilot.
CREATE UNIQUE INDEX IF NOT EXISTS echo_bridge_pilot_one_started ON echo_bridge_pilot_jobs ((1)) WHERE status='started';
