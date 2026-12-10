-- Add per-character message reactions and favorites to group and scene messages.
ALTER TABLE echo_group_messages ADD COLUMN IF NOT EXISTS reactions jsonb NOT NULL DEFAULT '{}'::jsonb, ADD COLUMN IF NOT EXISTS saved_by jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE echo_scene_events ADD COLUMN IF NOT EXISTS reactions jsonb NOT NULL DEFAULT '{}'::jsonb, ADD COLUMN IF NOT EXISTS saved_by jsonb NOT NULL DEFAULT '[]'::jsonb;
