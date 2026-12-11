CREATE TABLE IF NOT EXISTS echo_native_peer_pilot (
 owner_id text NOT NULL, universe_id text NOT NULL, job_key text NOT NULL,
 source_id text NOT NULL, phase integer NOT NULL DEFAULT 0 CHECK (phase BETWEEN 0 AND 2),
 status text NOT NULL CHECK (status IN ('reserved','context_dispatching','ready','dispatching','saved','committed','uncertain','blocked')),
 thread_hash text NOT NULL, answer text, error_code text, run_id integer,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,universe_id,job_key)
);