-- Isolated pilot only; authoritative ECHO context, never replay cached DM history.
ALTER TABLE echo_bridge_pilot_jobs ADD COLUMN IF NOT EXISTS echo_context jsonb;
