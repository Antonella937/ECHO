-- Freeze legacy effective permissions once, then keep four independent switches.
BEGIN;
ALTER TABLE echo_ai_autonomy_characters ADD COLUMN IF NOT EXISTS direct_reply_enabled boolean;
ALTER TABLE echo_ai_autonomy_characters ADD COLUMN IF NOT EXISTS story_reply_enabled boolean;
INSERT INTO echo_ai_autonomy_characters(owner_id,universe_id,character_id)
SELECT u.owner_id,u.universe_id,c->>'id' FROM echo_universes u
CROSS JOIN LATERAL jsonb_array_elements(u.state->'characters') c
WHERE u.archived_at IS NULL AND u.deleted_at IS NULL AND COALESCE(c->>'archived','false')<>'true'
AND c->>'id'<>u.state->>'primaryCharacterId'
ON CONFLICT DO NOTHING;
UPDATE echo_ai_autonomy_characters a SET direct_reply_enabled =
  (a.enabled OR a.dm_enabled OR EXISTS(SELECT 1 FROM echo_kindroid_character_links l WHERE l.owner_id=a.owner_id AND l.universe_id=a.universe_id AND l.character_id=a.character_id AND l.enabled=true))
WHERE direct_reply_enabled IS NULL;
UPDATE echo_ai_autonomy_characters a SET story_reply_enabled =
  COALESCE((SELECT CASE WHEN u.state #>> ARRAY['settings','storyInteractionPermissions',a.character_id] IN ('true','false') THEN (u.state #>> ARRAY['settings','storyInteractionPermissions',a.character_id])::boolean END FROM echo_universes u WHERE u.owner_id=a.owner_id AND u.universe_id=a.universe_id),a.enabled)
WHERE story_reply_enabled IS NULL;
ALTER TABLE echo_ai_autonomy_characters ALTER COLUMN direct_reply_enabled SET DEFAULT false, ALTER COLUMN direct_reply_enabled SET NOT NULL, ALTER COLUMN story_reply_enabled SET DEFAULT false, ALTER COLUMN story_reply_enabled SET NOT NULL;
COMMIT;
