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
