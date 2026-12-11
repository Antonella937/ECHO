-- Durable, one-shot private photo outreach. Never re-dispatch an ambiguous native turn.
CREATE TABLE IF NOT EXISTS echo_native_photo_outreach (
  owner_id text NOT NULL,
  universe_id text NOT NULL,
  character_id text NOT NULL,
  recipient_id text NOT NULL,
  job_key text NOT NULL,
  run_id integer NOT NULL,
  photo_id uuid NOT NULL,
  journal_id uuid NOT NULL,
  kin_id text NOT NULL,
  media_ref text NOT NULL,
  thread_hash text NOT NULL,
  prompt_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('reserved','dispatching','saved','committed','failed','uncertain','blocked')),
  answer text,
  message_id text,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,universe_id,job_key),
  UNIQUE(owner_id,universe_id,character_id,photo_id)
);
