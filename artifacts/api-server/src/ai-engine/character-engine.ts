import { db } from '@workspace/db';
import { sql } from 'drizzle-orm';

// Explicit founder-only rollout; other universes keep their existing routing.
// Active Kin connections always win. No automatic fallback after provider errors.
export function supportsCharacterEngine(ownerId:string,universeId:string) {
  return ownerId === 'user_3LeoBfUicTthDVixNbkPlqXFkdZ' && universeId === 'primary';
}
export function resolveCharacterEngineChoice(hasActiveKin:boolean,override:unknown):'kindroid'|'kyrune'|'default' {
  return hasActiveKin?'kindroid':override==='kyrune'?'kyrune':'default';
}
export async function characterEngine(ownerId:string,universeId:string,characterId:string) {
  if(!supportsCharacterEngine(ownerId,universeId))return 'default';
  const result=await db.execute(sql`SELECT EXISTS(SELECT 1 FROM echo_kindroid_character_links
    WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND enabled=true) AS linked,
    (SELECT engine FROM echo_character_engine_overrides WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId}) AS engine`);
  return resolveCharacterEngineChoice(result.rows[0]?.linked===true,result.rows[0]?.engine);
}

/** Block legacy remote-group delivery after an explicit engine switch until a
 * dedicated mixed-channel relay has been set up. Do not expose old slot owners
 * to the new ECHO character's private conversations. */
export async function hasSecondaryKyruneParticipant(ownerId:string,universeId:string,participantIds:unknown):Promise<boolean>{
  if(!supportsCharacterEngine(ownerId,universeId)||!Array.isArray(participantIds)||!participantIds.length)return false;
  const rows=await db.execute(sql`SELECT 1 FROM echo_character_engine_overrides e
    WHERE e.owner_id=${ownerId} AND e.universe_id=${universeId} AND e.engine='kyrune'
      AND ${JSON.stringify(participantIds)}::jsonb ? e.character_id
      AND NOT EXISTS(SELECT 1 FROM echo_kindroid_character_links k WHERE k.owner_id=e.owner_id AND k.universe_id=e.universe_id AND k.character_id=e.character_id AND k.enabled=true) LIMIT 1`);
  return rows.rows.length>0;
}

/** Pure-local channels are allowed only if every non-owner participant has
 * explicitly opted into Kyrune and no legacy remote group is attached. */
export function isLocalKyruneRoster(participantIds:readonly string[],primaryId:string,kyruneIds:ReadonlySet<string>,remoteGroup:unknown){
  if(remoteGroup!==null&&remoteGroup!==undefined&&remoteGroup!=="")return false;
  const actors=participantIds.filter(id=>id!==primaryId);
  return actors.length>0&&actors.every(id=>kyruneIds.has(id));
}
export async function isLocalSecondaryKyruneChannel(ownerId:string,universeId:string,participantIds:unknown,remoteGroup:unknown):Promise<boolean>{
  if(!supportsCharacterEngine(ownerId,universeId)||!Array.isArray(participantIds)||!participantIds.every(id=>typeof id==="string"))return false;
  if(remoteGroup!==null&&remoteGroup!==undefined&&remoteGroup!=="")return false;
  const rows=await db.execute(sql`SELECT u.state->>'primaryCharacterId' AS primary_id, e.character_id
    FROM echo_universes u JOIN echo_character_engine_overrides e USING(owner_id,universe_id)
    WHERE u.owner_id=${ownerId} AND u.universe_id=${universeId} AND u.archived_at IS NULL AND u.deleted_at IS NULL AND e.engine='kyrune'
      AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'characters') c WHERE c->>'id'=e.character_id AND c->>'archived' IS DISTINCT FROM 'true')
      AND NOT EXISTS(SELECT 1 FROM echo_kindroid_character_links k WHERE k.owner_id=e.owner_id AND k.universe_id=e.universe_id AND k.character_id=e.character_id AND k.enabled=true)`);
  const primary=rows.rows[0]?.primary_id;
  return typeof primary==="string"&&isLocalKyruneRoster(participantIds,primary,new Set(rows.rows.map(r=>String(r.character_id))),remoteGroup);
}
