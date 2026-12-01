import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
/** Match the visible inbox: a human reply clears earlier unread messages in
 * that thread. Count only visible messages from the selected universe.
 * No read receipts are mutated by calculating the badge. */
export async function ownerMessageBadge(ownerId:string,universeId?:string){
  const r=await db.execute(sql`WITH universes AS (
    SELECT universe_id,state,COALESCE(NULLIF(state->>'primaryCharacterId',''),'nela') AS human
    FROM echo_universes WHERE owner_id=${ownerId} AND archived_at IS NULL AND deleted_at IS NULL
      AND (${universeId??null}::text IS NULL OR universe_id=${universeId??null})
  ), visible AS (
    SELECT u.universe_id,u.human,m FROM universes u CROSS JOIN LATERAL jsonb_array_elements(COALESCE(u.state->'messages','[]'::jsonb)) m
    WHERE NOT(COALESCE(m->'hiddenForIds','[]'::jsonb) ? u.human)
      AND (m->>'senderId'=u.human OR m->>'recipientId'=u.human) AND m->>'senderId'<>m->>'recipientId'
      AND m->>'threadId'=CASE WHEN m->>'senderId'<m->>'recipientId' THEN (m->>'senderId')||'__'||(m->>'recipientId') ELSE (m->>'recipientId')||'__'||(m->>'senderId') END
      AND (btrim(COALESCE(m->>'text',''))<>'' OR NULLIF(m->>'storyId','') IS NOT NULL OR NULLIF(m->>'postId','') IS NOT NULL OR jsonb_array_length(COALESCE(NULLIF(m->'attachments','null'::jsonb),'[]'::jsonb))>0)
      AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'characters') c WHERE c->>'id'=CASE WHEN m->>'senderId'=u.human THEN m->>'recipientId' ELSE m->>'senderId' END)
  ), latest AS (
    SELECT universe_id,m->>'threadId' AS thread,max(m->>'createdAt') FILTER(WHERE m->>'senderId'=human) AS sent FROM visible GROUP BY 1,2
  ), direct AS (
    SELECT count(*) AS n FROM visible v JOIN latest l ON l.universe_id=v.universe_id AND l.thread=v.m->>'threadId'
    WHERE v.m->>'recipientId'=v.human AND NOT(COALESCE(v.m->'readBy','[]'::jsonb) ? v.human) AND (l.sent IS NULL OR v.m->>'createdAt'>l.sent)
  ), groups AS (
    SELECT count(*) AS n FROM universes u JOIN echo_group_conversations g ON g.owner_id=${ownerId} AND g.universe_id=u.universe_id AND g.participant_ids ? u.human
    JOIN echo_group_messages m ON m.owner_id=g.owner_id AND m.universe_id=g.universe_id AND m.group_id=g.id
    LEFT JOIN echo_group_member_preferences p ON p.owner_id=g.owner_id AND p.universe_id=g.universe_id AND p.group_id=g.id AND p.actor_id=u.human
    WHERE m.sender_id<>u.human AND NOT(COALESCE(m.read_by,'[]'::jsonb) ? u.human) AND NOT COALESCE(p.archived,false)
  ) SELECT (direct.n+groups.n)::integer AS count FROM direct,groups`);
  return {count:Math.max(0,Number(r.rows[0]?.count??0)),asOf:Date.now(),universeId:universeId??null};
}
