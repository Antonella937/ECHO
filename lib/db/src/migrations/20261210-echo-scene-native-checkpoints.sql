-- Native scene delivery and generation receipts; NULL means legacy or non-native.
ALTER TABLE echo_scene_events
 ADD COLUMN IF NOT EXISTS native_delivery_state text,
 ADD COLUMN IF NOT EXISTS native_reply_state text,
 ADD COLUMN IF NOT EXISTS native_reply_text text;
CREATE INDEX IF NOT EXISTS echo_scene_native_pending_idx
 ON echo_scene_events(owner_id,universe_id,scene_id)
 WHERE native_reply_state IN ('dispatching','saved') OR native_delivery_state IN ('dispatching','uncertain');

ALTER TABLE echo_scene_events ADD COLUMN IF NOT EXISTS native_dispatch_at timestamptz, ADD COLUMN IF NOT EXISTS native_group_id text, ADD COLUMN IF NOT EXISTS native_kin_id text, ADD COLUMN IF NOT EXISTS native_payload text;
