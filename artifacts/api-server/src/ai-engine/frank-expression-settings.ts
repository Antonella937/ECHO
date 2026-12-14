import { db } from '@workspace/db';
import { sql } from 'drizzle-orm';
import { parseDmConversationPreferences } from './dm-conversation-preferences';
import type { FrankScope, FrankTrialInput } from './frank-trial-context';

type Keys = 'preferences'|'perspective'|'italicActions'|'internalThoughts';
type Settings = { -readonly [K in Keys]: FrankTrialInput[K] };

/** Call only AFTER server authorization of the exact trial actor.
 * This is read-only, and never changes a character's provider or history.
 */
export async function readFrankExpression(scope: FrankScope): Promise<Partial<Settings>> {
  const result=await db.execute(sql`SELECT preferences FROM echo_dm_conversation_preferences
    WHERE owner_id=${scope.ownerId} AND universe_id=${scope.universeId} AND character_id=${scope.characterId} LIMIT 1`);
  const row=result.rows[0]?.preferences;
  if(!row || typeof row!=='object' || Array.isArray(row))return {};
  const raw=row as Record<string,unknown>;
  const settings:Partial<Settings>={};
  try { settings.preferences=parseDmConversationPreferences(raw); } catch { /* preserve caller defaults for old rows */ }
  const expression=raw.frankExpression;
  if(expression && typeof expression==='object' && !Array.isArray(expression)){
    const v=expression as Record<string,unknown>;
    if(v.perspective==='first'||v.perspective==='third')settings.perspective=v.perspective;
    if(typeof v.italicActions==='boolean')settings.italicActions=v.italicActions;
    if(typeof v.internalThoughts==='boolean')settings.internalThoughts=v.internalThoughts;
  }
  return settings;
}
