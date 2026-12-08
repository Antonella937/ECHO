-- Run only against the owner's ECHO database, in a private session.
-- Read-only source extraction; do not commit or upload the output to GitHub.
WITH pv AS (
 SELECT owner_id,universe_id,state FROM echo_universes
 WHERE universe_id='primary' AND deleted_at IS NULL
 AND EXISTS (SELECT 1 FROM jsonb_array_elements(state->'characters') c WHERE c->>'handle'='prettyviolence')
), unique_pv AS (SELECT * FROM pv WHERE (SELECT count(*) FROM pv)=1)
SELECT jsonb_build_object(
 'version',1,'state',p.state,
 'links',coalesce((SELECT jsonb_agg(to_jsonb(l)-'owner_id'-'universe_id') FROM echo_kindroid_character_links l WHERE l.owner_id=p.owner_id AND l.universe_id=p.universe_id),'[]'::jsonb),
 'groups',coalesce((SELECT jsonb_agg(to_jsonb(g)-'owner_id'-'universe_id') FROM echo_group_conversations g WHERE g.owner_id=p.owner_id AND g.universe_id=p.universe_id),'[]'::jsonb),
 'groupMessages',coalesce((SELECT jsonb_agg(to_jsonb(m)-'owner_id'-'universe_id' ORDER BY m.created_at) FROM echo_group_messages m WHERE m.owner_id=p.owner_id AND m.universe_id=p.universe_id),'[]'::jsonb),
 'gallery',coalesce((SELECT jsonb_agg(to_jsonb(g)-'owner_id'-'universe_id' ORDER BY g.created_at) FROM echo_character_gallery g WHERE g.owner_id=p.owner_id AND g.universe_id=p.universe_id),'[]'::jsonb)
) AS private_bundle FROM unique_pv p;
