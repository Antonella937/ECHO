import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

// Initial rollout is restricted to the owner's Pretty Violence universe.
// A live Kindroid connection always takes precedence over an override.
export function supportsCharacterRouting(ownerId:string,universeId:string){
  return ownerId==="user_3LeoBfUicTthDVixNbkPlqXFkdZ" && universeId==="primary";
}
export async function isCharacterKyrune(ownerId:string,universeId:string,characterId:string):Promise<boolean>{
  if(!supportsCharacterRouting(ownerId,universeId))return false;
  const rows=await db.execute(sql`SELECT 1 FROM echo_character_engine_assignments a
    WHERE a.owner_id=${ownerId} AND a.universe_id=${universeId} AND a.character_id=${characterId} AND a.engine='kyrune'
    AND NOT EXISTS(SELECT 1 FROM echo_kindroid_character_links k WHERE k.owner_id=a.owner_id
      AND k.universe_id=a.universe_id AND k.character_id=a.character_id AND k.enabled=true)`);
  return rows.rows.length>0;
}
