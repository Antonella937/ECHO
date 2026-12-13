import {scanNarratedNativeDmPhotos} from "./dm-camera-delivery";
import {scanNativePeerPilot} from "./native-peer-pilot";
import {scanNativePhotoOutreach} from "./native-photo-outreach";
import {scanAutonomousAffection} from "./phone-affection-runtime";
import {scanAutonomousPublicCanon} from "./public-canon-runtime";
import {scanAutonomousWorld} from "./world-runtime";
import {scanAutonomousTexts,recoverSavedNativeTexts} from "./phone-text-autonomy";
import {scanAutonomousInboxNote} from "./inbox-note-autonomy";
import { nextBridgeTarget } from "../ai-engine/bridge-order";
import { scanBridgeReceipts,recoverBridgeDm,cancelObsoleteBridgeReceipt } from "./echo-bridge-recovery";
import {recoverSavedNativeSceneReplies,recoverUnconfirmedNativeSceneTurn} from "./native-scene-checkpoints";
import { hasBridgeDmReceipt } from "./kindroid-dm-recovery";
import { orderedBridgeScopeMatches,orderedBridgeTurnMatches,orderedBridgeCutover,orderedBridgeCharacterIds,orderedBridgeKinId } from "../ai-engine/echo-bridge-dm";
import { characterEngine, hasSecondaryKyruneParticipant } from '../ai-engine/character-engine';
import { deliverLongKindroidGroupMessage } from "./kindroid-group-delivery";
import { atelierLink, atelierSocialEnabled, isAtelierUniverse } from "../ai-engine/atelier-bridge";
import { createHash } from "node:crypto";
import { isApartment4BKyruneEnabled, isApartment4BKyruneUniverse } from "../ai-engine/kyrune";
import { GeminiDmProvider } from "../ai-engine/gemini";
import { MeteredTextProvider } from "../lib/metered-ai";
import { executeAutonomyDecision } from "./executor";
import { AUTONOMY_LIVE_EXECUTION_ENABLED } from "./constants";
import {
  claimAutonomyWorkerLease,
  claimAutonomySecondarySlot,
  completeDryRun,
  getExecutedActionHistory,
  listLiveOptInTargets,
  readOwnerControls,
  releaseAutonomyWorkerLease,
  reserveDryRun,
} from "./repository";
import { runAutonomyLiveCycle, type LiveAutonomyRepository } from "./service";
import { logger } from "../lib/logger";
import { runAutonomyWorkerTick, startAutonomyWorker } from "./worker";
import { readUniverse, writeUniverse } from "../lib/universeRepository";
import { SaveUniverseBody } from "@workspace/api-zod";
import { canCharacterViewCloseFriendsStory } from "../lib/storySharePolicy";
import { runGroupAutonomyOnce } from "./group-executor";
import { runCollaborationAutonomyOnce } from "./collaboration-executor";
import { resolveSocialPermissions } from "./policy";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { dispatchAutonomousVoice, getVoiceOwnerControls, resolveAutonomousVoiceId } from "./voice-adapter";
import { dispatchHyunPrivateSketch } from "./hyun-private-sketch-delivery";
import { visionService } from "../vision/service";
import { recoverKindroidDmFromHistory } from "./kindroid-dm-recovery";


const repository: LiveAutonomyRepository = {
  read: readUniverse,
  readControls: readOwnerControls,
  getExecutedHistory: getExecutedActionHistory,
  reserve: reserveDryRun,
  complete: completeDryRun,
  executeDecision: executeAutonomyDecision,
};

/**
 * Passive story views are separate from AI-generated social actions.
 * A character can see a followed account's story without liking or replying.
 * No model call, notification or social-action quota is consumed.
 */
function atelierAllowsSocial(target: {ownerId: string; universeId: string; characterId: string; storyEnabled?: boolean}, forStory = false) {
  const bridge = atelierLink();
  return !bridge || !isAtelierUniverse(target.ownerId, target.universeId, bridge) ||
    target.characterId !== bridge.actorId ||
    (atelierSocialEnabled() && (!forStory || target.storyEnabled !== false));
}

async function runPassiveStoryViews() {
  const targets = await listLiveOptInTargets();
  const now = Date.now();
  for (const target of targets) {
    if (!target.socialEnabled || !resolveSocialPermissions(target.socialPermissions).storyInteractions || !atelierAllowsSocial(target, true)) continue;
    // Not every character checks stories every half hour.
    if (Math.random() >= 0.38) continue;
    try {
      const snapshot = await readUniverse(target.ownerId, target.universeId);
      if (!snapshot.state) continue;
      const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
      if (!parsed.success) continue;
      const state = parsed.data;
      const character = state.characters.find(c => c.id === target.characterId && !c.archived);
      if (!character) continue;
      const followed = new Set(state.follows[character.id] ?? []);
      const candidates = state.stories.filter(story => {
        const created = new Date(story.createdAt).getTime();
        return created <= now && created > now - 24 * 60 * 60_000 &&
          story.authorId !== character.id && followed.has(story.authorId) &&
          !story.seenBy.includes(character.id) &&
          canCharacterViewCloseFriendsStory(state, story, character.id);
      });
      if (!candidates.length) continue;
      const selected = candidates[Math.floor(Math.random() * candidates.length)];
      const updated = { ...state, stories: state.stories.map(story =>
        story.id === selected.id ? { ...story, seenBy: [...story.seenBy, character.id] } : story,
      ) };
      // CAS: a concurrent user interaction wins rather than being overwritten.
      await writeUniverse(target.ownerId, updated, snapshot.revision, target.universeId);
    } catch (error) {
      logger.warn({ code: error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN" }, "Passive story view skipped");
    }
  }
}

async function prewarmSocialVision() {
  const targets = (await listLiveOptInTargets()).filter(t=>t.socialEnabled && atelierAllowsSocial(t) && (!isApartment4BKyruneUniverse(t.ownerId,t.universeId)||isApartment4BKyruneEnabled()));
  const seen = new Set<string>();
  for(const target of targets) {
    const key=target.ownerId+":"+target.universeId;
    if(seen.has(key)) continue;
    seen.add(key);
    const snapshot=await readUniverse(target.ownerId,target.universeId);
    const parsed=SaveUniverseBody.shape.state.safeParse(snapshot.state);
    if(!parsed.success) continue;
    const state=parsed.data;
    const retryRows=await db.execute(sql`SELECT r.entity_id,r.entity_type,a.status FROM echo_vision_media_refs r JOIN echo_vision_analyses a ON a.owner_id=r.owner_id AND a.universe_id=r.universe_id AND a.content_hash=r.content_hash WHERE r.owner_id=${target.ownerId} AND r.universe_id=${target.universeId} AND r.entity_type IN ('post','story') AND ((a.status='failed' AND a.updated_at<now()-interval '30 minutes') OR (a.status='pending' AND a.updated_at<now()-interval '5 minutes')) ORDER BY a.updated_at ASC LIMIT 30`);
    const retryStories=new Set(retryRows.rows.filter(row=>row.entity_type==='story').map(row=>String(row.entity_id)));
    const candidates=state.stories.filter(st=>st.image?.startsWith("/objects/") && (retryStories.has(st.id)||Date.now()-new Date(st.createdAt).getTime()<24*60*60_000) && new Date(st.createdAt).getTime()<=Date.now())
      .sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
    for(const story of candidates) {
      const viewer=targets.find(t=>resolveSocialPermissions(t.socialPermissions).storyInteractions && t.ownerId===target.ownerId && t.universeId===target.universeId && t.characterId!==story.authorId && (state.follows[t.characterId]??[]).includes(story.authorId) && canCharacterViewCloseFriendsStory(state,story,t.characterId));
      if(!viewer) continue;
      const input={universeId:target.universeId,characterId:viewer.characterId,situation:"dm" as const,storyId:story.id,recipientId:story.authorId};
      const cached=await visionService.loadContext(target.ownerId,state,input,target.universeId);
      if(cached.analyses["story:"+story.id+":story:"+story.id]) continue;
      try{await visionService.analyzeStory(target.ownerId,state,story.id,target.universeId);}catch(error){console.warn('Social vision story recovery failed',{code:error instanceof Error?error.message:'UNKNOWN'});}
      return;
    }
    // Recover one previously failed or missing recent feed photo per social slot.
    // The existing metered provider and cache still enforce the same spending limits.
    const retryIds=new Set(retryRows.rows.filter(row=>row.entity_type==='post').map(row=>String(row.entity_id)));
    const posts=state.posts.filter(p=>p.image?.startsWith("/objects/") || p.media?.some(m=>m.url.startsWith("/objects/")))
      .filter(p=>retryIds.has(p.id)||Date.now()-new Date(p.createdAt).getTime()<24*60*60_000)
      .sort((a,b)=>Number(retryIds.has(b.id))-Number(retryIds.has(a.id))||new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
    for(const post of posts.slice(0,12)){
      const viewer=targets.find(t=>t.ownerId===target.ownerId&&t.universeId===target.universeId&&(t.characterId===post.authorId||(state.follows[t.characterId]??[]).includes(post.authorId)));
      if(!viewer)continue;
      const items=post.media?.length?post.media:[{id:post.id+":legacy",url:post.image}];
      const cached=await visionService.loadContext(target.ownerId,state,{universeId:target.universeId,characterId:viewer.characterId,situation:"comment",postId:post.id},target.universeId);
      if(items.filter(item=>item.url.startsWith("/objects/")).every(item=>cached.analyses["post:"+post.id+":"+item.id]))continue;
      await visionService.analyzePost(target.ownerId,state,post.id,target.universeId);
      return;
    }
  }
}
function incomingDmKey(ownerId:string, universeId:string, characterId:string, messageId:string, recovery:boolean) {
  // Kyrune is stateless; a single message reservation survives restarts and retries.
  const suffix = isApartment4BKyruneUniverse(ownerId,universeId) ? "" : recovery ? ":recovery-v1" : "";
  const hash=createHash("sha256").update(`incoming-dm:${ownerId}:${universeId}:${characterId}:${messageId}${suffix}`).digest("hex");
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
}
async function oldestBridgeTarget(ownerId:string,universeId:string,characterId:string,state:NonNullable<ReturnType<typeof SaveUniverseBody.shape.state.parse>>){
 if(!orderedBridgeScopeMatches({ownerId,universeId,characterId})||!state.primaryCharacterId)return undefined;
 const terminal=await db.execute(sql`SELECT target_id,status FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND status IN ('bridge_payload','bridge_delivered','bridge_cancelled') AND target_id IS NOT NULL`);
 const next=nextBridgeTarget(state.messages,state.primaryCharacterId,characterId,orderedBridgeCutover({ownerId,universeId,characterId}),new Set(terminal.rows.filter(r=>r.status!=='bridge_payload').map(r=>String(r.target_id))));
 const pending=terminal.rows.find(r=>r.status==='bridge_payload');
 if(pending&&pending.target_id!==next?.id){
   // Confirm against the latest persisted state before releasing the queue.
   if(await cancelObsoleteBridgeReceipt(ownerId,universeId,characterId,String(pending.target_id)))return next;
   return undefined;
 }
 return next;
}
let bridgeScanCursor=0;
async function scanOrderedBridgeDm(){
 const ownerId=process.env.ECHO_BRIDGE_DM_OWNER_ID,universeId="primary",ids=orderedBridgeCharacterIds();
 if(!ownerId||!ids.length)return;
 const snapshot=await readUniverse(ownerId,universeId);
 const parsed=SaveUniverseBody.shape.state.safeParse(snapshot.state);
 if(!parsed.success)return;
 // Only process one eligible character per worker pass, rotating fairly.
 for(let i=0;i<ids.length;i++){
   const characterId=ids[(bridgeScanCursor+i)%ids.length]!;
   const kinId=orderedBridgeKinId({ownerId,universeId,characterId});
   if(!kinId)continue;
   const link=await db.execute(sql`SELECT 1 FROM echo_kindroid_character_links k JOIN echo_ai_autonomy_characters c ON c.owner_id=k.owner_id AND c.universe_id=k.universe_id AND c.character_id=k.character_id WHERE k.owner_id=${ownerId} AND k.universe_id=${universeId} AND k.character_id=${characterId} AND k.kin_id=${kinId} AND k.enabled=true AND c.direct_reply_enabled=true LIMIT 1`);
   if(!link.rows.length)continue;
   const target=await oldestBridgeTarget(ownerId,universeId,characterId,parsed.data);
   if(!target)continue;
   bridgeScanCursor=(bridgeScanCursor+i+1)%ids.length;
   await triggerImmediateDmReply(ownerId,universeId,characterId,target.id,false,characterId===process.env.ECHO_BRIDGE_DM_CHARACTER_ID);
   return;
 }
}
/** Event-driven fast path for an incoming DM. Never scans unrelated characters. */
export async function triggerImmediateDmReply(ownerId: string, universeId: string, characterId: string, messageId: string, recovery = false, bypassTiming = false): Promise<void> {
  if (!AUTONOMY_LIVE_EXECUTION_ENABLED) return;
  const preference = await db.execute(sql`SELECT preferences FROM echo_dm_conversation_preferences
    WHERE owner_id = ${ownerId} AND universe_id = ${universeId} AND character_id = ${characterId} LIMIT 1`);
  const linked = await db.execute(sql`SELECT 1 FROM echo_kindroid_character_links
    WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId}
    AND enabled=true LIMIT 1`);
  const kindroidLinked = linked.rows.length > 0 &&
    !isApartment4BKyruneUniverse(ownerId, universeId) && !isAtelierUniverse(ownerId, universeId, atelierLink());
  const characterKyrune = !kindroidLinked && await characterEngine(ownerId,universeId,characterId)==="kyrune";
  const timing = (preference.rows[0]?.preferences as { responseTiming?: string } | undefined)?.responseTiming ??
    ((kindroidLinked && universeId === "primary") || characterKyrune ? "instant" : "realistic");
  if (!recovery && !bypassTiming && timing !== "instant") return;
  // Coalesce rapid consecutive saves before contacting the AI provider.
  // Only the latest incoming DM in the same thread is allowed to trigger.
  // This is a best-effort debounce, not a durable delivery queue.
  if(!orderedBridgeScopeMatches({ownerId,universeId,characterId}))await new Promise<void>(resolve => setTimeout(resolve, 1800));
  const snapshot = await readUniverse(ownerId, universeId);
  const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
  if (!parsed.success) return;
  let incoming = parsed.data.messages.find(message => message.id === messageId);
  if (!incoming || incoming.historyOnly || incoming.recipientId !== characterId) return;
  const ordered=kindroidLinked&&incoming.senderId===parsed.data.primaryCharacterId&&incoming.origin==="user"&&!incoming.storyId&&orderedBridgeTurnMatches({ownerId,universeId,characterId},incoming.createdAt);
  if(ordered){const next=await oldestBridgeTarget(ownerId,universeId,characterId,parsed.data);if(!next)return;incoming=next;messageId=next.id;}
  const targetIncoming=incoming;
  if(await hasBridgeDmReceipt(ownerId,universeId,characterId,messageId)){await recoverBridgeDm(ownerId,universeId,characterId,messageId);return;}
  const latestInThread = parsed.data.messages
    .filter(message => message.threadId === targetIncoming.threadId &&
      message.senderId === targetIncoming.senderId && message.recipientId === characterId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  if (!ordered&&latestInThread?.id !== messageId) return;
  // A prior trigger may have completed while this one was waiting.
  // Do not send another reply if the character already answered this DM.
  const incomingAt = new Date(incoming.createdAt).getTime();
  if (!ordered&&parsed.data.messages.some(message =>
    message.threadId === targetIncoming.threadId &&
    message.senderId === characterId &&
    message.recipientId === targetIncoming.senderId &&
    !message.storyId &&
    new Date(message.createdAt).getTime() > incomingAt
  )) return;
  // Direct and retry paths share the same reservation for linked Kindroids.
  // Keep recognizing older recovery keys so a previously sent turn is never
  // replayed after deploying this change.
  if (kindroidLinked || characterKyrune) {
    const legacyKey = incomingDmKey(ownerId,universeId,characterId,messageId,true);
    const legacy = await db.execute(sql`SELECT 1 FROM echo_ai_autonomy_runs WHERE
      owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${legacyKey} LIMIT 1`);
    if (legacy.rows.length) return;
  }
  const idempotencyKey = incomingDmKey(ownerId,universeId,characterId,messageId,kindroidLinked || characterKyrune ? false : recovery);
  const outcome = await runAutonomyLiveCycle(ownerId, { universeId, characterId, idempotencyKey }, {
    repository, provider: new MeteredTextProvider(ownerId, "autonomy", new GeminiDmProvider(undefined, fetch, ownerId)),
    liveExecutionEnabled: AUTONOMY_LIVE_EXECUTION_ENABLED, lane: "dm",
    targetIncomingMessageId: messageId,
    sketchDelivery: dispatchHyunPrivateSketch,
    voiceDelivery: await getVoiceOwnerControls(ownerId).then(controls => controls ? {
      ...controls, dispatch: dispatchAutonomousVoice, resolveVoiceId: resolveAutonomousVoiceId,
    } : undefined).catch(() => undefined),
  });
  if(ordered&&outcome.status==="executed")void scanOrderedBridgeDm().catch(()=>logger.warn("Next bridge turn unavailable"));
  if (recovery) logger.info({ status: outcome.status, reasonCode: outcome.reasonCode }, "Saved DM retry outcome");
}

/**
 * Re-discover unacknowledged DMs from persisted universe state after a restart.
 * Disabled by default until staging verification; one candidate per worker slot.
 * The existing reservation key makes repeated scans idempotent.
 */
async function recoverPersistedDmOnce(includeLegacy: boolean): Promise<void> {
  // Preserve the explicit legacy allowlist; Kyrune additionally recovers opted-in
  // recent owner messages without requiring a Kindroid link or a per-DM env var.
  const legacy = includeLegacy && process.env.ECHO_DM_RECOVERY_ENABLED === "true" ? (process.env.ECHO_DM_RECOVERY_TARGETS ?? "").split(",").map(x=>x.trim()).filter(Boolean) : [];
  const apartment = isApartment4BKyruneEnabled() ? (await listLiveOptInTargets()).filter(t=>t.directReplyEnabled&&isApartment4BKyruneUniverse(t.ownerId,t.universeId)).map(t=>t.ownerId+":"+t.universeId+":"+t.characterId) : [];
  const allowlist=[...new Set([...apartment,...legacy])];
  if(!allowlist.length)return;
  const cutoff = Date.now() - 48 * 60 * 60_000;
  for (const key of allowlist) {
    const [ownerId, universeId, characterId] = key.split(":");
    if (!ownerId || !universeId || !characterId) continue;
    const target = { ownerId, universeId, characterId };
    if (!isApartment4BKyruneUniverse(ownerId, universeId)) {
      const link = await db.execute(sql`SELECT 1 FROM echo_kindroid_character_links
        WHERE owner_id = ${ownerId} AND universe_id = ${universeId}
          AND character_id = ${characterId} AND enabled = true LIMIT 1`);
      if (!link.rows.length) continue;
    }
    const snapshot = await readUniverse(target.ownerId, target.universeId);
    const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
    if (!parsed.success) continue;
    const messages = parsed.data.messages;
    const candidates = messages.filter(message =>
      !message.historyOnly && message.recipientId === target.characterId &&
      message.senderId !== target.characterId &&
      (!isApartment4BKyruneUniverse(ownerId,universeId) || (message.senderId===parsed.data.primaryCharacterId && message.origin==="user" && new Date(message.createdAt).getTime()>=Date.now()-2*60*60_000)) &&
      !message.hiddenForIds?.includes(target.characterId) &&
      (message.text.trim().length > 0 || (message.attachments?.length ?? 0) > 0 || Boolean(message.musicTrackId)) &&
      new Date(message.createdAt).getTime() >= cutoff)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    for (const message of candidates) {
      const sentAt = new Date(message.createdAt).getTime();
      const newerIncoming = messages.some(other => other.threadId === message.threadId &&
        other.senderId === message.senderId && other.recipientId === target.characterId &&
        new Date(other.createdAt).getTime() > sentAt);
      const answered = messages.some(other => other.threadId === message.threadId &&
        other.senderId === target.characterId && other.recipientId === message.senderId &&
        (!isApartment4BKyruneUniverse(ownerId, universeId) || !other.storyId) &&
        new Date(other.createdAt).getTime() > sentAt);
      if (newerIncoming || answered) continue;
      if(isApartment4BKyruneUniverse(ownerId,universeId)){
        const key=incomingDmKey(ownerId,universeId,characterId,message.id,true);
        const previous=await db.execute(sql`SELECT status,attempt_count,updated_at FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${key} LIMIT 1`);
        const row=previous.rows[0];
        if (row) {
          const status = String(row.status);
          const cooldownMs = status === "running" ? 180_000 : 60_000;
          if (!["provider_failed", "live_failed", "stale_revision", "running"].includes(status) ||
              Number(row.attempt_count) >= 4 ||
              Date.now() - new Date(String(row.updated_at)).getTime() < cooldownMs) continue;
        }
      }
      await triggerImmediateDmReply(target.ownerId, target.universeId, target.characterId, message.id, true);
      return; // Bound provider calls and DB scans to one DM per recovery tick.
    }
  }
}

async function recoverApartmentGroupReply(): Promise<void> {
  const pending = await db.execute(sql`SELECT g.owner_id, g.universe_id, g.id, latest.id AS message_id
    FROM echo_group_conversations g
    JOIN echo_universes u USING (owner_id, universe_id)
    CROSS JOIN LATERAL (
      SELECT m.id, m.sender_id, m.created_at
      FROM echo_group_messages m
      WHERE m.owner_id = g.owner_id AND m.universe_id = g.universe_id AND m.group_id = g.id
      ORDER BY m.created_at DESC, m.id DESC LIMIT 1
    ) latest
    WHERE g.universe_id = '94a3f816-b207-4bb6-9e08-c3db955a82e8'
      AND u.deleted_at IS NULL AND u.archived_at IS NULL
      AND g.scene_turn_mode != 'manual'
      AND (g.autonomy_claim_until IS NULL OR g.autonomy_claim_until < now())
      AND latest.sender_id = u.state->>'primaryCharacterId'
      AND latest.created_at BETWEEN now() - interval '30 minutes' AND now() - interval '2 minutes'
    ORDER BY latest.created_at DESC LIMIT 1`);
  const target = pending.rows[0];
  if (!target) return;
  const { owner_id, universe_id, id, message_id } = target;
  const ownerId = String(owner_id);
  const universeId = String(universe_id);
  if (!isApartment4BKyruneUniverse(ownerId, universeId)) return;
  const result = await runGroupAutonomyOnce(ownerId, universeId, String(id), false, undefined, String(message_id));
  if ("replyId" in result && result.replyId && result.speakerId) {
    await runGroupAutonomyOnce(ownerId, universeId, String(id), false, undefined, String(message_id),
      { id: result.replyId, speakerId: result.speakerId });
  }
}

// The committed owner message itself is the durable queue item. A stable
// incomingDmKey is its delivery reservation; a restart can rediscover any
// unreserved turn. Ambiguous provider results are never blindly replayed.
// Separate from social ticks so a slow character cannot cancel or postpone
// the recovery of another conversation.
const kindroidHistoryChecks = new Map<string, number>();
// A linked group message over the old limit was never sent by the old route.
// Resume only the explicit rollout incident or new messages with durable part receipts.
async function recoverLongKindroidGroupTurn():Promise<void>{

  const pending=await db.execute(sql`SELECT g.owner_id,g.universe_id,g.id AS group_id,g.kindroid_group_id,g.participant_ids,m.id AS message_id,m.sender_id,m.body
    FROM echo_group_conversations g JOIN echo_universes u USING(owner_id,universe_id)
    JOIN echo_ai_autonomy_owners o ON o.owner_id=g.owner_id AND o.kill_switch_engaged=false
    CROSS JOIN LATERAL (SELECT id,sender_id,body,created_at,attachments FROM echo_group_messages
      WHERE owner_id=g.owner_id AND universe_id=g.universe_id AND group_id=g.id
      ORDER BY created_at DESC,id DESC LIMIT 1) m
    WHERE g.kindroid_group_id IS NOT NULL AND g.universe_id='primary'
      AND u.archived_at IS NULL AND u.deleted_at IS NULL
      AND m.sender_id=u.state->>'primaryCharacterId' AND length(m.body)>1500
      AND NOT EXISTS(SELECT 1 FROM echo_ai_autonomy_runs r WHERE r.owner_id=g.owner_id AND r.universe_id=g.universe_id AND r.target_id=m.id AND r.status IN('group_owner_queued','group_owner_sent'))
      AND (g.autonomy_claim_until IS NULL OR g.autonomy_claim_until<now())
      AND m.created_at<now()-interval '2 minutes'
      AND (m.id='d8a6f180-9ff0-412d-a905-80642181cbfa' OR m.created_at>'2026-12-07 17:10:05+00')
      AND NOT EXISTS(SELECT 1 FROM echo_ai_autonomy_runs r WHERE r.owner_id=g.owner_id AND r.universe_id=g.universe_id
        AND r.target_id=m.id AND r.situation='group_dm' AND r.status IN('group_part_ambiguous','group_part_dispatching','group_turn_started'))
    ORDER BY m.created_at LIMIT 1`);
  const r=pending.rows[0];if(!r)return;
  const owner=String(r.owner_id),universe=String(r.universe_id),group=String(r.group_id),message=String(r.message_id),actor=String(r.sender_id);
  if(await hasSecondaryKyruneParticipant(owner,universe,r.participant_ids))return;
  if(!await deliverLongKindroidGroupMessage(owner,universe,group,message,String(r.kindroid_group_id),actor,String(r.body)))return;
  const key="kindroid-group-turn:"+createHash("sha256").update(JSON.stringify([group,message])).digest("hex");
  const claimed=await db.execute(sql`INSERT INTO echo_ai_autonomy_runs(owner_id,universe_id,character_id,idempotency_key,status,situation,target_id,source_revision,attempt_count,created_at,updated_at)
    VALUES(${owner},${universe},${actor},${key},'group_turn_started','group_dm',${message},(SELECT revision FROM echo_universes WHERE owner_id=${owner} AND universe_id=${universe}),1,now(),now())
    ON CONFLICT(owner_id,universe_id,idempotency_key) DO NOTHING RETURNING id`);
  if(!claimed.rows.length)return;
  let previous:{id:string;speakerId:string}|undefined;
  for(let turn=0;turn<2;turn++){
    const result=await runGroupAutonomyOnce(owner,universe,group,false,undefined,message,previous);
    if(result.status!=="sent"||!("replyId" in result)||!result.replyId||!result.speakerId)break;
    previous={id:result.replyId,speakerId:result.speakerId};
  }
}

// Queue every new plain owner turn, not merely the latest turn. Never replay
// legacy messages without the transactional queue marker.
async function recoverNativeGroupQueue():Promise<void>{
 if(process.env.ECHO_NATIVE_GROUP_QUEUE_ENABLED!=='true')return;
 const pending=await db.execute(sql`SELECT r.idempotency_key,r.context_hash,r.status,g.owner_id,g.universe_id,g.id AS group_id,g.kindroid_group_id,g.participant_ids,m.id AS message_id,m.sender_id,m.body
 FROM echo_ai_autonomy_runs r JOIN echo_group_messages m ON m.owner_id=r.owner_id AND m.universe_id=r.universe_id AND m.id=r.target_id
 JOIN echo_group_conversations g ON g.owner_id=m.owner_id AND g.universe_id=m.universe_id AND g.id=m.group_id
 JOIN echo_universes u ON u.owner_id=g.owner_id AND u.universe_id=g.universe_id
 JOIN echo_ai_autonomy_owners o ON o.owner_id=g.owner_id AND o.kill_switch_engaged=false
 WHERE (r.status='group_owner_queued' OR (r.status='group_owner_sent'
 AND m.id=(SELECT latest.id FROM echo_group_messages latest WHERE latest.owner_id=m.owner_id AND latest.universe_id=m.universe_id AND latest.group_id=m.group_id ORDER BY latest.created_at DESC,latest.id DESC LIMIT 1)
 AND NOT EXISTS(SELECT 1 FROM echo_ai_autonomy_runs started WHERE started.owner_id=r.owner_id AND started.universe_id=r.universe_id AND started.target_id=m.id AND started.status='group_turn_started'))) AND g.universe_id='primary' AND g.kindroid_group_id IS NOT NULL
 AND u.archived_at IS NULL AND u.deleted_at IS NULL AND COALESCE(u.state#>>'{settings,autonomyPaused}','false')<>'true'
 AND m.sender_id=u.state->>'primaryCharacterId' AND g.participant_ids ? m.sender_id
 AND (g.autonomy_claim_until IS NULL OR g.autonomy_claim_until<now())
 AND NOT EXISTS(SELECT 1 FROM echo_group_messages earlier JOIN echo_ai_autonomy_runs q ON q.owner_id=earlier.owner_id AND q.universe_id=earlier.universe_id AND q.target_id=earlier.id
 WHERE earlier.owner_id=m.owner_id AND earlier.universe_id=m.universe_id AND earlier.group_id=m.group_id AND q.status='group_owner_queued' AND (earlier.created_at,earlier.id)<(m.created_at,m.id))
 AND NOT EXISTS(SELECT 1 FROM echo_ai_autonomy_runs q WHERE q.owner_id=r.owner_id AND q.universe_id=r.universe_id AND q.target_id=m.id AND q.status IN('group_part_ambiguous','group_part_dispatching'))
 ORDER BY m.created_at,m.id LIMIT 1`);
 const r=pending.rows[0];if(!r)return;
 const owner=String(r.owner_id),universe=String(r.universe_id),group=String(r.group_id),message=String(r.message_id),actor=String(r.sender_id),body=String(r.body),kinGroup=String(r.kindroid_group_id);
 if(createHash('sha256').update(JSON.stringify([kinGroup,body])).digest('hex')!==r.context_hash||await hasSecondaryKyruneParticipant(owner,universe,r.participant_ids))return;
 if(r.status==='group_owner_queued'&&!await deliverLongKindroidGroupMessage(owner,universe,group,message,kinGroup,actor,body))return;
 await db.execute(sql`UPDATE echo_ai_autonomy_runs SET status='group_owner_sent',finished_at=now(),updated_at=now() WHERE owner_id=${owner} AND universe_id=${universe} AND idempotency_key=${String(r.idempotency_key)} AND status='group_owner_queued'`);
 // A newer queued owner turn must reach Kindroid first. Generation is only
 // allowed against the current latest confirmed turn, not each old message.
 const latest=(await db.execute(sql`SELECT id FROM echo_group_messages WHERE owner_id=${owner} AND universe_id=${universe} AND group_id=${group} ORDER BY created_at DESC,id DESC LIMIT 1`)).rows[0];
 if(latest?.id!==message)return;
 const key="kindroid-group-turn:"+createHash("sha256").update(JSON.stringify([group,message])).digest("hex");
 const claim=await db.execute(sql`INSERT INTO echo_ai_autonomy_runs(owner_id,universe_id,character_id,idempotency_key,status,situation,target_id,source_revision,attempt_count,created_at,updated_at)
 VALUES(${owner},${universe},${actor},${key},'group_turn_started','group_dm',${message},(SELECT revision FROM echo_universes WHERE owner_id=${owner} AND universe_id=${universe}),1,now(),now()) ON CONFLICT(owner_id,universe_id,idempotency_key) DO NOTHING RETURNING id`);
 if(!claim.rows.length)return;
 await runGroupAutonomyOnce(owner,universe,group,false,undefined,message);
}

async function scanPendingKindroidDms(): Promise<void> {
        try {
          const pending = await db.execute(sql`SELECT u.owner_id,u.universe_id,k.character_id,
              m->>'id' AS message_id, m->>'createdAt' AS message_created_at
            FROM echo_universes u
            JOIN echo_kindroid_character_links k ON k.owner_id=u.owner_id AND k.universe_id=u.universe_id AND k.enabled=true
            JOIN echo_ai_autonomy_owners o ON o.owner_id=u.owner_id AND o.kill_switch_engaged=false
            LEFT JOIN echo_dm_conversation_preferences p ON p.owner_id=u.owner_id AND p.universe_id=u.universe_id AND p.character_id=k.character_id
            CROSS JOIN LATERAL (
              SELECT msg AS m FROM jsonb_array_elements(u.state->'messages') msg
              WHERE msg->>'senderId'=u.state->>'primaryCharacterId' AND msg->>'recipientId'=k.character_id
              AND msg->>'origin'='user' AND COALESCE(msg->>'historyOnly','false')<>'true' AND msg->>'storyId' IS NULL
              AND NOT (COALESCE(msg->'hiddenForIds', '[]'::jsonb) ? k.character_id)
              AND (msg->>'createdAt')::timestamptz > GREATEST(now()-interval '48 hours', '2026-12-07 15:40:00+00'::timestamptz)
              ORDER BY (msg->>'createdAt')::timestamptz DESC LIMIT 1
            ) latest
            WHERE u.archived_at IS NULL AND u.deleted_at IS NULL
              AND (m->>'createdAt')::timestamptz < now()-CASE WHEN COALESCE(p.preferences->>'responseTiming', CASE WHEN u.universe_id='primary' THEN 'instant' ELSE 'realistic' END)='instant' THEN interval '30 seconds' ELSE interval '3 minutes' END
              AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(u.state->'messages') other
                WHERE other->>'threadId'=m->>'threadId' AND other->>'senderId'=k.character_id
                AND other->>'recipientId'=m->>'senderId' AND other->>'storyId' IS NULL
                AND (other->>'createdAt')::timestamptz >= (m->>'createdAt')::timestamptz)
            ORDER BY (m->>'createdAt')::timestamptz ASC LIMIT 100`);
          for (const [key,expires] of kindroidHistoryChecks) if (expires<=Date.now()) kindroidHistoryChecks.delete(key);
          let historyChecksThisTick=0;
          for (const row of pending.rows) {
            const ownerId=String(row.owner_id), universeId=String(row.universe_id), characterId=String(row.character_id), messageId=String(row.message_id);
            if (isApartment4BKyruneUniverse(ownerId,universeId) || isAtelierUniverse(ownerId,universeId,atelierLink())) continue;
            if(orderedBridgeTurnMatches({ownerId,universeId,characterId},String(row.message_created_at)))continue;
            const normalKey=incomingDmKey(ownerId,universeId,characterId,messageId,false);
            const recoveryKey=incomingDmKey(ownerId,universeId,characterId,messageId,true);
            // Existing reservations can mean Kindroid has already accepted the
            // message. Never auto-replay those, even if the local answer is absent.
            const existing=await db.execute(sql`SELECT idempotency_key,status,last_error_code,attempt_count,updated_at
              FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId}
              AND (idempotency_key IN (${normalKey},${recoveryKey}) OR
                (character_id=${characterId} AND status='running' AND updated_at>now()-interval '15 minutes'))`);
            // A 429 is an explicit provider rejection. Retry that same reservation
            // after backoff, never a timeout/connection loss or an unknown result.
            const safeRetry = existing.rows.length === 1 && existing.rows[0]?.idempotency_key === normalKey &&
              existing.rows[0]?.status === "provider_failed" && existing.rows[0]?.last_error_code === "KINDROID_RATE_LIMITED" &&
              Number(existing.rows[0]?.attempt_count) < 3 &&
              Date.now() - new Date(String(existing.rows[0]?.updated_at)).getTime() >= 120_000;
            if (existing.rows.length && !safeRetry) {
              // A still-running request owns the turn. Do not race its response.
              if (existing.rows.some(r=>r.status==="running" &&
                Date.now()-new Date(String(r.updated_at)).getTime()<15*60_000)) continue;
              if (historyChecksThisTick>=1) continue;
              const checkKey=normalKey;
              if ((kindroidHistoryChecks.get(checkKey) ?? 0)>Date.now()) continue;
              kindroidHistoryChecks.set(checkKey,Date.now()+120_000);
              historyChecksThisTick++;
              // Reconcile only a known matching turn; never resend an ambiguous
              // request just because history is unavailable or incomplete.
              const recovered=await recoverKindroidDmFromHistory(ownerId,universeId,characterId,messageId);
              logger.info({status:recovered,characterId},"Kindroid pending DM history reconciliation");
              continue;
            }
            await triggerImmediateDmReply(ownerId,universeId,characterId,messageId,false,true);
            break;
          }
        } catch(error) { logger.warn({code:error instanceof Error?error.name:"UNKNOWN"},"Kindroid pending DM scan skipped"); }
}

// Opted-in secondary characters use the same durable incoming turn key in both
// direct and recovery paths. Never replay pre-switch history or a previous Kin turn.
async function scanPendingSecondaryKyruneDms():Promise<void>{
  const pending=await db.execute(sql`SELECT u.owner_id,u.universe_id,e.character_id,m->>'id' AS message_id
    FROM echo_character_engine_overrides e JOIN echo_universes u USING(owner_id,universe_id)
    JOIN echo_ai_autonomy_owners o ON o.owner_id=u.owner_id AND o.kill_switch_engaged=false
    LEFT JOIN echo_dm_conversation_preferences p ON p.owner_id=u.owner_id AND p.universe_id=u.universe_id AND p.character_id=e.character_id
    CROSS JOIN LATERAL(SELECT msg AS m FROM jsonb_array_elements(u.state->'messages') msg
      WHERE msg->>'senderId'=u.state->>'primaryCharacterId' AND msg->>'recipientId'=e.character_id
        AND msg->>'origin'='user' AND COALESCE(msg->>'historyOnly','false')<>'true' AND msg->>'storyId' IS NULL
        AND NOT (COALESCE(msg->'hiddenForIds','[]'::jsonb) ? e.character_id)
        AND (msg->>'createdAt')::timestamptz>GREATEST(e.updated_at,now()-interval '48 hours')
      ORDER BY (msg->>'createdAt')::timestamptz DESC LIMIT 1) latest
    WHERE e.engine='kyrune' AND u.universe_id='primary' AND u.archived_at IS NULL AND u.deleted_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM echo_kindroid_character_links k WHERE k.owner_id=u.owner_id AND k.universe_id=u.universe_id AND k.character_id=e.character_id AND k.enabled=true)
      AND (m->>'createdAt')::timestamptz<now()-CASE WHEN COALESCE(p.preferences->>'responseTiming','instant')='instant' THEN interval '30 seconds' ELSE interval '3 minutes' END
      AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'messages') r WHERE r->>'threadId'=m->>'threadId'
        AND r->>'senderId'=e.character_id AND r->>'recipientId'=m->>'senderId' AND r->>'storyId' IS NULL
        AND (r->>'createdAt')::timestamptz>=(m->>'createdAt')::timestamptz)
    ORDER BY (m->>'createdAt')::timestamptz LIMIT 30`);
  for(const row of pending.rows){
    const owner=String(row.owner_id),universe=String(row.universe_id),actor=String(row.character_id),message=String(row.message_id);
    if(await characterEngine(owner,universe,actor)!=='kyrune')continue;
    const key=incomingDmKey(owner,universe,actor,message,false);
    const prior=await db.execute(sql`SELECT status,attempt_count,updated_at FROM echo_ai_autonomy_runs WHERE owner_id=${owner} AND universe_id=${universe} AND idempotency_key=${key} LIMIT 1`);
    const run=prior.rows[0];
    if(run && (!['provider_failed','live_failed','running'].includes(String(run.status)) || Number(run.attempt_count)>=3 || Date.now()-new Date(String(run.updated_at)).getTime()<180000))continue;
    await triggerImmediateDmReply(owner,universe,actor,message,false,true);
    break;
  }
}

export function startAutonomyBackgroundWorker() {
  const dmWorker = startAutonomyWorker({
    enabled: AUTONOMY_LIVE_EXECUTION_ENABLED,
    intervalMs: 20_000,
    tick: async () => {
      await recoverSavedNativeTexts().catch(()=>logger.warn("Native Texts checkpoint recovery unavailable"));
      await recoverSavedNativeSceneReplies().catch(()=>logger.warn("Native scene checkpoint recovery unavailable"));
      await recoverUnconfirmedNativeSceneTurn().catch(()=>logger.warn("Native scene history recovery unavailable"));
      await scanBridgeReceipts().catch(()=>logger.warn("Bridge receipt recovery unavailable"));
      await scanOrderedBridgeDm().catch(()=>logger.warn("Ordered bridge DM queue unavailable"));
      await scanPendingKindroidDms();
      await scanNativePhotoOutreach().catch(()=>logger.warn("Native private photo outreach unavailable"));
      await scanNativePeerPilot().catch(()=>logger.warn("Native peer DM pilot unavailable"));
      await scanPendingSecondaryKyruneDms().catch(error=>logger.warn({code:error instanceof Error?error.name:"UNKNOWN"},"Secondary Kyrune DM recovery failed"));
      await recoverNativeGroupQueue().catch(error=>logger.warn({code:error instanceof Error?error.name:'UNKNOWN'},'Native group queue recovery failed'));
      await recoverLongKindroidGroupTurn().catch(error=>logger.warn({code:error instanceof Error?error.message:"UNKNOWN"},"Long Kindroid group recovery failed"));
      return { status: "completed", evaluated: 0, executed: 0, noAction: 0, failed: 0 };
    },
    onError: code => logger.warn({ code }, "Kindroid DM queue tick failed"),
  });
  let lastRecoverySlotAttempted = -1;
  let lastLegacyRecoverySlotAttempted = -1;
  let configuredRetryAttempted = false;
  let configuredGroupContinuationAttempted = false;
  let confirmedKindroidRetryAttempted = false;
  let lastSocialSlotAttempted = -1;
  let lastGroupSlotAttempted = -1;
  let lastCollaborationSlotAttempted = -1;
  const socialWorker = startAutonomyWorker({
    enabled: AUTONOMY_LIVE_EXECUTION_ENABLED,
    tick: async () => {
      // One explicitly owner-confirmed undelivered Kindroid turn. The recovery key
      // prevents repeat dispatch; never use this for a reply already in Kindroid.
      const confirmed = process.env.ECHO_KINDROID_CONFIRMED_UNDELIVERED_DM;
      if (confirmed && !confirmedKindroidRetryAttempted) {
        confirmedKindroidRetryAttempted = true;
        const [ownerId, universeId, characterId, messageId, expiresAt] = confirmed.split("|");
        if (ownerId && universeId && characterId && messageId && Date.parse(expiresAt ?? "") > Date.now()) {
          const key = incomingDmKey(ownerId, universeId, characterId, messageId, true);
          const existing = await db.execute(sql`SELECT 1 FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${key}`);
          if (!existing.rows.length) {
            logger.info({characterId}, "Confirmed undelivered Kindroid DM retry started");
            await triggerImmediateDmReply(ownerId, universeId, characterId, messageId, true).catch(error =>
              logger.warn({code:error instanceof Error?error.name:"UNKNOWN"}, "Confirmed undelivered Kindroid DM retry failed"));
          }
        }
      }
      // Explicitly scoped continuation of an existing owner group turn.
      // Do not resend the owner message or allow a superseded turn to continue.
      const continuation=process.env.ECHO_KINDROID_GROUP_CONTINUATION;
      if(continuation&&!configuredGroupContinuationAttempted){
        configuredGroupContinuationAttempted=true;
        const [ownerId,universeId,groupId,messageId,previousId,previousSpeakerId,speakerList,expiresAt]=continuation.split("|");
        if(ownerId&&universeId&&groupId&&messageId&&previousId&&previousSpeakerId&&speakerList&&Date.parse(expiresAt??"")>Date.now()){
          let previous={id:previousId,speakerId:previousSpeakerId};
          for(const speakerId of [...new Set(speakerList.split(","))].slice(0,3)){
            try{
              const result=await runGroupAutonomyOnce(ownerId,universeId,groupId,false,speakerId,messageId,previous);
              logger.info({groupId,speakerId,status:result.status,reason:"reason" in result?result.reason:null},"Explicit group continuation outcome");
              if(result.status!=="sent"||!("replyId" in result)||!result.replyId||!result.speakerId)break;
              previous={id:result.replyId,speakerId:result.speakerId};
            }catch(error){logger.warn({groupId,speakerId,code:error instanceof Error?error.name:"UNKNOWN"},"Explicit group continuation failed");break;}
          }
        }
      }
      const configuredRetry = process.env.ECHO_APARTMENT_4B_DM_RETRY;
      if (configuredRetry && !configuredRetryAttempted && isApartment4BKyruneEnabled()) {
        const [ownerId, universeId, characterId, messageId] = configuredRetry.split(":");
        if (ownerId && universeId && characterId && messageId && isApartment4BKyruneUniverse(ownerId, universeId)) {
          configuredRetryAttempted = true;
          logger.info("Apartment 4B saved DM retry started");
          await triggerImmediateDmReply(ownerId, universeId, characterId, messageId, true).catch(error =>
            logger.warn({ code: error instanceof Error ? error.name : "UNKNOWN" }, "Apartment 4B DM retry failed"));
        }
      }
      // Run only on the periodic slot; never fan out on every worker heartbeat.
      const legacySlot = Math.floor(Date.now() / (5 * 60_000));
      const legacyDue = legacySlot !== lastLegacyRecoverySlotAttempted;
      const recoverySlot = isApartment4BKyruneEnabled() ? Math.floor(Date.now() / 60_000) : legacySlot;
      if (recoverySlot !== lastRecoverySlotAttempted) {
        lastRecoverySlotAttempted = recoverySlot;
        lastLegacyRecoverySlotAttempted = legacySlot;
        await recoverPersistedDmOnce(legacyDue).catch(error =>
          logger.warn({ code: error instanceof Error ? error.message.slice(0, 100) : "UNKNOWN" },
            "Persisted DM recovery skipped"));
        if (isApartment4BKyruneEnabled()) {
          await recoverApartmentGroupReply().catch(() => logger.warn("Persisted Apartment 4B group reply skipped"));
        }
      }
      const socialSlot = Math.floor(Date.now() / (30 * 60_000));
      const result = await runAutonomyWorkerTick({
        socialTickDue: socialSlot !== lastSocialSlotAttempted,
        enabled: AUTONOMY_LIVE_EXECUTION_ENABLED,
        repository: {
          listLiveOptInTargets,
          claimWorkerLease: claimAutonomyWorkerLease,
          releaseWorkerLease: releaseAutonomyWorkerLease,
        },
        processCharacter: async (ownerId, input, now) => {
          try {
            const outcome = await runAutonomyLiveCycle(ownerId, { universeId: input.universeId, characterId: input.characterId, idempotencyKey: input.idempotencyKey }, {
          repository,
          provider: new MeteredTextProvider(ownerId, "autonomy", new GeminiDmProvider(undefined, fetch, ownerId)),
          liveExecutionEnabled: AUTONOMY_LIVE_EXECUTION_ENABLED,
          sketchDelivery: dispatchHyunPrivateSketch,
          now,
          lane: input.lane,
          voiceDelivery: await getVoiceOwnerControls(ownerId).then(controls => controls ? {
            ...controls, dispatch: dispatchAutonomousVoice, resolveVoiceId: resolveAutonomousVoiceId,
          } : undefined).catch(() => undefined),
            });
            if (outcome.status === "no_action" || outcome.status === "rate_limited" || outcome.status === "disabled") {
              logger.info({ lane: input.lane ?? "social", status: outcome.status, reasonCode: outcome.reasonCode }, "Autonomy character skipped");
            }
            if (outcome.status === "failed") logger.warn({ code: outcome.reasonCode }, "Autonomy character failed");
            return outcome;
          } catch (error) {
            logger.warn({ code: error instanceof Error ? error.message.slice(0, 100) : "UNKNOWN" }, "Autonomy character threw");
            throw error;
          }
        },
      });
      // Only one instance may run secondary work in a social slot, even after
      // the primary worker lease has been released during a rolling deploy.
      if (result.status === "completed" && socialSlot !== lastSocialSlotAttempted) {
        const secondaryClaimed = await claimAutonomySecondarySlot(socialSlot).catch(error => {
          logger.warn({ code: error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN" }, "Secondary autonomy slot claim failed");
          return false;
        });
        if (secondaryClaimed) {
        await scanAutonomousWorld().catch(()=>logger.warn("Autonomous World unavailable"));
        await scanAutonomousPublicCanon().catch(()=>logger.warn("Autonomous public canon unavailable"));
        await scanAutonomousAffection().catch(()=>logger.warn("Autonomous affection unavailable"));
        await scanAutonomousTexts().catch(()=>logger.warn("Autonomous Texts unavailable"));
        await scanAutonomousInboxNote().catch(()=>logger.warn("Autonomous inbox note unavailable"));
      if (true) {
        // At most one eligible missing story analysis per secondary slot, under existing vision budget and cache.
        await prewarmSocialVision().catch(error => logger.warn({code:error instanceof Error ? error.name : "UNKNOWN"},"Story vision prewarm skipped"));
        await runPassiveStoryViews().catch(error =>
          logger.warn({ code: error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN" }, "Passive story view scan failed"));
      }
      if (true) {
        lastGroupSlotAttempted = socialSlot;
        try {
          // One group at most per tick. Avoid fan-out and unexpected provider usage.
          const groups = await db.execute(sql`SELECT owner_id, universe_id, id
            FROM echo_group_conversations
            WHERE autonomy_enabled = true
              AND (autonomy_claim_until IS NULL OR autonomy_claim_until < now())
              AND (last_autonomy_at IS NULL OR last_autonomy_at < now() - autonomy_interval_minutes * interval '1 minute')
            ORDER BY updated_at ASC LIMIT 1`);
          const group = groups.rows[0];
          if (group) {
            const outcome = await runGroupAutonomyOnce(String(group.owner_id), String(group.universe_id), String(group.id));
            logger.info({ status: outcome.status, reason: "reason" in outcome ? outcome.reason : undefined }, "Group autonomy tick");
          }
        } catch (error) {
          logger.warn({ code: error instanceof Error ? error.message.slice(0, 100) : "UNKNOWN" }, "Group autonomy tick failed");
        }
      }
      if (true) {
        lastCollaborationSlotAttempted = socialSlot;
        try {
          const targets = await listLiveOptInTargets();
          const unique = [...new Map(targets.filter(t => t.socialEnabled && resolveSocialPermissions(t.socialPermissions).feedPublishing)
            .map(t => [`${t.ownerId}:${t.universeId}`, t])).values()];
          // Limit AI usage: at most one collaboration decision per global tick.
          for (const target of unique) {
            const outcome = await runCollaborationAutonomyOnce(target.ownerId, target.universeId);
            if (outcome.status === "executed") {
              logger.info({ accepted: outcome.accepted }, "Collaboration autonomy decision completed");
              break;
            }
          }
        } catch (error) {
          logger.warn({ code: error instanceof Error ? error.message.slice(0, 100) : "UNKNOWN" }, "Collaboration autonomy tick failed");
        }
      }
        }
      }
      if (result.status === "completed") {
        lastSocialSlotAttempted = socialSlot;
        logger.info({
          evaluated: result.evaluated,
          executed: result.executed,
          noAction: result.noAction,
          failed: result.failed,
        }, "Autonomy worker tick completed");
      }
      return result;
    },
    onError: (code) => logger.warn({ code }, "Autonomy worker tick failed"),
  });
  const cameraWorker=startAutonomyWorker({
    enabled: AUTONOMY_LIVE_EXECUTION_ENABLED && !!process.env.ECHO_NARRATED_NATIVE_PHOTOS_CUTOVER_AT,
    intervalMs: 30_000,
    tick: async()=>{await scanNarratedNativeDmPhotos();return {status:"completed",evaluated:0,executed:0,noAction:0,failed:0};},
    onError: code=>logger.warn({code},"Native DM photo worker failed"),
  });
  return { started: socialWorker.started || dmWorker.started || cameraWorker.started, stop: () => { socialWorker.stop(); dmWorker.stop(); cameraWorker.stop(); } };
}
