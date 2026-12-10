-- Explicit pilot push requests only; no historical messages automatically notify.
CREATE TABLE IF NOT EXISTS echo_bridge_pilot_push (
 job_id uuid PRIMARY KEY REFERENCES echo_bridge_pilot_jobs(id),
 request_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 owner_id text NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','accepted','no_subscription','failed')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 provider_id text
);
