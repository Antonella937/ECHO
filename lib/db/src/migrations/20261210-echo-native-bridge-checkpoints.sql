-- Add native-generation checkpoints to the existing durable bridge outbox.
-- NULL native_state identifies legacy Ask jobs; they are never replayed as native.
ALTER TABLE echo_bridge_dm_outbox
  ADD COLUMN IF NOT EXISTS native_state text,
  ADD COLUMN IF NOT EXISTS native_answer text,
  ADD COLUMN IF NOT EXISTS native_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS native_retry_at timestamptz,
  ADD COLUMN IF NOT EXISTS native_attempts integer NOT NULL DEFAULT 0;
