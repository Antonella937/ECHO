import {db} from "@workspace/db";
import {sql} from "drizzle-orm";
import {isAutonomyOwnerAuthorized} from "./constants";
/** Reuse only short, already published autonomous captions. No private content or extra model calls. */
export function noteFromCaption(value:unknown){
 if(typeof value!=="string")return null;
 const line=value.trim().replace(/\s+/g," ");
 if(!line||Array.from(line).length>60||/https?:\/\/|\[|\]|@|#|\*/u.test(line))return null;
 return line;
}
export async function scanAutonomousInboxNote(){
 const ownerId=process.env.ECHO_BRIDGE_DM_OWNER_ID;
 if(!ownerId||!isAutonomyOwnerAuthorized(ownerId)||process.env.ECHO_INBOX_NOTES_AUTONOMY_ENABLED!=="true")return;
 // Narrow opt-in, primary universe only. Do not read DMs, private notes or scenes.
 const result=await db.execute(sql`SELECT p.character_id,post->>'id' AS source_id,post->>'caption' AS caption
 FROM echo_dm_conversation_preferences p
 JOIN echo_universes u ON u.owner_id=p.owner_id AND u.universe_id=p.universe_id
 CROSS JOIN LATERAL jsonb_array_elements(COALESCE(u.state->'posts','[]'::jsonb)) post
 JOIN echo_ai_autonomy_characters c ON c.owner_id=p.owner_id AND c.universe_id=p.universe_id AND c.character_id=p.character_id
 JOIN echo_ai_autonomy_owners o ON o.owner_id=p.owner_id
 WHERE p.owner_id=${ownerId} AND p.universe_id='primary' AND p.preferences->'inboxNoteAuto'='true'::jsonb
 AND u.archived_at IS NULL AND u.deleted_at IS NULL AND NOT o.kill_switch_engaged AND c.enabled=true
 AND COALESCE(u.state->'settings'->>'autonomyPaused','false')<>'true'
 AND p.character_id<>u.state->>'primaryCharacterId'
 AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'characters') ch WHERE ch->>'id'=p.character_id AND COALESCE(ch->>'archived','false')<>'true' AND COALESCE(ch->>'privateAccount','false')<>'true')
 AND post->>'authorId'=p.character_id AND post->>'origin'='autonomy'
 AND (post->>'createdAt')::timestamptz>now()-interval '24 hours'
 AND length(post->>'caption') BETWEEN 1 AND 60
 AND COALESCE(p.preferences->>'inboxNoteLastSource','')<>post->>'id'
 AND COALESCE((p.preferences->>'inboxNoteLastAt')::bigint,0)<(extract(epoch from now()-interval '24 hours')*1000)::bigint
 AND COALESCE((p.preferences->'inboxNote'->>'at')::bigint,0)<(extract(epoch from now()-interval '24 hours')*1000)::bigint
 ORDER BY (post->>'createdAt')::timestamptz DESC LIMIT 8`);
 for(const row of result.rows){
  const text=noteFromCaption(row.caption);if(!text||typeof row.source_id!=="string"||typeof row.character_id!=="string")continue;
  const at=Date.now(),note=JSON.stringify({text,at,origin:"autonomy"});
  const updated=await db.execute(sql`UPDATE echo_dm_conversation_preferences p SET preferences=COALESCE(p.preferences,'{}'::jsonb)||${JSON.stringify({inboxNote:JSON.parse(note),inboxNoteLastSource:row.source_id,inboxNoteLastAt:at})}::jsonb,updated_at=now()
   WHERE p.owner_id=${ownerId} AND p.universe_id='primary' AND p.character_id=${row.character_id} AND p.preferences->'inboxNoteAuto'='true'::jsonb
   AND COALESCE(p.preferences->>'inboxNoteLastSource','')<>${row.source_id}
   AND COALESCE((p.preferences->>'inboxNoteLastAt')::bigint,0)<${at-86400000}
   AND COALESCE((p.preferences->'inboxNote'->>'at')::bigint,0)<${at-86400000}
   AND EXISTS(SELECT 1 FROM echo_universes u JOIN echo_ai_autonomy_characters c ON c.owner_id=u.owner_id AND c.universe_id=u.universe_id AND c.character_id=p.character_id JOIN echo_ai_autonomy_owners o ON o.owner_id=u.owner_id WHERE u.owner_id=p.owner_id AND u.universe_id=p.universe_id AND u.archived_at IS NULL AND u.deleted_at IS NULL AND NOT o.kill_switch_engaged AND c.enabled=true AND COALESCE(u.state->'settings'->>'autonomyPaused','false')<>'true' AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'posts') post WHERE post->>'id'=${row.source_id} AND post->>'authorId'=p.character_id AND post->>'origin'='autonomy' AND post->>'caption'=${String(row.caption)}) AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'characters') ch WHERE ch->>'id'=p.character_id AND COALESCE(ch->>'archived','false')<>'true' AND COALESCE(ch->>'privateAccount','false')<>'true'))
   RETURNING character_id`);
  if(updated.rows.length)return;
 }
}
