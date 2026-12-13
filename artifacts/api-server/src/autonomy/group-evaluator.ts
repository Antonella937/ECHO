import { sharedMediaAttachments } from "../ai-engine/hybrid-media";
import { isLocalSecondaryKyruneChannel } from "../ai-engine/character-engine";
import { sharedChannel, hasSharedChannelBinding } from "../ai-engine/hybrid-shared-channel";
import { and, eq, sql } from "drizzle-orm";
import { db, echoUniversesTable } from "@workspace/db";
import { readOwnerControls } from "./repository";
import { resolveSocialPermissions } from "./policy";
import { chooseGroupSpeaker, eligibleGroupSpeakers, namedGroupParticipants, chooseOwnerTurnSpeaker } from "./group-policy";
import { isApartment4BKyruneUniverse } from "../ai-engine/kyrune";
import { groupImageAttachments } from "./group-context";

/** Read-only evaluation. It cannot generate text or mutate a group. */
export async function evaluateGroupAutonomy(ownerId: string, universeId: string, groupId: string, now = new Date(), sceneMode = false, preferredSpeakerId?: string, replyToMessageId?: string, previousReply?: { id: string; speakerId: string }) {
  let useKyrune = isApartment4BKyruneUniverse(ownerId, universeId);
  const controls = await readOwnerControls(ownerId, universeId);
  if (controls.globalKillSwitchEngaged || !controls.liveExecutionEnabled) return { speakerId: null, reason: "OWNER_DISABLED" };
  const [universe] = await db.select({ state: echoUniversesTable.state, archivedAt: echoUniversesTable.archivedAt, deletedAt: echoUniversesTable.deletedAt })
    .from(echoUniversesTable)
    .where(and(eq(echoUniversesTable.ownerId, ownerId), eq(echoUniversesTable.universeId, universeId))).limit(1);
  if (!universe || universe.archivedAt || universe.deletedAt) return { speakerId: null, reason: "UNIVERSE_UNAVAILABLE" };
  const state = universe.state as { characters?: Array<{ id: string; archived?: boolean; name?: string; configuration?: { routine?: { timezone?: string }; currentState?: { activity?: string } } }> };
  const groups = await db.execute(sql`SELECT participant_ids, autonomy_enabled, autonomy_interval_minutes, last_autonomy_at, scene_turn_mode, kindroid_group_id
    FROM echo_group_conversations WHERE owner_id = ${ownerId} AND universe_id = ${universeId} AND id = ${groupId} LIMIT 1`);
  const group = groups.rows[0];
  if (!group || (!sceneMode && !replyToMessageId && group.autonomy_enabled !== true)) return { speakerId: null, reason: "GROUP_DISABLED" };
  const localKyrune=await isLocalSecondaryKyruneChannel(ownerId,universeId,group.participant_ids,group.kindroid_group_id);
  const sharedScope={ownerId,universeId,kind:"group" as const,channelId:groupId};
  const mixed=await sharedChannel(sharedScope,group.participant_ids,group.kindroid_group_id);
  if(!mixed&&await hasSharedChannelBinding(sharedScope))return {speakerId:null,reason:"HYBRID_SHARED_ROSTER_CHANGED"};
  useKyrune=useKyrune||localKyrune;
  if ((useKyrune||mixed) && replyToMessageId && group.scene_turn_mode === "manual") {
    return { speakerId: null, reason: "MANUAL_GROUP_TURN" };
  }
  const messages = await db.execute(sql`SELECT id, sender_id, body, attachments, created_at FROM echo_group_messages
    WHERE owner_id = ${ownerId} AND universe_id = ${universeId} AND group_id = ${groupId}
    ORDER BY created_at DESC, id DESC LIMIT 20`);
  const last = messages.rows[0];
  const participants = Array.isArray(group.participant_ids) ? group.participant_ids.filter((v): v is string => typeof v === "string") : [];
  const primaryId = (state as { primaryCharacterId?: string }).primaryCharacterId;
  const ownerTurn = !sceneMode && !!primaryId && last?.sender_id === primaryId;
  const ownerIndex = replyToMessageId ? messages.rows.findIndex(row=>row.id===replyToMessageId) : -1;
  const ownerMessage = ownerIndex>=0 ? messages.rows[ownerIndex] : undefined;
  const replies = ownerIndex>=0 ? messages.rows.slice(0,ownerIndex) : [];
  if (replyToMessageId && (ownerMessage?.sender_id !== primaryId || ownerMessage?.id !== replyToMessageId ||
    (previousReply ? (last?.id !== previousReply.id || last.sender_id !== previousReply.speakerId || replies.some(row=>row.sender_id===primaryId)) : ownerIndex!==0))) {
    return { speakerId: null, reason: "GROUP_MESSAGE_SUPERSEDED" };
  }
  // Explicit avatar taps in an observer-enabled, manually controlled native group
  // can use the direct-reply opt-in without enabling background autonomy.
  const manualNativeAvatar = sceneMode && !!preferredSpeakerId && group.scene_turn_mode === "manual" &&
    typeof group.kindroid_group_id === "string" && !useKyrune && !mixed;
  const linkedSpeakers = (replyToMessageId || manualNativeAvatar) && !useKyrune && !mixed ? await db.execute(sql`SELECT character_id FROM echo_kindroid_character_links
    WHERE owner_id = ${ownerId} AND universe_id = ${universeId} AND enabled = true`) : null;
  const linkedIds = linkedSpeakers && new Set(linkedSpeakers.rows.map(row => row.character_id));
  const candidates = (state.characters ?? []).filter(c =>
    participants.includes(c.id) && c.id !== primaryId && !replies.some(row=>row.sender_id===c.id) && (!linkedIds || linkedIds.has(c.id)) && (!mixed || mixed.roster.some(m=>m.id===c.id&&m.engine!=="human"))).map(c => {
    const control = controls.characters.get(c.id);
    return {
      id: c.id, archived: c.archived, // An explicitly started spectator scene opts the GROUP into conversation.
      // It must not depend on unrelated spontaneous feed/DM opt-ins.
      // Preserve explicit character-level autonomy disablement (e.g. the owner's avatar).
      enabled: manualNativeAvatar ? (control?.enabled !== false || control?.directReplyEnabled === true) : sceneMode || replyToMessageId ? control?.enabled !== false : control?.enabled === true && resolveSocialPermissions(control.socialPermissions).secondaryActions,
      // An explicit group turn is governed by scene and character participation.
      dmEnabled: sceneMode || Boolean(replyToMessageId) || (ownerTurn ? control?.enabled === true : control?.dmEnabled === true),
      sleeping: !replyToMessageId && /\b(sleep|sleeping|dormir|durmiendo|descansando)\b/i.test(c.configuration?.currentState?.activity ?? ""),
    };
  });
  const selected = sceneMode && preferredSpeakerId ? candidates.find(c => c.id === preferredSpeakerId && c.enabled && c.dmEnabled && !c.archived && !c.sleeping) : undefined;
  // A manual avatar tap must never silently substitute another character.
  if (sceneMode && preferredSpeakerId && !selected) return { speakerId: null, reason: "SELECTED_SPEAKER_UNAVAILABLE" };
  const policyInput = {
    enabled: true, globalKillSwitchEngaged: controls.globalKillSwitchEngaged,
    liveExecutionEnabled: controls.liveExecutionEnabled,
    intervalMinutes: sceneMode || replyToMessageId ? 0 : Number(group.autonomy_interval_minutes), sceneMode: sceneMode || Boolean(replyToMessageId), turnMode: String(group.scene_turn_mode ?? 'automatic') as 'automatic' | 'round_robin' | 'manual',
    lastGroupActionAt: group.last_autonomy_at as Date | null,
    participantIds: participants, candidates, now,
    lastSenderId: last?.sender_id as string | undefined,
    lastMessageAt: last?.created_at as Date | undefined,
    lastMessageText: (last?.body as string | undefined)?.trim() || ((mixed || localKyrune) && sharedMediaAttachments(last?.attachments).length ? "[Shared media attached]" : useKyrune && groupImageAttachments(last?.attachments).length ? "[Photo attached]" : undefined),
  };
  if (replyToMessageId && !useKyrune) {
    const eligible=eligibleGroupSpeakers(policyInput);
    const mentions=namedGroupParticipants(String(ownerMessage?.body??""),(state.characters??[]).filter(c=>participants.includes(c.id)&&c.id!==primaryId&&!c.archived));
    // Normally two turns; allow a third when the owner explicitly addressed
    // several people. A specific internal recovery target may finish the turn.
    if (!preferredSpeakerId && replies.length >= (mentions.length>=3?3:2)) return {speakerId:null,reason:"OWNER_TURN_REPLY_LIMIT"};
    const speakerId=preferredSpeakerId ? (eligible.includes(preferredSpeakerId)?preferredSpeakerId:null) :
      chooseOwnerTurnSpeaker(eligible,messages.rows.map(row=>String(row.sender_id)),mentions,replies.map(row=>String(row.sender_id)));
    return {speakerId,reason:speakerId?"ELIGIBLE":"NO_ELIGIBLE_SPEAKER"};
  }
  const speakerId = selected?.id ?? chooseGroupSpeaker(policyInput);
  return { speakerId, reason: speakerId ? "ELIGIBLE" : "NO_ELIGIBLE_SPEAKER" };
}
