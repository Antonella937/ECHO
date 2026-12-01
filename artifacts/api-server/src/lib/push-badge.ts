import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
/** Count actual unread human messages, not duplicate social notification records.
 * All non-archived universes, including groups the primary human participates in.
 * Creator Hub has its own notification counter. */
export async function ownerMessageBadge(ownerId:string){
  const r=await db.execute(sql`WITH universes AS (
    SELECT universe_id,state,COALESCE(NULLIF(state->>'primaryCharacterId',''),'nela') AS human
    FROM echo_universes WHERE owner_id=${ownerId} AND archived_at IS NULL AND deleted_at IS NULL
  ), direct AS (
    SELECT count(*) AS n FROM universes u CROSS JOIN LATERAL jsonb_array_elements(COALESCE(u.state->'messages','[]'::jsonb)) m
    WHERE m->>'recipientId'=u.human AND m->>'senderId'<>u.human AND NOT(COALESCE(m->'readBy','[]'::jsonb) ? u.human)
      AND NOT(COALESCE(m->'hiddenForIds','[]'::jsonb) ? u.human)
  ), groups AS (
    SELECT count(*) AS n FROM universes u JOIN echo_group_conversations g ON g.owner_id=${ownerId} AND g.universe_id=u.universe_id AND g.participant_ids ? u.human
    JOIN echo_group_messages m ON m.owner_id=g.owner_id AND m.universe_id=g.universe_id AND m.group_id=g.id
    LEFT JOIN echo_group_member_preferences p ON p.owner_id=g.owner_id AND p.universe_id=g.universe_id AND p.group_id=g.id AND p.actor_id=u.human
    WHERE m.sender_id<>u.human AND NOT(COALESCE(m.read_by,'[]'::jsonb) ? u.human) AND NOT COALESCE(p.archived,false)
  ) SELECT (direct.n+groups.n)::integer AS count FROM direct,groups`);
  return {count:Math.max(0,Number(r.rows[0]?.count??0)),asOf:Date.now()};
}
