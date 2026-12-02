import { and, eq, sql } from "drizzle-orm";
import { db, echoUniversesTable } from "@workspace/db";
import { readOwnerControls } from "./repository";
import { chooseGroupSpeaker } from "./group-policy";
import { isApartment4BKyruneUniverse } from "../ai-engine/kyrune";
import { groupImageAttachments } from "./group-context";

/** Read-only evaluation. It cannot generate text or mutate a group. */
export async function evaluateGroupAutonomy(ownerId: string, universeId: string, groupId: string, now = new Date(), sceneMode = false, preferredSpeakerId?: string, replyToMessageId?: string, previousReply?: { id: string; speakerId: string }) {
  const useKyrune = isApartment4BKyruneUniverse(ownerId, universeId);
  const controls = await readOwnerControls(ownerId, universeId);
  if (controls.globalKillSwitchEngaged || !controls.liveExecutionEnabled) return { speakerId: null, reason: "OWNER_DISABLED" };
  const [universe] = await db.select({ state: echoUniversesTable.state, archivedAt: echoUniversesTable.archivedAt, deletedAt: echoUniversesTable.deletedAt })
    .from(echoUniversesTable)
    .where(and(eq(echoUniversesTable.ownerId, ownerId), eq(echoUniversesTable.universeId, universeId))).limit(1);
  if (!universe || universe.archivedAt || universe.deletedAt) return { speakerId: null, reason: "UNIVERSE_UNAVAILABLE" };
  const state = universe.state as { characters?: Array<{ id: string; archived?: boolean; name?: string; configuration?: { routine?: { timezone?: string }; currentState?: { activity?: string } } }> };
  const groups = await db.execute(sql`SELECT participant_ids, autonomy_enabled, autonomy_interval_minutes, last_autonomy_at, scene_turn_mode
    FROM echo_group_conversations WHERE owner_id = ${ownerId} AND universe_id = ${universeId} AND id = ${groupId} LIMIT 1`);
  const group = groups.rows[0];
  if (!group || (!sceneMode && !replyToMessageId && group.autonomy_enabled !== true)) return { speakerId: null, reason: "GROUP_DISABLED" };
  if (useKyrune && replyToMessageId && group.scene_turn_mode === "manual") {
    return { speakerId: null, reason: "MANUAL_GROUP_TURN" };
  }
  const messages = await db.execute(sql`SELECT id, sender_id, body, attachments, created_at FROM echo_group_messages
    WHERE owner_id = ${ownerId} AND universe_id = ${universeId} AND group_id = ${groupId}
    ORDER BY created_at DESC, id DESC LIMIT 2`);
  const last = messages.rows[0];
  const participants = Array.isArray(group.participant_ids) ? group.participant_ids.filter((v): v is string => typeof v === "string") : [];
  const primaryId = (state as { primaryCharacterId?: string }).primaryCharacterId;
  const ownerTurn = !sceneMode && !!primaryId && last?.sender_id === primaryId;
  const ownerMessage = previousReply ? messages.rows[1] : last;
  if (replyToMessageId && (ownerMessage?.sender_id !== primaryId || ownerMessage?.id !== replyToMessageId ||
    (previousReply && (last?.id !== previousReply.id || last.sender_id !== previousReply.speakerId)))) {
    return { speakerId: null, reason: "GROUP_MESSAGE_SUPERSEDED" };
  }
  const linkedSpeakers = replyToMessageId && !useKyrune ? await db.execute(sql`SELECT character_id FROM echo_kindroid_character_links
    WHERE owner_id = ${ownerId} AND universe_id = ${universeId} AND enabled = true`) : null;
  const linkedIds = linkedSpeakers && new Set(linkedSpeakers.rows.map(row => row.character_id));
  const candidates = (state.characters ?? []).filter(c =>
    participants.includes(c.id) && c.id !== primaryId && c.id !== previousReply?.speakerId && (!linkedIds || linkedIds.has(c.id))).map(c => {
    const control = controls.characters.get(c.id);
    return {
      id: c.id, archived: c.archived, // An explicitly started spectator scene opts the GROUP into conversation.
      // It must not depend on unrelated spontaneous feed/DM opt-ins.
      // Preserve explicit character-level autonomy disablement (e.g. the owner's avatar).
      enabled: sceneMode || replyToMessageId ? control?.enabled !== false : control?.enabled === true,
      // An explicit group turn is governed by scene and character participation.
      dmEnabled: sceneMode || Boolean(replyToMessageId) || (ownerTurn ? control?.enabled === true : control?.dmEnabled === true),
      sleeping: !replyToMessageId && /\b(sleep|sleeping|dormir|durmiendo|descansando)\b/i.test(c.configuration?.currentState?.activity ?? ""),
    };
  });
  const selected = sceneMode && preferredSpeakerId ? candidates.find(c => c.id === preferredSpeakerId && c.enabled && c.dmEnabled && !c.archived && !c.sleeping) : undefined;
  // A manual avatar tap must never silently substitute another character.
  if (sceneMode && preferredSpeakerId && !selected) return { speakerId: null, reason: "SELECTED_SPEAKER_UNAVAILABLE" };
  const speakerId = selected?.id ?? chooseGroupSpeaker({
    enabled: true, globalKillSwitchEngaged: controls.globalKillSwitchEngaged,
    liveExecutionEnabled: controls.liveExecutionEnabled,
    intervalMinutes: sceneMode || replyToMessageId ? 0 : Number(group.autonomy_interval_minutes), sceneMode: sceneMode || Boolean(replyToMessageId), turnMode: String(group.scene_turn_mode ?? 'automatic') as 'automatic' | 'round_robin' | 'manual',
    lastGroupActionAt: group.last_autonomy_at as Date | null,
    participantIds: participants, candidates, now,
    lastSenderId: last?.sender_id as string | undefined,
    lastMessageAt: last?.created_at as Date | undefined,
    lastMessageText: (last?.body as string | undefined)?.trim() || (useKyrune && groupImageAttachments(last?.attachments).length ? "[Photo attached]" : undefined),
  });
  return { speakerId, reason: speakerId ? "ELIGIBLE" : "NO_ELIGIBLE_SPEAKER" };
}
