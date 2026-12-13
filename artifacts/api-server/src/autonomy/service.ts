import {peerPilot,peerPilotPair} from "../ai-engine/native-peer-pilot-policy";
import {orderedBridgeTurnMatches} from "../ai-engine/echo-bridge-dm";
import {bridgeTargetAnswered} from "../ai-engine/bridge-order";
import { characterEngine, supportsCharacterEngine } from '../ai-engine/character-engine';
import { createHash } from "node:crypto";
import { atelierLink, isAtelierUniverse, atelierSocialEnabled, isAtelierIncomingDm } from '../ai-engine/atelier-bridge';
import { isApartment4BKyruneEnabled, isApartment4BKyruneUniverse } from '../ai-engine/kyrune';
import { deliverNarratedDmPhoto } from "./dm-camera-delivery";
import { narratedCameraShot } from "./dm-camera-policy";
import {
  RunAutonomyDryRunBody,
  SaveUniverseBody,
  type AutonomyDryRunInput,
  type AutonomyDryRunResult,
} from "@workspace/api-zod";
import { EngineError } from "../ai-engine/contracts";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { previewForOwner } from "../ai-engine/service";
import { visionService } from "../vision/service";
import type { TextProvider } from "../ai-engine/contracts";
import { chooseAutonomyOpportunity, liveEligibility, resolveSocialPermissions, type ExecutedAutonomyAction } from "./policy";
import {
  AUTONOMY_LIVE_EXECUTION_ENABLED,
  DEFAULT_CHARACTER_CONTROL,
  isAutonomyLiveExecutionEnabled,
  isAutonomyOwnerAuthorized,
} from "./constants";
import type { LiveExecutionOutcome } from "./executor";
import { incomingDmFingerprint } from "./executor";
import { sendNewOwnerPush } from "../lib/onesignal-push";
import { chooseVoiceDelivery, fitsVoiceConversation, getSpokenVoiceText, isExplicitVoiceRequest, type VoiceDecisionInput } from "./voice-policy";

const DAY_MS = 24 * 60 * 60_000;

const activeDmTyping = new Map<string, number>();
const typingKey = (ownerId: string, universeId: string, characterId: string) => `${ownerId}:${universeId}:${characterId}`;
export function isAutonomyDmTyping(ownerId: string, universeId: string, characterId: string): boolean {
  const key = typingKey(ownerId, universeId, characterId);
  const until = activeDmTyping.get(key) ?? 0;
  if (until <= Date.now()) { activeDmTyping.delete(key); return false; }
  return true;
}


export interface AutonomyRepository {
  read(ownerId: string, universeId?: string): Promise<{ state: unknown; revision: number }>;
  readControls(ownerId: string, universeId?: string): Promise<{
    globalKillSwitchEngaged: boolean;
    liveExecutionEnabled: boolean;
    characters: Map<string, { enabled: boolean; socialPermissions?: Record<string, boolean>; dmEnabled?: boolean; directReplyEnabled?: boolean; storyReplyEnabled?: boolean; dmFrequency?: "rarely" | "sometimes" | "frequently"; dmMediaPreference?: "text" | "mixed" | "voice"; dmInstructions?: string; maxActionsPerDay: number; minCooldownMinutes: number }>;
  }>;
  getExecutedHistory(ownerId: string, characterId: string, since: Date, universeId?: string): Promise<ExecutedAutonomyAction[]>;
  reserve(ownerId: string, characterId: string, idempotencyKey: string, sourceRevision: number, universeId?: string, lane?: "dm" | "social"): Promise<
    | { kind: "created"; runId: string }
    | { kind: "duplicate"; runId: string; status: string; characterId: string }
    | { kind: "idempotency_conflict"; runId: string; characterId: string }
    | { kind: "rate_limited" }
  >;
  complete(ownerId: string, runId: string, result: {
    status: string;
    action?: string | null;
    situation?: string | null;
    targetId?: string | null;
    sourceRevision?: number;
    contextHash?: string | null;
    model?: string | null;
    lastErrorCode?: string | null;
  }, universeId?: string): Promise<void>;
}

export interface LiveAutonomyRepository extends AutonomyRepository {
  executeDecision(input: {
    ownerId: string;
    universeId: string;
    runId: string;
    characterId: string;
    sourceRevision: number;
    reservedSourceRevision?: number;
    incomingFingerprint?: string;
    opportunity: ReturnType<typeof chooseAutonomyOpportunity>;
    decision: NonNullable<AutonomyDryRunResult["preview"]>["decision"];
    contextHash?: string | null;
    model?: string | null;
    liveEnabled: boolean;
    now: Date;
  }): Promise<LiveExecutionOutcome>;
}

function result(input: {
  runId: string | null;
  characterId: string;
  status: AutonomyDryRunResult["status"];
  liveEligible: boolean;
  targetId?: string | null;
  reason: string;
  preview: AutonomyDryRunResult["preview"];
  createdAt: Date;
}): AutonomyDryRunResult {
  return {
    mode: "dry_run",
    runId: input.runId,
    characterId: input.characterId,
    status: input.status,
    liveExecutionEnabled: false,
    liveEligible: input.liveEligible,
    socialActionsExecuted: false,
    reason: input.reason.slice(0, 300),
    targetId: input.targetId ?? null,
    preview: input.preview,
    createdAt: input.createdAt,
  };
}

function isAutonomyBudgetProtected(error: unknown): error is EngineError {
  return error instanceof EngineError &&
    (error.code === "AUTONOMY_BUDGET_PROTECTED" || error.code === "AI_MONTHLY_HARD_CEILING");
}

/** Owner-authenticated, explicit dry run. There is deliberately no executor or scheduler. */
export async function runAutonomyDryRun(
  ownerId: string,
  input: AutonomyDryRunInput,
  dependencies: {
    repository: AutonomyRepository;
    provider: TextProvider;
    now?: Date;
    random?: () => number;
    lane?: "social" | "dm";
  },
): Promise<AutonomyDryRunResult> {
  if (!ownerId) throw new EngineError("AUTHENTICATION_REQUIRED", 401);
  if (!RunAutonomyDryRunBody.strict().safeParse(input).success) throw new EngineError("INVALID_AUTONOMY_DRY_RUN_INPUT", 400);

  const now = dependencies.now ?? new Date();
  const universeId = input.universeId ?? "primary";
  const snapshot = await dependencies.repository.read(ownerId, universeId);
  if (!snapshot.state) throw new EngineError("UNIVERSE_NOT_FOUND", 404);
  const stored = SaveUniverseBody.safeParse({ state: snapshot.state, expectedRevision: snapshot.revision });
  if (!stored.success) throw new EngineError("INVALID_STORED_UNIVERSE", 422);
  const state = stored.data.state;
  const character = state.characters.find((item) => item.id === input.characterId && !item.archived);
  if (!character) throw new EngineError("CHARACTER_NOT_FOUND", 404);

  const reservation = await dependencies.repository.reserve(ownerId, character.id, input.idempotencyKey, snapshot.revision, universeId);
  if (reservation.kind === "rate_limited") {
    return result({
      runId: null, characterId: character.id, status: "rate_limited", liveEligible: false,
      reason: "Manual simulations are temporarily rate-limited; no provider call was made.",
      preview: null, createdAt: now,
    });
  }
  if (reservation.kind === "idempotency_conflict") {
    throw new EngineError("IDEMPOTENCY_KEY_REUSED_FOR_DIFFERENT_CHARACTER", 409);
  }
  if (reservation.kind === "duplicate") {
    if (reservation.characterId !== character.id) {
      throw new EngineError("IDEMPOTENCY_KEY_REUSED_FOR_DIFFERENT_CHARACTER", 409);
    }
    const inProgress = reservation.status === "running";
    return result({
      runId: reservation.runId, characterId: character.id,
      status: inProgress ? "in_progress" : "duplicate", liveEligible: false,
      reason: inProgress
        ? "This request is already being processed; it was not started twice."
        : "This request was already processed; it was not called again.",
      preview: null, createdAt: now,
    });
  }

  const runId = reservation.runId;
  try {
    const controls = await dependencies.repository.readControls(ownerId, universeId);
    const characterControl = controls.characters.get(character.id) ?? DEFAULT_CHARACTER_CONTROL;
    const history = await dependencies.repository.getExecutedHistory(
      ownerId, character.id, new Date(now.getTime() - 24 * 60 * 60_000),
      universeId,
    );
    // Resolve DM permissions before choosing a recipient. A disallowed peer
    // must not consume an otherwise valid spontaneous outreach opportunity.
    const dmPermissionRows = await db.execute(sql`SELECT character_id, enabled, allowed_peer_ids
      FROM echo_character_dm_permissions WHERE owner_id = ${ownerId} AND universe_id = ${universeId}`);
    const permissionFor = (id: string) => dmPermissionRows.rows.find(row => row.character_id === id);
    const senderPermission = permissionFor(character.id);
    const ownerIdentityId = state.primaryCharacterId;
    const allowedDmRecipientIds = new Set(state.characters.filter(peer =>
      !peer.archived && peer.id !== character.id && senderPermission?.enabled === true &&
      (peer.id === ownerIdentityId || (
        Array.isArray(senderPermission.allowed_peer_ids) && senderPermission.allowed_peer_ids.includes(peer.id) &&
        permissionFor(peer.id)?.enabled === true &&
        Array.isArray(permissionFor(peer.id)?.allowed_peer_ids) &&
        (permissionFor(peer.id)?.allowed_peer_ids as string[]).includes(character.id)
      ))).map(peer => peer.id));
    const opportunity = chooseAutonomyOpportunity({
      state,
      character,
      history,
      now,
      random: dependencies.random,
      minCooldownMinutes: characterControl.minCooldownMinutes,
      maxActionsPerDay: characterControl.maxActionsPerDay,
      allowedDmRecipientIds,
    });
    const policyAllowsLive = liveEligibility({
      globalKillSwitchEngaged: controls.globalKillSwitchEngaged,
      characterEnabled: characterControl.enabled,
      opportunity,
    });
    const eligible = AUTONOMY_LIVE_EXECUTION_ENABLED && policyAllowsLive;

    // A social worker tick must never fall through into a private DM.
    // Social group traffic and private conversation traffic have distinct
    // reservation namespaces, permissions and memory boundaries.
    if (dependencies.lane === "social" && opportunity.situation === "dm") {
      await dependencies.repository.complete(ownerId, runId, {
        status: "no_action", sourceRevision: snapshot.revision, lastErrorCode: "SOCIAL_LANE_DM_BLOCKED",
      }, universeId);
      return result({ runId, characterId: character.id, status: "no_opportunity", liveEligible: false,
        reason: "SOCIAL_LANE_DM_BLOCKED", preview: null, createdAt: now });
    }
    if (!opportunity.situation) {
      const status = opportunity.reasonCode === "COOLDOWN"
        ? "cooldown"
        : opportunity.reasonCode === "DAILY_CAP" ? "rate_limited" : "no_opportunity";
      await dependencies.repository.complete(ownerId, runId, {
        status, sourceRevision: snapshot.revision,
      }, universeId);
      return result({
        runId, characterId: character.id, status, liveEligible: false,
        reason: opportunity.reason, preview: null, createdAt: now,
      });
    }

    const decisionInput = {
      characterId: character.id,
      situation: opportunity.situation,
      universeId,
      ...(opportunity.postId ? { postId: opportunity.postId } : {}),
      ...(opportunity.commentId ? { commentId: opportunity.commentId } : {}),
      ...(opportunity.recipientId ? { recipientId: opportunity.recipientId } : {}),
      ...(opportunity.storyId ? { storyId: opportunity.storyId } : {}),
      ...(opportunity.messageId ? { messageId: opportunity.messageId } : {}),
    };
    const preview = await previewForOwner(ownerId, decisionInput, {
      read: (id) => dependencies.repository.read(id, universeId),
      provider: dependencies.provider,
      vision: (id, state, input) => visionService.ensureForDecision(id, state, input),
    });
    await dependencies.repository.complete(ownerId, runId, {
      status: preview.decision.action === "none" ? "no_action" : "previewed",
      action: preview.decision.action,
      situation: preview.decision.situation,
      targetId: preview.targetId ?? null,
      sourceRevision: preview.sourceRevision,
      contextHash: preview.contextAudit.contextHash,
      model: preview.model,
    }, universeId);

    return result({
      runId,
      characterId: character.id,
      status: "previewed",
      liveEligible: eligible,
      targetId: preview.targetId ?? null,
      reason: controls.globalKillSwitchEngaged
        ? "Preview only; the owner kill switch is engaged and live execution is disabled."
        : !characterControl.enabled
          ? "Preview only; this character has not been explicitly opted in and live execution is disabled."
          : "Preview only; live execution is disabled in this stage.",
      preview,
      createdAt: now,
    });
  } catch (error) {
    // Preserve the underlying exception class and safe stack location in
    // server diagnostics; LIVE_CYCLE_FAILED alone hides actionable failures.
    console.warn("AUTONOMY_LIVE_CYCLE_FAILED", {
      characterId: character.id,
      universeId,
      lane: dependencies.lane,
      code: error instanceof Error ? error.name : "UNKNOWN",
      errorName: error instanceof Error ? error.name : "UNKNOWN",
      stackLocation: error instanceof Error ? error.stack?.split("\n").filter(line => /^\s+at /.test(line)).slice(0, 2).map(line => line.trim()) : undefined,
      databaseCode: error instanceof Error && error.cause && typeof error.cause === "object" &&
        "code" in error.cause && typeof error.cause.code === "string" && /^[A-Z0-9]{5}$/.test(error.cause.code)
        ? error.cause.code : undefined,
    });
    if (isAutonomyBudgetProtected(error)) {
      await dependencies.repository.complete(ownerId, runId, {
        status: "rate_limited",
        sourceRevision: snapshot.revision,
        lastErrorCode: error.code,
      }, universeId).catch(() => undefined);
      return result({
        runId, characterId: character.id, status: "rate_limited", liveEligible: false,
        reason: "Autonomía pausada para proteger el presupuesto mensual. No se realizó ninguna acción.",
        preview: null, createdAt: now,
      });
    }
    await dependencies.repository.complete(ownerId, runId, {
      status: "provider_failed",
      sourceRevision: snapshot.revision,
    }, universeId).catch(() => undefined);
    throw error;
  }
}

export async function runAutonomyLiveCycle(
  ownerId: string,
  input: AutonomyDryRunInput,
  dependencies: {
    repository: LiveAutonomyRepository;
    provider: TextProvider;
    liveExecutionEnabled?: boolean;
    now?: Date;
    random?: () => number;
    lane?: "dm" | "social";
    /** When set, an immediate DM trigger must only answer this exact incoming message. */
    targetIncomingMessageId?: string;
    /** Separate, disabled-by-default private sketch adapter; never used for other media. */
    sketchDelivery?: (input: {
      ownerId: string; universeId: string; characterId: string;
      recipientId: string; messageId: string; subject: string;
    }) => Promise<"attached" | "skipped">;
    /** Optional production adapter. Never invoked unless owner voice opt-in and budgets are supplied. */
    voiceDelivery?: {
      ownerEnabled: boolean;
      engineReady: boolean;
      maxVoiceMessagesPerDay: number;
      voiceMessagesToday: number;
      remainingCharacters: number;
      preference: "off" | "occasional" | "frequent";
      dispatch(input: { ownerId: string; universeId: string; characterId: string; messageId: string; text: string; spokenText: string; voiceId: string }): Promise<void>;
      resolveVoiceId(input: { ownerId: string; universeId: string; characterId: string; basicVoiceId?: string | null }): Promise<string | null>;
    };
  },
): Promise<{ status: string; reasonCode: string; characterId: string; runId: string | null; model: string | null }> {
  const liveEnabled = dependencies.liveExecutionEnabled ?? isAutonomyLiveExecutionEnabled();
  if (!liveEnabled || !isAutonomyOwnerAuthorized(ownerId)) {
    return { status: "disabled", reasonCode: "LIVE_EXECUTION_DISABLED", characterId: input.characterId, runId: null, model: null };
  }
  if (!ownerId) throw new EngineError("AUTHENTICATION_REQUIRED", 401);
  if (!RunAutonomyDryRunBody.strict().safeParse(input).success) throw new EngineError("INVALID_AUTONOMY_DRY_RUN_INPUT", 400);
  const now = dependencies.now ?? new Date();
  const universeId = input.universeId ?? "primary";
  if (isApartment4BKyruneUniverse(ownerId, universeId) && !isApartment4BKyruneEnabled()) {
    return { status: "disabled", reasonCode: "APARTMENT_4B_AI_PAUSED", characterId: input.characterId, runId: null, model: null };
  }
  const snapshot = await dependencies.repository.read(ownerId, universeId);
  if (!snapshot.state) throw new EngineError("UNIVERSE_NOT_FOUND", 404);
  const stored = SaveUniverseBody.safeParse({ state: snapshot.state, expectedRevision: snapshot.revision });
  if (!stored.success) throw new EngineError("INVALID_STORED_UNIVERSE", 422);
  const state = stored.data.state;
  const character = state.characters.find((item) => item.id === input.characterId && !item.archived);
  if (!character) throw new EngineError("CHARACTER_NOT_FOUND", 404);

  const controls = await dependencies.repository.readControls(ownerId, universeId);
  const control = controls.characters.get(character.id) ?? DEFAULT_CHARACTER_CONTROL;
  const directReplyEnabled=control.directReplyEnabled===true;
  const secondaryAllowed = resolveSocialPermissions(control.socialPermissions).secondaryActions;
   const storyReplyEnabled=control.storyReplyEnabled===true && secondaryAllowed;
  const targetIncoming=state.messages.find(m=>m.id===dependencies.targetIncomingMessageId);
  if(targetIncoming && targetIncoming.senderId===state.primaryCharacterId && (!directReplyEnabled || targetIncoming.historyOnly))return {status:'disabled',reasonCode:'DIRECT_REPLY_DISABLED',characterId:character.id,runId:null,model:null};
  // Answering an explicitly received DM is not autonomous outreach. A character
  // with an enabled Kindroid connection may reply even when unsolicited DM
  // autonomy is off. The global kill switch and bilateral DM permissions remain.
  const apartment4B = isApartment4BKyruneUniverse(ownerId, universeId);
  const bridge = atelierLink();
  const atelier = isAtelierUniverse(ownerId, universeId, bridge) && character.id === bridge?.actorId;
  const atelierSocial = atelier && atelierSocialEnabled();
  const atelierTarget = atelier && bridge && state.messages.some(message =>
    message.id === dependencies.targetIncomingMessageId && isAtelierIncomingDm(message, bridge));
  if (atelier && (!bridge || character.id !== bridge.actorId || !(dependencies.targetIncomingMessageId ? directReplyEnabled : (control.enabled || storyReplyEnabled)) ||
      (dependencies.targetIncomingMessageId ? !atelierTarget || dependencies.lane !== 'dm' : !atelierSocial))) {
    return { status: "disabled", reasonCode: "ATELIER_ACTION_OUT_OF_SCOPE", characterId: character.id, runId: null, model: null };
  }
  // A socially enabled Apartment 4B character can answer owner-initiated DMs without enabling cold outreach.
  const unscriptedInbound = isAtelierUniverse(ownerId, universeId, bridge) && !atelier && directReplyEnabled && dependencies.lane === 'dm' && !!dependencies.targetIncomingMessageId;
  let linkedInboundReply = directReplyEnabled && dependencies.lane === 'dm';
  const characterKyrune = !apartment4B && !atelier && !unscriptedInbound && await characterEngine(ownerId,universeId,character.id)==="kyrune";
  let kindroidLinked = false;
  if (!apartment4B && !atelier && !unscriptedInbound) {
    const link = await db.execute(sql`SELECT 1 FROM echo_kindroid_character_links
      WHERE owner_id = ${ownerId} AND universe_id = ${universeId}
        AND character_id = ${character.id} AND enabled = true LIMIT 1`);
    kindroidLinked = link.rows.length > 0;
    linkedInboundReply = directReplyEnabled && dependencies.lane === 'dm';
  }
  // Peer DM autonomy is authorized by the separate bilateral permissions table.
  // The dmEnabled switch only controls spontaneous outreach to the human owner.
  let peerDmEnabled = false;
  const storyReplyEligible = dependencies.lane === 'dm' && storyReplyEnabled;
  if (dependencies.lane === "dm" && !control.dmEnabled) {
    const permissions = await db.execute(sql`SELECT character_id, enabled, allowed_peer_ids
      FROM echo_character_dm_permissions
      WHERE owner_id = ${ownerId} AND universe_id = ${universeId}`);
    const sender = permissions.rows.find(row => row.character_id === character.id);
    peerDmEnabled = sender?.enabled === true && permissions.rows.some(row =>
      row.character_id !== character.id && row.enabled === true &&
      Array.isArray(sender.allowed_peer_ids) && sender.allowed_peer_ids.includes(row.character_id) &&
      Array.isArray(row.allowed_peer_ids) && row.allowed_peer_ids.includes(character.id));
  }
  if (!controls.liveExecutionEnabled || controls.globalKillSwitchEngaged ||
      !(dependencies.lane === "dm" ? (control.dmEnabled || linkedInboundReply || peerDmEnabled || storyReplyEligible) : control.enabled)) {
    return { status: "disabled", reasonCode: "OPT_IN_OR_KILL_SWITCH", characterId: character.id, runId: null, model: null };
  }

  // Only the durable incoming-message path may initiate a linked owner's DM.
  // An unrelated story/outreach tick must not make a pending user turn look
  // answered, bypass its realistic delay, or reserve a second provider call.
  if (kindroidLinked && directReplyEnabled && dependencies.lane === "dm" && !dependencies.targetIncomingMessageId) {
    const pending = state.messages.filter(m => m.senderId === state.primaryCharacterId &&
      m.recipientId === character.id && m.origin === "user" && !m.historyOnly && !m.storyId &&
      !m.hiddenForIds?.includes(character.id) &&
      new Date(m.createdAt).getTime() > Math.max(Date.now() - 30 * 60_000, Date.parse("2026-12-07T15:40:00Z")))
      .some(m => !state.messages.some(reply => reply.threadId === m.threadId &&
        reply.senderId === character.id && reply.recipientId === m.senderId && !reply.storyId &&
        new Date(reply.createdAt).getTime() >= new Date(m.createdAt).getTime()));
    if (pending) return { status: "no_action", reasonCode: "OWNER_DM_QUEUED",
      characterId: character.id, runId: null, model: null };
  }

  // DM replies must not wait for a narrow hourly phase. The policy already
  // enforces per-character cooldown, daily caps and reply deduplication.
  // Infrequent unsolicited outreach remains probabilistic in the DM lane.

  const reservation = await dependencies.repository.reserve(ownerId, character.id, input.idempotencyKey, snapshot.revision, universeId, dependencies.lane ?? "social");
  if (reservation.kind === "rate_limited") {
    return { status: "rate_limited", reasonCode: "RUN_RATE_LIMIT", characterId: character.id, runId: null, model: null };
  }
  if (reservation.kind === "idempotency_conflict") {
    throw new EngineError("IDEMPOTENCY_KEY_REUSED_FOR_DIFFERENT_CHARACTER", 409);
  }
  if (reservation.kind === "duplicate") {
    return {
      status: reservation.status === "running" ? "in_progress" : "duplicate",
      reasonCode: reservation.status === "running" ? "RUN_ALREADY_PROCESSING" : "RUN_ALREADY_PROCESSED",
      characterId: character.id, runId: reservation.runId, model: null,
    };
  }

  const runId = reservation.runId;
  try {
    const history = await dependencies.repository.getExecutedHistory(
      ownerId, character.id, new Date(now.getTime() - DAY_MS), universeId,
    );
    // In the live DM lane, exclude unauthorized recipients BEFORE random target
    // selection. Keep the existing final send-time permission check as defense.
    let liveAllowedDmRecipientIds: ReadonlySet<string> | undefined;
    if (dependencies.lane === "dm") {
      const rows = await db.execute(sql`SELECT character_id, enabled, allowed_peer_ids
        FROM echo_character_dm_permissions
        WHERE owner_id = ${ownerId} AND universe_id = ${universeId}`);
      // Build the lookup once: a DM tick can inspect many peers, and repeated
      // linear scans grow quadratically as a universe adds characters.
      const permissionsByCharacter = new Map(rows.rows.map(row => [String(row.character_id), row]));
      const permissionFor = (id: string) => permissionsByCharacter.get(id);
      const sender = permissionFor(character.id);
      liveAllowedDmRecipientIds = new Set(state.characters.filter(peer =>
        !peer.archived && peer.id !== character.id &&
        ((peer.id === state.primaryCharacterId && control.dmEnabled) || (sender?.enabled === true && (
          Array.isArray(sender.allowed_peer_ids) && sender.allowed_peer_ids.includes(peer.id) &&
          permissionFor(peer.id)?.enabled === true &&
          Array.isArray(permissionFor(peer.id)?.allowed_peer_ids) &&
          (permissionFor(peer.id)?.allowed_peer_ids as string[]).includes(character.id)
        )))).map(peer => peer.id));
    }
    // A linked two-member spectator group is the canonical peer DM channel.
    // Never create a second individual ECHO thread for the same pair. The
    // group scheduler and explicit avatar turns own generation and delivery.
    if (liveAllowedDmRecipientIds && kindroidLinked) {
      const groups = await db.execute(sql`SELECT participant_ids FROM echo_group_conversations
        WHERE owner_id=${ownerId} AND universe_id=${universeId}
          AND kindroid_group_id IS NOT NULL AND scene_observer_enabled=true
          AND jsonb_array_length(participant_ids)=2 AND participant_ids ? ${character.id}`);
      const filtered = new Set(liveAllowedDmRecipientIds);
      for (const group of groups.rows) {
        if (!Array.isArray(group.participant_ids)) continue;
        for (const id of group.participant_ids) {
          if (typeof id === "string" && id !== character.id && id !== state.primaryCharacterId) filtered.delete(id);
        }
      }
      liveAllowedDmRecipientIds = filtered;
    }
    // Hybrid peer channels need explicit dedicated binding in BOTH directions.
    // Bound autonomous exchanges so the two engines cannot reply indefinitely.
    if(liveAllowedDmRecipientIds && supportsCharacterEngine(ownerId,universeId)){
      const bridges=await db.execute(sql`SELECT b.kindroid_character_id,b.kyrune_character_id,b.created_at
        FROM echo_hybrid_peer_bridges b JOIN echo_kindroid_character_links k
          ON k.owner_id=b.owner_id AND k.universe_id=b.universe_id AND k.character_id=b.kindroid_character_id AND k.kin_id=b.kin_id AND k.enabled=true
        JOIN echo_character_engine_overrides e ON e.owner_id=b.owner_id AND e.universe_id=b.universe_id AND e.character_id=b.kyrune_character_id AND e.engine='kyrune'
        WHERE b.owner_id=${ownerId} AND b.universe_id=${universeId} AND (b.kindroid_character_id=${character.id} OR b.kyrune_character_id=${character.id})
        AND NOT EXISTS(SELECT 1 FROM echo_kindroid_character_links x WHERE x.owner_id=b.owner_id AND x.universe_id=b.universe_id AND x.character_id=b.kyrune_character_id AND x.enabled=true)`);
      const overrides=await db.execute(sql`SELECT a.character_id FROM echo_character_engine_overrides a WHERE a.owner_id=${ownerId} AND a.universe_id=${universeId}
        AND a.engine='kyrune' AND NOT EXISTS(SELECT 1 FROM echo_kindroid_character_links k WHERE k.owner_id=a.owner_id AND k.universe_id=a.universe_id AND k.character_id=a.character_id AND k.enabled=true)`);
      const kyruneIds=new Set(overrides.rows.map(r=>String(r.character_id)));
      const activeLinks=await db.execute(sql`SELECT character_id FROM echo_kindroid_character_links WHERE owner_id=${ownerId} AND universe_id=${universeId} AND enabled=true`);
      const kinIds=new Set(activeLinks.rows.map(r=>String(r.character_id)));
      const filtered=new Set(liveAllowedDmRecipientIds);
      for(const peer of filtered){
        if(peer===state.primaryCharacterId)continue;
        if(!((kyruneIds.has(character.id)&&kinIds.has(peer))||(kinIds.has(character.id)&&kyruneIds.has(peer))))continue;
        const bridge=bridges.rows.find(b=>(b.kindroid_character_id===character.id&&b.kyrune_character_id===peer)||(b.kyrune_character_id===character.id&&b.kindroid_character_id===peer));
        if(!bridge){filtered.delete(peer);continue;}
        const since=Math.max(now.getTime()-30*60_000,new Date(String(bridge.created_at)).getTime());
        const turns=state.messages.filter(m=>!m.storyId&&((m.senderId===character.id&&m.recipientId===peer)||(m.senderId===peer&&m.recipientId===character.id))&&new Date(m.createdAt).getTime()>=since);
        // This first bridge accepts text-only incoming turns; a Kyrune actor
        // may initiate an exchange. Do not generate blind Kindroid outreach.
        if(turns.length>=4||(kinIds.has(character.id)&&!turns.some(m=>m.senderId===peer&&m.text.trim())))filtered.delete(peer);
      }
      liveAllowedDmRecipientIds=filtered;
    }
    // Read the permission from persisted JSON: legacy Zod universe parsing may
    // strip settings extensions from the in-memory state projection.
    const socialPermissions = resolveSocialPermissions(control.socialPermissions);
    const allowStoryInteractions = dependencies.lane === 'dm' ? storyReplyEnabled : control.enabled && socialPermissions.storyInteractions;
    const dispatchedKindroidStories = new Set<string>();
    if (kindroidLinked) {
      const dispatched = await db.execute(sql`SELECT situation,target_id FROM echo_ai_autonomy_runs
        WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${character.id}
        AND status='story_dispatched' AND created_at>now()-interval '2 days'`);
      for (const row of dispatched.rows) {
        if (row.situation && row.target_id) dispatchedKindroidStories.add(`${row.situation}:${row.target_id}`);
      }
    }
    const bridgeTarget=state.messages.find(m=>m.id===dependencies.targetIncomingMessageId);
    const orderedBridgeTarget=!!bridgeTarget&&bridgeTarget.senderId===state.primaryCharacterId&&bridgeTarget.recipientId===character.id&&bridgeTarget.origin==='user'&&!bridgeTarget.storyId&&orderedBridgeTurnMatches({ownerId,universeId,characterId:character.id},bridgeTarget.createdAt);
    const opportunity = chooseAutonomyOpportunity({
      state, character, history, now, random: dependencies.random,
      minCooldownMinutes: control.minCooldownMinutes, maxActionsPerDay: ownerId === "user_3LeoBfUicTthDVixNbkPlqXFkdZ" ? Number.POSITIVE_INFINITY : control.maxActionsPerDay, lane: dependencies.lane, dmFrequency: control.dmFrequency === 'frequently' || control.dmFrequency === 'rarely' ? control.dmFrequency : 'sometimes',
      allowedDmRecipientIds: atelier ? new Set<string>() : liveAllowedDmRecipientIds,
      allowStoryInteractions,
      allowSocialActions: control.enabled,
      allowFeedPublishing: socialPermissions.feedPublishing,
      allowStoryPublishing: socialPermissions.storyPublishing,
      allowFeedComments: socialPermissions.feedComments,
      allowFeedLikes: socialPermissions.feedLikes,
      allowDmReactions: socialPermissions.dmReactions,
      allowSpontaneousOutreach: secondaryAllowed && !atelier && (control.dmEnabled || peerDmEnabled),
      allowOwnerStoryReplies: storyReplyEnabled,
      allowOwnerIncomingReplies: directReplyEnabled,
      linkedStoryPeerId: atelierSocial ? bridge?.peerId : undefined,
      preferNewestStories: apartment4B,
      allowOwnerSpontaneousDm: control.dmEnabled,
      targetIncomingMessageId: dependencies.targetIncomingMessageId,
      orderedBridgeTarget,
      ignoreStoryRepliesForIncoming: kindroidLinked || characterKyrune,
      deferOwnerIncomingToQueue: kindroidLinked && !dependencies.targetIncomingMessageId,
      dispatchedKindroidStories,
    });
    if (dependencies.targetIncomingMessageId) {
      const target = state.messages.find(message => message.id === dependencies.targetIncomingMessageId);
      const targetTime = target ? new Date(target.createdAt).getTime() : NaN;
      const alreadyAnswered = target && (orderedBridgeTarget ? bridgeTargetAnswered(state.messages,target) : state.messages.some(message =>
        message.threadId === target.threadId &&
        message.senderId === character.id &&
        message.recipientId === target.senderId &&
        (!(apartment4B || atelier || kindroidLinked || characterKyrune) || !message.storyId) &&
        new Date(message.createdAt).getTime() > targetTime));
      // Never redirect a targeted incoming-DM trigger to another conversation.
      if (!target || target.recipientId !== character.id ||
          opportunity.situation !== "dm" || opportunity.recipientId !== target.senderId ||
          alreadyAnswered) {
        await dependencies.repository.complete(ownerId, runId, {
          status: "no_action", sourceRevision: snapshot.revision, lastErrorCode: null,
        }, universeId);
        return { status: "no_action", reasonCode: "TARGET_DM_NOT_ELIGIBLE",
          characterId: character.id, runId, model: null };
      }
    }
    if (dependencies.lane === "dm" && opportunity.situation !== "dm") {
      await dependencies.repository.complete(ownerId, runId, { status: "no_action", sourceRevision: snapshot.revision, lastErrorCode: null }, universeId);
      return { status: "no_action", reasonCode: opportunity.reasonCode, characterId: character.id, runId, model: null };
    }
    if (!opportunity.situation) {
      const status = opportunity.reasonCode === "COOLDOWN"
        ? "cooldown" : opportunity.reasonCode === "DAILY_CAP" ? "rate_limited" : "no_action";
      await dependencies.repository.complete(ownerId, runId, {
        status, sourceRevision: snapshot.revision, lastErrorCode: null,
      }, universeId);
      return { status, reasonCode: opportunity.reasonCode, characterId: character.id, runId, model: null };
    }

    // The explicitly authorized two-turn peer pilot owns this pair while
    // active. Do not interleave probabilistic legacy peer generation.
    if(opportunity.situation==="dm"&&opportunity.recipientId&&peerPilotPair(peerPilot(),ownerId,universeId,character.id,opportunity.recipientId)){
      await dependencies.repository.complete(ownerId,runId,{status:"no_action",sourceRevision:snapshot.revision,lastErrorCode:null},universeId);
      return {status:"no_action",reasonCode:"NATIVE_PEER_PILOT_OWNS_PAIR",characterId:character.id,runId,model:null};
    }

    // Scene presence affects unsolicited social outreach only. Incoming DM replies
    // remain governed by existing DM permissions; scenes never override blocks.
    if (dependencies.lane === "dm" && opportunity.situation === "dm" &&
        opportunity.reason !== "A recent incoming direct message is awaiting a reply.") {
      const activeScenes = await db.execute(sql`SELECT scene_id FROM echo_scenes
        WHERE owner_id = ${ownerId} AND universe_id = ${universeId}
          AND status = 'active' AND participant_ids @> ${JSON.stringify([character.id])}::jsonb
          AND COALESCE((SELECT presence FROM echo_scene_presence p
            WHERE p.owner_id = echo_scenes.owner_id AND p.universe_id = echo_scenes.universe_id
              AND p.scene_id = echo_scenes.scene_id AND p.character_id = ${character.id}), 'present') = 'present'
          LIMIT 1`);
      if (activeScenes.rows.length) {
        await dependencies.repository.complete(ownerId, runId, {
          status: "no_action", sourceRevision: snapshot.revision, lastErrorCode: null,
        }, universeId);
        return { status: "no_action", reasonCode: "CHARACTER_PRESENT_IN_ACTIVE_SCENE",
          characterId: character.id, runId, model: null };
      }
    }

    // Fail closed: BOTH AI identities must explicitly allow the other in this universe.
    if (opportunity.situation === "dm" && opportunity.recipientId &&
        state.characters.some(peer => peer.id === opportunity.recipientId && !peer.archived)) {
      let permitted = false;
      try {
        const permissions = await db.execute(sql`SELECT character_id, enabled, allowed_peer_ids
          FROM echo_character_dm_permissions
          WHERE owner_id = ${ownerId} AND universe_id = ${universeId}
            AND character_id IN (${character.id}, ${opportunity.recipientId})`);
        const sender = permissions.rows.find(row => row.character_id === character.id);
        const receiver = permissions.rows.find(row => row.character_id === opportunity.recipientId);
        // The universe's active owner identity is human-controlled, not an AI
        // character. Its incoming messages do not require an AI DM permission
        // record in the reverse direction. The AI sender still must opt in.
        // currentCharacterId is the account currently being viewed/managed and
        // may be Mar, Noah, etc. It is NOT the owner's protected identity.
        // The protected primary identity is selected per universe.
        const recipientIsOwnerIdentity = opportunity.recipientId === state.primaryCharacterId &&
          state.characters.some(peer => peer.id === state.primaryCharacterId && !peer.archived);
        // The owner's manually controlled identity is not an autonomous peer.
        // DM opt-in authorizes replies to the owner without a separate AI-to-AI
        // allowlist entry. AI-to-AI conversations still require mutual opt-in.
        const incomingOwnerReply = recipientIsOwnerIdentity &&
          opportunity.reason === "A recent incoming direct message is awaiting a reply." &&
          directReplyEnabled;
        const ownerStoryReply = recipientIsOwnerIdentity && storyReplyEnabled && Boolean(opportunity.storyId);
        permitted = (recipientIsOwnerIdentity &&
          (opportunity.messageId ? incomingOwnerReply : opportunity.storyId ? ownerStoryReply : control.dmEnabled)) ||
          (sender?.enabled === true && !recipientIsOwnerIdentity && (
            Array.isArray(sender.allowed_peer_ids) && sender.allowed_peer_ids.includes(opportunity.recipientId) &&
            receiver?.enabled === true &&
            Array.isArray(receiver.allowed_peer_ids) && receiver.allowed_peer_ids.includes(character.id)
          ));
      } catch { permitted = false; }
      if (!permitted) {
        await dependencies.repository.complete(ownerId, runId, {
          status: "no_action", sourceRevision: snapshot.revision, lastErrorCode: null,
        }, universeId);
        return { status: "no_action", reasonCode: "CHARACTER_DM_REQUIRES_MUTUAL_PERMISSION", characterId: character.id, runId, model: null };
      }
    }

    // Story selection uses periodic run keys, which are not unique per story.
    // Reserve a durable event key before any provider call, even when the
    // previous attempt timed out or its local state commit failed. Distinct
    // reaction and private-reply actions remain possible, but each only once.
    if (opportunity.storyId && (opportunity.situation === "dm" || opportunity.situation === "story_reaction") &&
        !apartment4B && !atelier && !unscriptedInbound) {
      const link = await db.execute(sql`SELECT 1 FROM echo_kindroid_character_links
        WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${character.id}
        AND enabled=true LIMIT 1`);
      if (link.rows.length) {
        const eventKey = "kindroid-story:" + createHash("sha256")
          .update(JSON.stringify([character.id, opportunity.storyId, opportunity.situation])).digest("hex");
        const claimed = await db.execute(sql`INSERT INTO echo_ai_autonomy_runs
          (owner_id,universe_id,character_id,idempotency_key,status,source_revision,attempt_count,created_at,updated_at,situation,target_id)
          VALUES (${ownerId},${universeId},${character.id},${eventKey},'story_dispatched',${snapshot.revision},1,now(),now(),${opportunity.situation},${opportunity.storyId})
          ON CONFLICT (owner_id,universe_id,idempotency_key) DO NOTHING RETURNING id`);
        if (!claimed.rows.length) {
          await dependencies.repository.complete(ownerId, runId, {
            status: "no_action", sourceRevision: snapshot.revision, lastErrorCode: null,
          }, universeId);
          return { status: "no_action", reasonCode: "KINDROID_STORY_ALREADY_DISPATCHED", characterId: character.id, runId, model: null };
        }
      }
    }
    const decisionInput = {
      characterId: character.id,
      situation: opportunity.situation,
      universeId,
      ...(opportunity.postId ? { postId: opportunity.postId } : {}),
      ...(opportunity.commentId ? { commentId: opportunity.commentId } : {}),
      ...(opportunity.recipientId ? { recipientId: opportunity.recipientId } : {}),
      ...(opportunity.storyId ? { storyId: opportunity.storyId } : {}),
      ...(opportunity.messageId ? { messageId: opportunity.messageId } : {}),
    };
    const typingId = typingKey(ownerId, universeId, character.id);
    if (opportunity.situation === "dm") activeDmTyping.set(typingId, Date.now() + 120_000);
    let preview;
    try {
      preview = await previewForOwner(ownerId, decisionInput, {
        read: (id) => dependencies.repository.read(id, universeId), provider: dependencies.provider,
        vision: (id, state, input) => visionService.ensureForDecision(id, state, input),
        publishStory: opportunity.publishStory,
        autonomyRunId:runId,
        liveDmReply: true, // All live text actions use linked Kindroid, not just DM replies.
      });
    } catch (error) {
      // Context-only diagnostics: no private text, images, or Kin prompts.
      console.warn("AUTONOMY_PREVIEW_FAILED", {
        characterId: character.id, universeId, lane: dependencies.lane ?? "social",
        situation: opportunity.situation, recipientId: opportunity.recipientId ?? null,
        storyTriggered: Boolean(opportunity.storyId),
        incomingDmTriggered: Boolean(opportunity.messageId),
        errorCode: error instanceof EngineError ? error.code : error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN",
      });
      throw error;
    } finally {
      activeDmTyping.delete(typingId);
    }
    if (preview.decision.action === "none" && !(opportunity.situation === "story_reaction" && opportunity.storyId)) {
      await dependencies.repository.complete(ownerId, runId, {
        status: "no_action", action: "none", situation: preview.decision.situation,
        targetId: preview.targetId ?? null, sourceRevision: preview.sourceRevision,
        contextHash: preview.contextAudit.contextHash, model: preview.model, lastErrorCode: null,
      }, universeId);
      return {
        status: "no_action", reasonCode: "MODEL_SELECTED_NONE", characterId: character.id,
        runId, model: preview.model,
      };
    }

    const kindroidIncoming = preview.model === "kindroid" && opportunity.situation === "dm" &&
      !opportunity.storyId && opportunity.recipientId === state.primaryCharacterId
      ? state.messages.find(m => m.id === opportunity.messageId && m.origin === "user" &&
          !m.storyId && m.senderId === opportunity.recipientId && m.recipientId === character.id)
      : undefined;
    const outcome = await dependencies.repository.executeDecision({
      ownerId, runId, characterId: character.id, sourceRevision: preview.sourceRevision,
      ...(kindroidIncoming ? { reservedSourceRevision: snapshot.revision, incomingFingerprint: incomingDmFingerprint(kindroidIncoming) } : {}),
      universeId,
      opportunity, decision: preview.decision, contextHash: preview.contextAudit.contextHash,
      model: preview.model, liveEnabled, now,
    });
    // Optional private sketch: Hyun must organically offer to share his drawing in the DM.
    // The delivery adapter revalidates identity, recipient, message ownership and
    // the persisted image budget before any provider request.
    if (secondaryAllowed && outcome.status === "executed" && opportunity.situation === "dm" &&
        preview.decision.action === "draft" && dependencies.sketchDelivery &&
        ownerId === "user_3LeoBfUicTthDVixNbkPlqXFkdZ" &&
        character.id === "account_mw7bvivjs2rpd" && opportunity.recipientId === "nela" &&
        // Do not attach an unrelated drawing to a random DM. A sketch must fit the conversation.
        [...state.messages].reverse().filter(message =>
          (message.senderId === character.id && message.recipientId === "nela") ||
          (message.senderId === "nela" && message.recipientId === character.id)
        ).slice(0, 8).some(message => /\b(sketch(?:es)?|drawing|draw(?:ing)?|artwork|illustrat(?:ion|e)|pencil|paint(?:ing)?)\b/i.test(message.text)) &&
        // The character's own generated message must explicitly offer a drawing.
        // A probability gate alone must never invent a sketch attachment.
        /\b(sketch|drawing|drawn|artwork|illustration)\b/i.test(preview.decision.text ?? "") &&
        /\b(send|share|show|here(?:'s| is)|made|finished|working on|take a look)\b/i.test(preview.decision.text ?? "")) {
      try {
        const fresh = await dependencies.repository.read(ownerId, universeId);
        const parsed = SaveUniverseBody.safeParse({ state: fresh.state, expectedRevision: fresh.revision });
        const outgoing = parsed.success ? [...parsed.data.state.messages].reverse().find(message =>
          message.senderId === character.id && message.recipientId === opportunity.recipientId &&
          message.origin === "autonomy" && message.text === preview.decision.text?.trim() &&
          new Date(message.createdAt).getTime() >= now.getTime() - 120_000 &&
          !message.attachments?.some(a => a.type === "image")) : undefined;
        if (outgoing && opportunity.recipientId) {
          await dependencies.sketchDelivery({
            ownerId, universeId, characterId: character.id,
            recipientId: opportunity.recipientId, messageId: outgoing.id,
            subject: `A visually faithful original unfinished graphite sketch matching Hyunjin's own DM description: ${(preview.decision.text ?? "").slice(0, 900)}. If the message describes blurred figures, dreamlike memories, silhouettes or ghosts, depict those subjects rather than unrelated buildings. Do not invent a different primary subject.`,
          });
        }
      } catch (error) {
        console.warn("Optional private sketch skipped", {
          reason: error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN",
        });
      }
    }
    // Production voice hook: only after the text message has been committed. The
    // adapter is deliberately absent until private TTS, consent and budgets exist.
    // Voice failures must never roll back or duplicate an AI text reply.
    if (outcome.status === "executed" && opportunity.situation === "dm" &&
        preview.decision.action === "draft" && (control.dmMediaPreference === "voice" || control.dmMediaPreference === "mixed") && dependencies.voiceDelivery) {
      const delivery = dependencies.voiceDelivery;
      try {
        const fresh = await dependencies.repository.read(ownerId, universeId);
        const parsed = SaveUniverseBody.safeParse({ state: fresh.state, expectedRevision: fresh.revision });
        if (parsed.success) {
          const outgoing = [...parsed.data.state.messages].reverse().find(message =>
            message.senderId === character.id && message.recipientId === opportunity.recipientId &&
            message.origin === "autonomy" && message.text === preview.decision.text?.trim());
          const incoming = [...state.messages].reverse().find(message =>
            message.id === opportunity.messageId && message.senderId === opportunity.recipientId && message.recipientId === character.id);
          const voiceId = await delivery.resolveVoiceId({ ownerId, universeId, characterId: character.id,
            basicVoiceId: character.configuration?.voice?.basicVoiceId });
          const spokenText = outgoing ? getSpokenVoiceText(outgoing.text) : "";
          if (outgoing && voiceId && spokenText.length <= 180 && !outgoing.attachments?.some(a => a.type === "audio")) {
            const policy: VoiceDecisionInput = {
              voiceId, ownerEnabled: delivery.ownerEnabled, engineReady: delivery.engineReady,
              requestedVoice: !!incoming && isExplicitVoiceRequest(incoming.text),
              preference: delivery.preference, voiceMessagesToday: delivery.voiceMessagesToday,
              maxVoiceMessagesPerDay: delivery.maxVoiceMessagesPerDay,
              remainingCharacters: delivery.remainingCharacters, messageLength: spokenText.length,
              fitsConversation: fitsVoiceConversation(incoming?.text ?? "", spokenText),
              random: dependencies.random,
            };
            if (chooseVoiceDelivery(policy) === "voice") {
              await delivery.dispatch({ ownerId, universeId, characterId: character.id,
                messageId: outgoing.id, text: outgoing.text, spokenText, voiceId });
            }
          }
        }
      } catch (error) {
        console.warn("Optional autonomous voice delivery skipped", { reason: error instanceof Error ? error.name : "UNKNOWN" });
      }
    }
    // Audit cold outreach separately from replies to stories or incoming DMs.
    // Never log generated private message text or Kindroid prompts.
    if (outcome.status === "executed" && opportunity.situation === "dm") {
      console.info("AUTONOMY_DM_DELIVERED", {
        universeId, characterId: character.id, recipientId: opportunity.recipientId,
        kind: opportunity.storyId ? "story_reply" : opportunity.messageId ? "incoming_reply" : "spontaneous",
        runId,
      });
    }
    if (outcome.status === "executed" && process.env.ECHO_ONESIGNAL_REST_API_KEY) {
      // Delivery is best-effort, after the universe transaction has committed.
      try {
        const fresh = await dependencies.repository.read(ownerId, universeId);
        const parsed = SaveUniverseBody.safeParse({ state: fresh.state, expectedRevision: fresh.revision });
        if (parsed.success) await sendNewOwnerPush(ownerId, state, parsed.data.state);
      } catch (error) {
        console.warn("OneSignal dispatch failed", { reason: error instanceof Error ? error.name : "UNKNOWN" });
      }
    }
    if (outcome.status === "executed" && outcome.messageId && opportunity.situation === "dm" &&
        opportunity.recipientId === state.primaryCharacterId && narratedCameraShot(preview.decision.text ?? "")) {
      await deliverNarratedDmPhoto({ ownerId, universeId, characterId: character.id, messageId: outcome.messageId })
        .catch(() => console.warn("ECHO_NARRATED_DM_PHOTO_UNAVAILABLE"));
    }
    return {
      status: outcome.status,
      reasonCode: "reasonCode" in outcome ? outcome.reasonCode : "EXECUTED",
      characterId: character.id, runId, model: preview.model,
    };
  } catch (error) {
    console.warn("AUTONOMY_LIVE_EXECUTION_DIAGNOSTIC", {
      characterId: character.id, universeId, lane: dependencies.lane,
      errorName: error instanceof Error ? error.name : "UNKNOWN",
      safeCode: error instanceof EngineError ? error.code : error instanceof Error && /^[A-Z0-9_]{1,80}$/.test(error.message) ? error.message : "UNCLASSIFIED",
      stackLocation: error instanceof Error ? error.stack?.split("\n").filter(line => /^\s+at /.test(line)).slice(0, 2).map(line => line.trim()) : undefined,
      databaseCode: error instanceof Error && error.cause && typeof error.cause === "object" &&
        "code" in error.cause && typeof error.cause.code === "string" && /^[A-Z0-9]{5}$/.test(error.cause.code)
        ? error.cause.code : undefined,
    });
    const code = error instanceof EngineError
      ? error.code
      : error instanceof Error && /^[A-Z0-9_]{1,80}$/.test(error.message)
        ? error.message : "LIVE_CYCLE_FAILED";
    if (isAutonomyBudgetProtected(error)) {
      await dependencies.repository.complete(ownerId, runId, {
        status: "rate_limited",
        sourceRevision: snapshot.revision,
        lastErrorCode: code,
      }, universeId).catch(() => undefined);
      return { status: "rate_limited", reasonCode: code, characterId: character.id, runId, model: null };
    }
    await dependencies.repository.complete(ownerId, runId, {
      status: error instanceof EngineError ? "provider_failed" : "live_failed",
      sourceRevision: snapshot.revision, lastErrorCode: code,
    }, universeId).catch(() => undefined);
    return { status: "failed", reasonCode: code, characterId: character.id, runId, model: null };
  }
}
