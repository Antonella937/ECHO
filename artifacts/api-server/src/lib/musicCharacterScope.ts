import {db,echoUniversesTable} from '@workspace/db';
import {and,eq,isNull,sql} from 'drizzle-orm';
// Legacy audio and character-save rows predate universe IDs. Do not guess
// which world owns a duplicated character ID. Keep originals untouched.
export async function unambiguousMusicCharacter(ownerId:string,universeId:string,characterId:string){
 const rows=await db.select({universeId:echoUniversesTable.universeId}).from(echoUniversesTable).where(and(
 eq(echoUniversesTable.ownerId,ownerId),isNull(echoUniversesTable.archivedAt),isNull(echoUniversesTable.deletedAt),
 sql`EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${echoUniversesTable.state}->'characters')='array' THEN ${echoUniversesTable.state}->'characters' ELSE '[]'::jsonb END) AS c WHERE c->>'id'=${characterId} AND COALESCE(c->>'archived','false')<>'true')`
 )).limit(2);
 return rows.length===1&&rows[0].universeId===universeId;
}
