-- Run only against the owner's ECHO database, in a private session.
-- Read-only source extraction; do not commit or upload the output to GitHub.
WITH pv AS (
 SELECT owner_id,universe_id,state FROM echo_universes
 WHERE universe_id='primary' AND deleted_at IS NULL
 AND EXISTS (SELECT 1 FROM jsonb_array_elements(state->'characters') c WHERE c->>'handle'='prettyviolence')
), unique_pv AS (SELECT * FROM pv WHERE (SELECT count(*) FROM pv)=1),
tracks AS (SELECT t.* FROM unique_pv p JOIN echo_music_library t USING(owner_id)
 WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(p.state->'characters') c WHERE c->>'id'=t.character_id))
SELECT jsonb_build_object(
 'version',1,'state',p.state,
 'links',coalesce((SELECT jsonb_agg(to_jsonb(l)-'owner_id'-'universe_id') FROM echo_kindroid_character_links l WHERE l.owner_id=p.owner_id AND l.universe_id=p.universe_id),'[]'::jsonb),
 'groups',coalesce((SELECT jsonb_agg(to_jsonb(g)-'owner_id'-'universe_id') FROM echo_group_conversations g WHERE g.owner_id=p.owner_id AND g.universe_id=p.universe_id),'[]'::jsonb),
 'groupMessages',coalesce((SELECT jsonb_agg(to_jsonb(m)-'owner_id'-'universe_id' ORDER BY m.created_at) FROM echo_group_messages m WHERE m.owner_id=p.owner_id AND m.universe_id=p.universe_id),'[]'::jsonb),
 'gallery',coalesce((SELECT jsonb_agg(to_jsonb(g)-'owner_id'-'universe_id' ORDER BY g.created_at) FROM echo_character_gallery g WHERE g.owner_id=p.owner_id AND g.universe_id=p.universe_id),'[]'::jsonb)
,
 'scenes',coalesce((SELECT jsonb_agg(to_jsonb(x)-'owner_id'-'universe_id' ORDER BY x.created_at) FROM echo_scenes x WHERE x.owner_id=p.owner_id AND x.universe_id=p.universe_id),'[]'::jsonb),
 'sceneEvents',coalesce((SELECT jsonb_agg(to_jsonb(x)-'owner_id'-'universe_id' ORDER BY x.created_at) FROM echo_scene_events x WHERE x.owner_id=p.owner_id AND x.universe_id=p.universe_id),'[]'::jsonb),
 'sceneMemories',coalesce((SELECT jsonb_agg(to_jsonb(x)-'owner_id'-'universe_id' ORDER BY x.updated_at) FROM echo_scene_memory x WHERE x.owner_id=p.owner_id AND x.universe_id=p.universe_id),'[]'::jsonb),
 'scenePresence',coalesce((SELECT jsonb_agg(to_jsonb(x)-'owner_id'-'universe_id' ORDER BY x.updated_at) FROM echo_scene_presence x WHERE x.owner_id=p.owner_id AND x.universe_id=p.universe_id),'[]'::jsonb),
 'memories',coalesce((SELECT jsonb_agg(to_jsonb(x)-'owner_id'-'universe_id' ORDER BY x.occurred_at) FROM echo_memory_archive x WHERE x.owner_id=p.owner_id AND x.universe_id=p.universe_id),'[]'::jsonb),
 'relationshipLedger',coalesce((SELECT jsonb_agg(to_jsonb(x)-'owner_id'-'universe_id' ORDER BY x.last_applied_at) FROM echo_relationship_ledger x WHERE x.owner_id=p.owner_id AND x.universe_id=p.universe_id),'[]'::jsonb)
,
 'musicTracks',coalesce((SELECT jsonb_agg(to_jsonb(t)-'owner_id' ORDER BY t.created_at) FROM tracks t),'[]'::jsonb),
 'musicArtists',coalesce((SELECT jsonb_agg(to_jsonb(a)-'owner_id') FROM echo_music_artist_profiles a WHERE a.owner_id=p.owner_id AND EXISTS (SELECT 1 FROM tracks t WHERE lower(trim(t.artist_name))=lower(trim(a.artist_key)))),'[]'::jsonb),
 'musicSaves',coalesce((SELECT jsonb_agg(to_jsonb(a)-'owner_id') FROM echo_music_character_saves a JOIN tracks t ON t.owner_id=a.owner_id AND t.id=a.track_id WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(p.state->'characters') c WHERE c->>'id'=a.character_id)),'[]'::jsonb),
 'musicShares',coalesce((SELECT jsonb_agg(to_jsonb(a)-'owner_id') FROM echo_music_shares a JOIN tracks t ON t.owner_id=a.owner_id AND t.id=a.track_id),'[]'::jsonb)
,
 'privacy',coalesce((SELECT jsonb_agg(to_jsonb(x)-'owner_id'-'universe_id') FROM echo_character_privacy x WHERE x.owner_id=p.owner_id AND x.universe_id=p.universe_id),'[]'::jsonb),
 'autonomyCharacters',coalesce((SELECT jsonb_agg(to_jsonb(x)-'owner_id'-'universe_id') FROM echo_ai_autonomy_characters x WHERE x.owner_id=p.owner_id AND x.universe_id=p.universe_id),'[]'::jsonb),
 'autonomyOwners',coalesce((SELECT jsonb_agg(to_jsonb(x)-'owner_id') FROM echo_ai_autonomy_owners x WHERE x.owner_id=p.owner_id),'[]'::jsonb)
) AS private_bundle FROM unique_pv p;
