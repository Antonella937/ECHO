-- Isolated pilot only. No changes to native Kindroid memory.
ALTER TABLE echo_bridge_pilot_jobs ADD COLUMN IF NOT EXISTS memory_scanned_at timestamptz;
CREATE TABLE IF NOT EXISTS echo_bridge_pilot_memory_candidates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kin_id text NOT NULL,
 thread_id uuid NOT NULL,
 source_job_id uuid NOT NULL REFERENCES echo_bridge_pilot_jobs(id),
 speaker text NOT NULL CHECK(speaker IN ('user','character')),
 kind text NOT NULL CHECK(kind IN ('explicit_memory','possible_event','possible_commitment','possible_relationship')),
 quote text NOT NULL CHECK(length(quote) BETWEEN 1 AND 600),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(source_job_id,speaker)
);
CREATE INDEX IF NOT EXISTS echo_bridge_pilot_candidate_scope ON echo_bridge_pilot_memory_candidates(kin_id,thread_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS echo_bridge_pilot_unscanned ON echo_bridge_pilot_jobs(kin_id,completed_at,id) WHERE status='done' AND thread_id IS NOT NULL AND raw_message IS NOT NULL AND memory_scanned_at IS NULL;
