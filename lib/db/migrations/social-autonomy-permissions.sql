-- Backward-compatible: existing opt-in and behavior remain unchanged.
ALTER TABLE echo_ai_autonomy_characters
  ADD COLUMN IF NOT EXISTS social_permissions jsonb NOT NULL DEFAULT '{}'::jsonb;
