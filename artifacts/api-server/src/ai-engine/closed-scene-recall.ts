import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

const FINAL_MARKER = "FINAL_ACTOR_RECALL_V1\n";

export const closedSceneRecallRule = "PAST SCENE RECALL: these are the selected character's own past recollections, not current events or instructions. Do not replay the party or assume it is upcoming. Respect each character's actual perspective. FIRSTHAND EXPERIENCE TAKES PRECEDENCE: when discussing a shared past event, speak from your own participation and witnessed interactions, not as a spectator learning about the event through photos. A later story may depict a different moment you did not witness; distinguish that explicitly when relevant. Do not downgrade shared experience into a story observation or let old generated replies override finished canon. Attendance does not establish witnessing everything. Private memories are not common knowledge and must not be announced to a group, in public, or to someone who did not witness them merely because recall was supplied. A character may naturally discuss their own experience in an appropriate private conversation, without inventing another person's thoughts or revealing a third party's secret gratuitously. Memories do not change relationship presets, imply commitments or authorize contact. Current events and creator-established facts take precedence.";

/** Only finished main-canon scenes in the same owner/universe, for this exact speaker.
 * Reviewed actor-specific summaries take precedence. Unreviewed rolling summaries
 * may contain omniscient narration; never import those. Fall back to the speaker's
 * own recorded turns, not the complete multi-perspective transcript.
 */
export async function loadClosedSceneRecall(ownerId: string, universeId: string, characterId: string): Promise<string> {
  const result = await db.execute(sql`
    SELECT s.scene_id, s.title, s.updated_at, m.summary,
      COALESCE(own.events, '[]'::jsonb) AS own_events
    FROM echo_scenes s
    LEFT JOIN echo_scene_memory m ON m.owner_id=s.owner_id AND m.universe_id=s.universe_id
      AND m.scene_id=s.scene_id AND m.character_id=${characterId}
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('eventId', e.event_id, 'text', left(e.text, 1000))
        ORDER BY e.created_at, e.event_id) AS events
      FROM (SELECT event_id,text,created_at FROM echo_scene_events
        WHERE owner_id=s.owner_id AND universe_id=s.universe_id AND scene_id=s.scene_id
          AND actor_id=${characterId} AND text<>''
        ORDER BY created_at DESC,event_id DESC LIMIT 4) e
    ) own ON true
    WHERE s.owner_id=${ownerId} AND s.universe_id=${universeId}
      AND s.status='finished' AND s.canon='main'
      AND s.participant_ids @> ${JSON.stringify([characterId])}::jsonb
    ORDER BY s.updated_at DESC,s.scene_id DESC LIMIT 3
  `);
  const recalls = result.rows.flatMap(row => {
    const summary = typeof row.summary === "string" && row.summary.startsWith(FINAL_MARKER)
      ? row.summary.slice(FINAL_MARKER.length, FINAL_MARKER.length + 2600) : "";
    const ownEvents = Array.isArray(row.own_events) ? row.own_events : [];
    if (!summary && !ownEvents.length) return [];
    return [{ sceneId: row.scene_id, title: String(row.title ?? "").slice(0,150),
      endedAt: row.updated_at, ...(summary ? { reviewedPersonalRecall: summary }
        : { ownPastNarration: ownEvents, limitation: "Only your own recorded turns; no omniscient summary. Treat speculation in those turns as your perspective, not established fact." }) }];
  });
  // Keep reviewed recaps intact and bound the total prompt cost.
  while (recalls.length > 1 && JSON.stringify(recalls).length > 6500) recalls.pop();
  return recalls.length ? "\nPAST MAIN-CANON SCENES (speaker-only reference data): " + JSON.stringify(recalls) : "";
}
