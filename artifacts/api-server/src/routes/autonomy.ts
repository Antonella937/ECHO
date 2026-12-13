import { recoverBridgeDm } from "../autonomy/echo-bridge-recovery";
import { orderedBridgeScopeMatches,readBridgeResult,orderedBridgeTurnMatches } from "../ai-engine/echo-bridge-dm";
import {isNativeBridgePayload,nativeBridgeJobStatus} from '../ai-engine/native-bridge-dm';
import { hasBridgeDmReceipt } from "../autonomy/kindroid-dm-recovery";
import { claimKindroidHistoryRead, backoffKindroidHistory } from "../lib/kindroid-history-budget";
import {
  GetAutonomySettingsResponse,
  RunAutonomyDryRunBody,
  SaveUniverseBody,
  UpdateAutonomySettingsBody,
  type CharacterDecisionInput,
} from "@workspace/api-zod";
import { clerkClient } from "@clerk/express";
import { Router, type IRouter } from "express";
import { requireAuth } from "../middlewares/requireAuth";
import { readUniverse, writeUniverse } from "../lib/universeRepository";
import { EngineError } from "../ai-engine/contracts";
import { FreeModelProvider } from "../ai-engine/free-models";
import { previewForOwner } from "../ai-engine/service";
import { visionService } from "../vision/service";
import {
  DEFAULT_CHARACTER_CONTROL,
  isAutonomyLiveExecutionEnabled,
  isAutonomyOwnerAuthorized,
  withIsolatedAutonomyLiveEnabledForTest,
} from "../autonomy/constants";
import {
  getExecutedActionHistory,
  readOwnerControls,
  reserveDryRun,
  updateCharacterControl,
  updateDmPreferences,
  updateSocialPermissions,
  updateOwnerKillSwitch,
  completeDryRun,
} from "../autonomy/repository";
import { isAutonomyDmTyping,runAutonomyDryRun } from "../autonomy/service";
import { triggerImmediateDmReply } from "../autonomy/runtime";
import { executeAutonomyDecision } from "../autonomy/executor";
import { SOCIAL_PERMISSION_KEYS, resolveSocialPermissions, type Opportunity, type SocialPermissions } from "../autonomy/policy";
import { MeteredTextProvider } from "../lib/metered-ai";
import { db, echoAutonomyRunsTable, echoUniversesTable } from "@workspace/db";
import { and, desc, eq, gte, sql } from "drizzle-orm";

const router: IRouter = Router();
const provider = new FreeModelProvider();
const ownerGates = new Map<string, number>();
const testPreviewOwnersUsed = new Map<string, number>();
const testLiveOwnersUsed = new Set<string>();
const repository = {
  read: readUniverse,
  readControls: readOwnerControls,
  getExecutedHistory: getExecutedActionHistory,
  reserve: reserveDryRun,
  complete: completeDryRun,
};
const testPreviewRouteEnabled =
  process.env.NODE_ENV !== "production" &&
  process.env.CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_") === true &&
  process.env.CLERK_SECRET_KEY?.startsWith("sk_test_") === true &&
  (!process.env.REPLIT_DEV_DOMAIN || process.env.REPLIT_DEV_DOMAIN.endsWith(".replit.dev"));
const testPreviewSituations = new Set(["like_post", "like_comment", "story_reaction", "dm_reaction"]);

function safeProviderAttempts(error: unknown) {
  const attempts = (error as { attempts?: unknown } | null)?.attempts;
  if (!Array.isArray(attempts)) return [];
  return attempts.slice(0, 8).map((attempt) => {
    const value = attempt as { model?: unknown; outcome?: unknown; code?: unknown; usage?: unknown };
    const usage = value.usage as { promptTokens?: unknown; completionTokens?: unknown; cost?: unknown } | undefined;
    return {
      model: typeof value.model === "string" ? value.model : "unknown",
      outcome: typeof value.outcome === "string" ? value.outcome : "failure",
      code: typeof value.code === "string" ? value.code : null,
      usage: {
        promptTokens: typeof usage?.promptTokens === "number" ? usage.promptTokens : null,
        completionTokens: typeof usage?.completionTokens === "number" ? usage.completionTokens : null,
        cost: typeof usage?.cost === "number" ? usage.cost : null,
      },
    };
  });
}

function requestedUniverseId(value: unknown): string {
  if (value === undefined) return "primary";
  if (typeof value !== "string" || !value.trim() || value.length > 120) {
    throw new EngineError("INVALID_UNIVERSE_ID", 400);
  }
  return value;
}

async function ownerSettings(ownerId: string, universeId = "primary") {
  const snapshot = await readUniverse(ownerId, universeId);
  if (!snapshot.state) throw new EngineError("UNIVERSE_NOT_FOUND", 404);
  // Settings only need the character roster. A legacy post, message or media
  // field must not prevent the owner from editing existing autonomy controls.
  const rawCharacters = (snapshot.state as { characters?: unknown }).characters;
  if (!Array.isArray(rawCharacters)) throw new EngineError("INVALID_STORED_CHARACTERS", 422);
  const characters = rawCharacters.filter((value): value is {
    id: string; name: string; handle: string; archived?: boolean;
  } => value !== null && typeof value === "object" &&
    typeof value.id === "string" && value.id.length > 0 &&
    typeof value.name === "string" && typeof value.handle === "string" &&
    value.archived !== true);
  const controls = await readOwnerControls(ownerId, universeId);
  return GetAutonomySettingsResponse.parse({
    universeId,
    globalKillSwitchEngaged: controls.ownerKillSwitchEngaged,
    universeAutonomyPaused: (snapshot.state as { settings?: { autonomyPaused?: boolean } }).settings?.autonomyPaused === true,
    liveExecutionEnabled: isAutonomyLiveExecutionEnabled() && isAutonomyOwnerAuthorized(ownerId),
    characters: characters.map((character) => {
      const control = controls.characters.get(character.id) ?? DEFAULT_CHARACTER_CONTROL;
      return {
        characterId: character.id,
        displayName: character.name,
        username: character.handle,
        enabled: control.enabled,
        dmEnabled: control.dmEnabled,
        dmFrequency: control.dmFrequency ?? "sometimes",
        dmMediaPreference: control.dmMediaPreference ?? "text",
        dmInstructions: control.dmInstructions ?? "",
        // Legacy values can exceed current response-schema limits. Normalize
        // only the read projection; never overwrite stored owner preferences.
        maxActionsPerDay: Math.max(1, Math.min(4, control.maxActionsPerDay)),
        minCooldownMinutes: Math.max(60, Math.min(1440, control.minCooldownMinutes)),
      };
    }),
  });
}

// The existing frontend polls this endpoint; keep it read-only and scoped.
router.get("/autonomy/typing",requireAuth,async(req,res):Promise<void>=>{
 res.setHeader("Cache-Control","private, no-store");
 const {universeId,characterId,identityId}=req.query;
 if(typeof universeId!=="string"||typeof characterId!=="string"||typeof identityId!=="string"||[universeId,characterId,identityId].some(v=>!v||v.length>120)){res.status(400).json({error:"INVALID_TYPING_SCOPE"});return;}
 try{
  const ownerId=req.userId!,scope={ownerId,universeId,characterId};
  // Only project identity and an active receipt; do not deserialize the universe
  // every two seconds or query Kindroid while the conversation is idle.
  const row=await db.execute(sql`SELECT u.state->>'primaryCharacterId' AS primary_id,
    EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'characters') c WHERE c->>'id'=${characterId} AND COALESCE(c->>'archived','false')<>'true') AS visible,
    (SELECT target_id FROM echo_ai_autonomy_runs WHERE owner_id=u.owner_id AND universe_id=u.universe_id AND character_id=${characterId} AND status='bridge_payload' ORDER BY created_at ASC LIMIT 1) AS pending_id,
    (SELECT kin_id FROM echo_kindroid_character_links WHERE owner_id=u.owner_id AND universe_id=u.universe_id AND character_id=${characterId} AND enabled=true LIMIT 1) AS kin_id
    FROM echo_universes u WHERE u.owner_id=${ownerId} AND u.universe_id=${universeId} AND u.archived_at IS NULL AND u.deleted_at IS NULL LIMIT 1`);
  const v=row.rows[0];
  if(!v||v.primary_id!==identityId||v.visible!==true){res.json({typing:false});return;}
  if(!orderedBridgeScopeMatches(scope)){res.json({typing:isAutonomyDmTyping(ownerId,universeId,characterId)});return;}
  if(typeof v.pending_id!=="string"||typeof v.kin_id!=="string"){res.json({typing:false});return;}
  const job=await db.execute(sql`SELECT prompt FROM echo_bridge_dm_outbox WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND message_id=${v.pending_id}`);
  const status=isNativeBridgePayload(job.rows[0]?.prompt)?await nativeBridgeJobStatus(scope,v.pending_id,v.kin_id):await readBridgeResult(scope,v.kin_id,v.pending_id);
  res.json({typing:status?.status==="started",phase:status?.status==="queued"?"queued":status?.status==="started"?"generating":status?.status==="done"?"saving":status?.status==="uncertain"?"uncertain":"unknown"});
 }catch{res.status(503).json({error:"TYPING_UNAVAILABLE"});}
});

// Owner-scoped recent Kindroid DM failure, never exposes provider secrets or other users' runs.
router.get("/autonomy/dm-error", requireAuth, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.userId !== "user_3LeoBfUicTthDVixNbkPlqXFkdZ") {
    res.json({ error: null }); return;
  }
  try {
    const universeId = requestedUniverseId(req.query.universeId);
    const characterId = req.query.characterId;
    if (typeof characterId !== "string" || !characterId || characterId.length > 120) {
      res.status(400).json({ error: "INVALID_CHARACTER_ID" }); return;
    }
    const snapshot = await readUniverse(req.userId!, universeId);
    const parsed = SaveUniverseBody.safeParse({ state: snapshot.state, expectedRevision: snapshot.revision });
    if (!parsed.success || !parsed.data.state.characters.some(c => c.id === characterId && !c.archived)) {
      res.status(404).json({ error: "CHARACTER_NOT_FOUND" }); return;
    }
    const [run] = await db.select({
      status: echoAutonomyRunsTable.status,
      situation: echoAutonomyRunsTable.situation,
      code: echoAutonomyRunsTable.lastErrorCode,
      createdAt: echoAutonomyRunsTable.createdAt,
    }).from(echoAutonomyRunsTable).where(and(
      eq(echoAutonomyRunsTable.ownerId, req.userId!),
      eq(echoAutonomyRunsTable.universeId, universeId),
      eq(echoAutonomyRunsTable.characterId, characterId),
      gte(echoAutonomyRunsTable.createdAt, new Date(Date.now() - 15 * 60_000)),
    )).orderBy(desc(echoAutonomyRunsTable.createdAt)).limit(1);
    const allowed = new Set(["KINDROID_TIMEOUT_RETRY_MANUALLY","KINDROID_CONNECTION_RETRY_MANUALLY",
      "KINDROID_REQUEST_FAILED_RETRY_MANUALLY","KINDROID_RATE_LIMITED","KINDROID_GENERATION_FAILED","KINDROID_MESSAGE_TOO_LONG","BRIDGE_DELIVERY_UNCONFIRMED","BRIDGE_INVALID_RESPONSE","BRIDGE_SCOPE_OR_CONFIG_INVALID","BRIDGE_CONTEXT_TOO_LONG","BRIDGE_DM_ALREADY_RESERVED"]);
    // An old failure must never be shown as the status of a newer DM.
    const latestThreadMessage = parsed.data.state.messages
      .filter(m => m.senderId === characterId || m.recipientId === characterId)
      .sort((a,b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    const runAt = run ? new Date(run.createdAt).getTime() : 0;
    const latestAt = latestThreadMessage ? new Date(latestThreadMessage.createdAt).getTime() : 0;
    const stale = latestAt > runAt;
    res.json({ error: !stale && run && (run.status === "provider_failed" || run.status === "live_failed" || run.status === "stale_failed") &&
      run.code && allowed.has(run.code) ? { code: run.code, at: run.createdAt } : null });
  } catch {
    res.status(503).json({ error: "DM_STATUS_UNAVAILABLE" });
  }
});

// Manual, owner-only retry of the SAME persisted incoming DM; no new user message.
// Read-only recovery probe: never sends a message to Kindroid or alters ECHO.
router.get("/autonomy/kindroid-pending-reply", requireAuth, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const ownerId = req.userId!;
  const universeId = typeof req.query.universeId === "string" ? req.query.universeId : "";
  const characterId = typeof req.query.characterId === "string" ? req.query.characterId : "";
  if (!universeId || !characterId || universeId.length > 120 || characterId.length > 120) {
    res.status(400).json({ error: "INVALID_RECOVERY_TARGET" }); return;
  }
  try {
    const snapshot = await readUniverse(ownerId, universeId);
    const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
    if (!parsed.success) { res.status(404).json({ error: "UNIVERSE_NOT_FOUND" }); return; }
    const link = await db.execute(sql`SELECT kin_id FROM echo_kindroid_character_links
      WHERE owner_id = ${ownerId} AND universe_id = ${universeId}
      AND character_id = ${characterId} AND enabled = true LIMIT 1`);
    const kinId = link.rows[0]?.kin_id;
    if (typeof kinId !== "string") { res.status(404).json({ error: "KINDROID_LINK_MISSING" }); return; }
    const thread = parsed.data.messages.filter(m => m.senderId === characterId || m.recipientId === characterId)
      .sort((a,b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const latest = thread[0];
    if (!latest || latest.recipientId !== characterId) { res.json({ status: "no_pending_dm" }); return; }
    if(await hasBridgeDmReceipt(ownerId,universeId,characterId,latest.id)){res.json({status:"bridge_pending",messageId:latest.id});return;}
    const key = process.env.ECHO_KINDROID_API_KEY;
    if (!key) { res.status(503).json({ error: "KINDROID_KEY_MISSING" }); return; }
    let cursor: number | undefined = Math.floor(new Date(latest.createdAt).getTime() / 1000) - 300;
    let lastMessages: Array<{sender?:string;sender_type?:string;timestamp?:number;message?:string}> = [];
    for (let page = 0; page < 10; page++) {
      const url = new URL("https://api.kindroid.ai/v1/get-chat-messages");
      url.searchParams.set("ai_id", kinId);
      url.searchParams.set("limit", "100");
      if (cursor !== undefined) url.searchParams.set("start_after_timestamp", String(cursor));
      if (!await claimKindroidHistoryRead()) { res.status(429).json({ error: "KINDROID_HISTORY_RATE_LIMITED" }); return; }
      const response = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20000) });
      if (response.status === 429) await backoffKindroidHistory(response);
      if (!response.ok) { res.status(502).json({ error: "KINDROID_HISTORY_UNAVAILABLE", upstreamStatus: response.status }); return; }
      const data = await response.json() as {messages?: typeof lastMessages; pagination?:{hasMore?:boolean;lastTimestamp?:number}};
      if (!Array.isArray(data.messages)) { res.status(502).json({ error: "KINDROID_HISTORY_INVALID" }); return; }
      lastMessages = [...lastMessages.slice(-1), ...data.messages].slice(-3);
      if (!data.pagination?.hasMore) break;
      if (typeof data.pagination.lastTimestamp !== "number" || data.pagination.lastTimestamp === cursor) {
        res.status(502).json({ error: "KINDROID_HISTORY_PAGINATION_FAILED" }); return;
      }
      cursor = data.pagination.lastTimestamp;
      if (page === 9) { res.status(409).json({ error: "KINDROID_HISTORY_TOO_LONG" }); return; }
    }
    // Never return private text; only indicate whether the provider has a recent reply.
    const last = lastMessages.at(-1);
    const previous = lastMessages.at(-2);
    const lastIsAi = !!last && (last.sender_type?.toLowerCase() === "ai" || last.sender?.toLowerCase() === "ai" || last.sender === kinId);
    const previousIsUser = !!previous && (previous.sender_type?.toLowerCase() === "user" || previous.sender_type?.toLowerCase() === "human" || previous.sender?.toLowerCase() === "user" || previous.sender?.toLowerCase() === "human");
    const matchesEchoContext = !!latest.text.trim() && previous?.message?.trim() === latest.text.trim();
    // Return only structural diagnostics, never conversation text or provider credentials.
    res.json({ status: lastIsAi && previousIsUser && matchesEchoContext ? "reply_found_in_kindroid" : "not_verified",
      pendingMessageId: latest.id, providerReplyPresent: lastIsAi, contextMatches: matchesEchoContext,
      diagnostics: {
        messageCountOnLastPage: lastMessages.length,
        lastSenderField: typeof last?.sender === "string" ? (last.sender === kinId ? "linked_kin" : last.sender.slice(0, 32)) : null,
        lastSenderType: typeof last?.sender_type === "string" ? last.sender_type.slice(0, 32) : null,
        previousSenderType: typeof previous?.sender_type === "string" ? previous.sender_type.slice(0, 32) : null,
        previousSenderField: typeof previous?.sender === "string" ? (previous.sender === kinId ? "linked_kin" : previous.sender.slice(0, 32)) : null,
        lastKeys: last ? Object.keys(last).slice(0, 20) : [],
        previousKeys: previous ? Object.keys(previous).slice(0, 20) : [],
        previousHasEchoContext: !!previous?.message?.includes("[ECHO PRIVATE THREAD"),
      } });
  } catch (error) {
    req.log.warn({ code: error instanceof Error ? error.name : "UNKNOWN" }, "Kindroid history recovery probe failed");
    res.status(502).json({ error: "KINDROID_HISTORY_CHECK_FAILED" });
  }
});

// Recover an already-generated Kindroid answer. Never calls send-message.
router.post("/autonomy/recover-kindroid-reply", requireAuth, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const body = req.body as Record<string, unknown> | null;
  if (!body || typeof body.universeId !== "string" || typeof body.characterId !== "string" ||
      typeof body.messageId !== "string" || Object.keys(body).sort().join("|") !== "characterId|messageId|universeId" ||
      [body.universeId, body.characterId, body.messageId].some(v => (v as string).length < 1 || (v as string).length > 120)) {
    res.status(400).json({ error: "INVALID_RECOVERY_INPUT" }); return;
  }
  const ownerId = req.userId!;
  const universeId = body.universeId as string;
  const characterId = body.characterId as string;
  const messageId = body.messageId as string;
  try {
    const snapshot = await readUniverse(ownerId, universeId);
    const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
    if (!parsed.success) { res.status(404).json({ error: "UNIVERSE_NOT_FOUND" }); return; }
    const incoming = parsed.data.messages.find(m => m.id === messageId && m.recipientId === characterId);
    if (!incoming || incoming.senderId !== parsed.data.primaryCharacterId) { res.status(409).json({ error: "RECOVERY_MESSAGE_MISMATCH" }); return; }
    if(orderedBridgeTurnMatches({ownerId,universeId,characterId},incoming.createdAt)||await hasBridgeDmReceipt(ownerId,universeId,characterId,messageId)){const status=await recoverBridgeDm(ownerId,universeId,characterId,messageId);res.status(status==="recovered"?200:409).json({status,...(status==="recovered"?{}:{error:"BRIDGE_"+status.toUpperCase()})});return;}
    const thread = parsed.data.messages.filter(m => m.threadId === incoming.threadId);
    const latest = [...thread].sort((a,b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    if (latest?.id !== messageId) { res.status(409).json({ error: "DM_ALREADY_ADVANCED" }); return; }
    const link = await db.execute(sql`SELECT kin_id FROM echo_kindroid_character_links
      WHERE owner_id = ${ownerId} AND universe_id = ${universeId}
      AND character_id = ${characterId} AND enabled = true LIMIT 1`);
    const kinId = link.rows[0]?.kin_id;
    const key = process.env.ECHO_KINDROID_API_KEY;
    if (typeof kinId !== "string" || !key) { res.status(503).json({ error: "KINDROID_RECOVERY_UNAVAILABLE" }); return; }
    type HistoryMessage = {id?: string | number; sender?: string; sender_type?: string; message?: string; timestamp?: number};
    let cursor: number | undefined = Math.floor(new Date(incoming.createdAt).getTime() / 1000) - 300;
    let messages: HistoryMessage[] = [];
    let finished = false;
    for (let page = 0; page < 10; page++) {
      const url = new URL("https://api.kindroid.ai/v1/get-chat-messages");
      url.searchParams.set("ai_id", kinId);
      url.searchParams.set("limit", "100");
      if (cursor !== undefined) url.searchParams.set("start_after_timestamp", String(cursor));
      if (!await claimKindroidHistoryRead()) { res.status(429).json({ error: "KINDROID_HISTORY_RATE_LIMITED" }); return; }
      const response = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20000) });
      if (response.status === 429) await backoffKindroidHistory(response);
      if (!response.ok) { req.log.warn({ upstreamStatus: response.status, page }, "Kindroid recovery history request failed"); res.status(response.status === 429 ? 429 : 502).json({ error: response.status === 429 ? "KINDROID_RATE_LIMITED" : "KINDROID_HISTORY_UNAVAILABLE", upstreamStatus: response.status }); return; }
      const data = await response.json() as {messages?: HistoryMessage[]; pagination?: {hasMore?: boolean;lastTimestamp?: number}};
      if (!Array.isArray(data.messages)) { res.status(502).json({ error: "KINDROID_HISTORY_INVALID" }); return; }
      messages = [...messages.slice(-1), ...data.messages].slice(-3);
      if (!data.pagination?.hasMore) { finished = true; break; }
      if (typeof data.pagination.lastTimestamp !== "number" || data.pagination.lastTimestamp === cursor) {
        res.status(409).json({ error: "KINDROID_HISTORY_PAGINATION_FAILED" }); return;
      }
      cursor = data.pagination.lastTimestamp;
    }
    if (!finished) { res.status(409).json({ error: "KINDROID_HISTORY_TOO_LONG" }); return; }
    const last = messages.at(-1);
    const previous = messages.at(-2);
    const lastIsAi = last?.sender?.toLowerCase() === "ai" || last?.sender_type?.toLowerCase() === "ai" || last?.sender === kinId;
    const previousIsUser = previous?.sender?.toLowerCase() === "user" || previous?.sender_type?.toLowerCase() === "user";
    const matchingContext = previous?.message?.trim() === incoming.text.trim();
    const answer = last?.message?.trim();
    if (!lastIsAi || !previousIsUser || !matchingContext || !answer || answer.length > 30000) {
      res.status(409).json({ error: "KINDROID_REPLY_NOT_VERIFIED" }); return;
    }
    const recovered = {
      id: `kindroid_recovered_${String(last?.id ?? last?.timestamp ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60)}_${messageId}`,
      threadId: incoming.threadId, senderId: characterId, recipientId: incoming.senderId,
      text: answer, createdAt: new Date().toISOString(), storyId: null, postId: null,
      readBy: [characterId], origin: "autonomy" as const,
    };
    if (!last?.id && !last?.timestamp) { res.status(409).json({ error: "KINDROID_REPLY_MISSING_ID" }); return; }
    const candidate = { ...parsed.data, messages: [...parsed.data.messages, recovered] };
    if (!SaveUniverseBody.shape.state.safeParse(candidate).success) {
      res.status(409).json({ error: "RECOVERED_MESSAGE_INVALID" }); return;
    }
    const saved = await writeUniverse(ownerId, candidate, snapshot.revision, universeId);
    if (!saved) { res.status(409).json({ error: "RECOVERY_REVISION_CONFLICT" }); return; }
    res.json({ status: "recovered", messageId: recovered.id });
  } catch (error) {
    req.log.warn({ errorType: error instanceof Error ? error.name : "unknown" }, "Kindroid reply recovery failed");
    res.status(502).json({ error: "KINDROID_RECOVERY_FAILED" });
  }
});

router.post("/autonomy/retry-dm-reply", requireAuth, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  const body = req.body as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Object.keys(body).sort().join("|") !== "characterId|messageId|universeId" ||
      ![body.characterId, body.messageId, body.universeId].every(v => typeof v === "string" && v.length > 0 && v.length <= 120)) {
    res.status(400).json({ error: "INVALID_DM_RETRY_INPUT" }); return;
  }
  const ownerId = req.userId!;
  const universeId = body.universeId as string;
  const characterId = body.characterId as string;
  const messageId = body.messageId as string;
  try {
    const snapshot = await readUniverse(ownerId, universeId);
    const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
    if (!parsed.success) { res.status(404).json({ error: "UNIVERSE_NOT_FOUND" }); return; }
    const incoming = parsed.data.messages.find(m => m.id === messageId && m.recipientId === characterId);
    if (!incoming) { res.status(404).json({ error: "INCOMING_DM_NOT_FOUND" }); return; }
    const thread = parsed.data.messages.filter(m => m.threadId === incoming.threadId);
    const latest = [...thread].sort((a,b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    if (!latest || latest.id !== messageId || latest.senderId !== incoming.senderId) {
      res.status(409).json({ error: "DM_ALREADY_ADVANCED" }); return;
    }
    const link = await db.execute(sql`SELECT 1 FROM echo_kindroid_character_links
      WHERE owner_id = ${ownerId} AND universe_id = ${universeId}
      AND character_id = ${characterId} AND enabled = true LIMIT 1`);
    if (!link.rows.length) { res.status(409).json({ error: "KINDROID_NOT_CONNECTED" }); return; }
    // The runtime re-checks the thread after its debounce and uses a stable
    // recovery-specific idempotency key. A repeated click cannot create a second turn.
    await triggerImmediateDmReply(ownerId, universeId, characterId, messageId, true);
    // The runtime schedules an asynchronous attempt; it does not return
    // a synchronous execution outcome or guarantee a delivered reply.
    res.json({ status: "queued", messageId });
  } catch (error) {
    req.log.warn({ code: error instanceof Error ? error.name : "UNKNOWN" }, "Manual DM recovery failed");
    res.status(502).json({ error: "DM_RETRY_FAILED" });
  }
});

// Separate direct and story reply controls; both are owner/universe scoped.
for(const lane of ["direct","story"] as const){
 router.get(`/autonomy/${lane}-permissions`,requireAuth,async(req,res):Promise<void>=>{
  try{
   const universeId=requestedUniverseId(req.query.universeId);
   const snapshot=await readUniverse(req.userId!,universeId);
   if(!snapshot.state){res.status(404).json({error:"UNIVERSE_NOT_FOUND"});return;}
   const controls=await readOwnerControls(req.userId!,universeId);
   const characters=(snapshot.state as {characters?:Array<{id?:string;archived?:boolean}>}).characters??[];
   res.json({universeId,characters:characters.filter(c=>typeof c.id==="string"&&!c.archived).map(c=>{
    const control=controls.characters.get(c.id!)??DEFAULT_CHARACTER_CONTROL;
    return {characterId:c.id,enabled:lane==="direct"?control.directReplyEnabled:control.storyReplyEnabled};
   })});
  }catch{res.status(500).json({error:"REPLY_PERMISSIONS_FAILED"});}
 });
 router.put(`/autonomy/${lane}-permissions`,requireAuth,async(req,res):Promise<void>=>{
  try{
   const {universeId:requestedId,characterId,enabled}=req.body??{};
   const universeId=requestedUniverseId(requestedId);
   if(typeof characterId!=="string"||!characterId||characterId.length>120||typeof enabled!=="boolean"){res.status(400).json({error:"INVALID_REPLY_PERMISSION"});return;}
   const snapshot=await readUniverse(req.userId!,universeId);
   const state=snapshot.state as {characters?:Array<{id?:string;archived?:boolean}>;primaryCharacterId?:string}|null;
   if(characterId===state?.primaryCharacterId||!state?.characters?.some(c=>c.id===characterId&&!c.archived)){res.status(404).json({error:"CHARACTER_NOT_FOUND"});return;}
   await updateCharacterControl(req.userId!,characterId,enabled,universeId,lane);
   res.json({universeId,characterId,enabled});
  }catch{res.status(500).json({error:"REPLY_PERMISSION_UPDATE_FAILED"});}
 });
}

// Separate endpoint keeps the existing generated client contract compatible.
router.get("/autonomy/social-permissions", requireAuth, async (req, res): Promise<void> => {
  try {
    const universeId = requestedUniverseId(req.query.universeId);
    const snapshot = await readUniverse(req.userId!, universeId);
    if (!snapshot.state) { res.status(404).json({ error: "UNIVERSE_NOT_FOUND" }); return; }
    const state = snapshot.state as { characters?: Array<{ id: string; archived?: boolean }>; primaryCharacterId?: string };
    const controls = await readOwnerControls(req.userId!, universeId);
    res.json({ universeId, characters: (state.characters ?? []).filter(c => !c.archived && c.id !== state.primaryCharacterId).map(c => ({
      characterId: c.id, permissions: resolveSocialPermissions(controls.characters.get(c.id)?.socialPermissions),
    })) });
  } catch (error) {
    const safe = error instanceof EngineError ? error : new EngineError("SOCIAL_PERMISSIONS_FAILED", 500);
    res.status(safe.status).json({ error: safe.code });
  }
});
router.put("/autonomy/social-permissions", requireAuth, async (req, res): Promise<void> => {
  try {
    const ownerId = req.userId!;
    const { universeId: requestedId, characterId, permissions } = req.body ?? {};
    const universeId = requestedUniverseId(requestedId);
    if (typeof characterId !== "string" || !characterId || characterId.length > 120 ||
        !permissions || typeof permissions !== "object" || Array.isArray(permissions) ||
        Object.keys(permissions).length !== SOCIAL_PERMISSION_KEYS.length ||
        !SOCIAL_PERMISSION_KEYS.every(key => typeof permissions[key] === "boolean")) {
      res.status(400).json({ error: "INVALID_SOCIAL_PERMISSIONS" }); return;
    }
    if (!isAutonomyOwnerAuthorized(ownerId)) { res.status(403).json({ error: "AUTONOMY_OWNER_NOT_AUTHORIZED" }); return; }
    const snapshot = await readUniverse(ownerId, universeId);
    const state = snapshot.state as { characters?: Array<{ id: string; archived?: boolean }>; primaryCharacterId?: string } | null;
    if (!state || characterId === state.primaryCharacterId || !state.characters?.some(c => c.id === characterId && !c.archived)) {
      res.status(404).json({ error: "CHARACTER_NOT_FOUND" }); return;
    }
    const sanitized: SocialPermissions = resolveSocialPermissions(permissions);
    await updateSocialPermissions(ownerId, characterId, universeId, sanitized);
    res.json({ universeId, characterId, permissions: sanitized });
  } catch (error) {
    const safe = error instanceof EngineError ? error : new EngineError("SOCIAL_PERMISSIONS_UPDATE_FAILED", 500);
    res.status(safe.status).json({ error: safe.code });
  }
});

router.get("/autonomy/settings", requireAuth, async (req, res): Promise<void> => {
  try {
    const universeId = requestedUniverseId(req.query.universeId);
    res.json(await ownerSettings(req.userId!, universeId));
  } catch (error) {
    const safe = error instanceof EngineError ? error : new EngineError("AUTONOMY_SETTINGS_FAILED", 500);
    req.log.error({ code: safe.code, cause: error instanceof Error ? error.message : String(error) }, "Autonomy settings GET failed");
    res.status(safe.status).json({ error: safe.code });
  }
});

router.put("/autonomy/settings", requireAuth, async (req, res): Promise<void> => {
  const parsed = UpdateAutonomySettingsBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "INVALID_AUTONOMY_SETTINGS" }); return; }
  const ownerId = req.userId!;
  const update = parsed.data;
  try {
    const universeId = update.universeId ?? "primary";
    const snapshot = await readUniverse(ownerId, universeId);
    if (!snapshot.state) { res.status(404).json({ error: "UNIVERSE_NOT_FOUND" }); return; }
    if ("universeAutonomyPaused" in update) {
      // Atomic JSONB patch: no revision churn, and no overwrite of concurrent
      // DM/story updates. The world state save path preserves this server flag.
      await db.execute(sql`UPDATE echo_universes
        SET state = jsonb_set(state::jsonb, '{settings}',
          COALESCE(state::jsonb->'settings', '{}'::jsonb)
          || jsonb_build_object('autonomyPaused', ${update.universeAutonomyPaused}), true)
        WHERE owner_id = ${ownerId} AND universe_id = ${universeId}
          AND archived_at IS NULL AND deleted_at IS NULL`);
    } else if ("globalKillSwitchEngaged" in update) {
      await updateOwnerKillSwitch(ownerId, update.globalKillSwitchEngaged);
    } else if ("characterId" in update) {
      // Permission edits must not depend on unrelated legacy universe fields.
      const rawCharacters = (snapshot.state as { characters?: unknown }).characters;
      const account = Array.isArray(rawCharacters)
        ? rawCharacters.find((value): value is { id: string; archived?: boolean } =>
            value !== null && typeof value === "object" &&
            typeof value.id === "string" && value.id === update.characterId)
        : undefined;
      if (!account || (account.archived && ("enabled" in update ? update.enabled : true))) {
        res.status(404).json({ error: "CHARACTER_NOT_FOUND_OR_ARCHIVED" }); return;
      }
      if ("enabled" in update && update.enabled && !isAutonomyOwnerAuthorized(ownerId)) {
        res.status(403).json({ error: "AUTONOMY_OWNER_NOT_AUTHORIZED" }); return;
      }
      if ("dmPreferences" in update) {
        await updateDmPreferences(ownerId, account.id, universeId, update.dmPreferences);
      } else {
        await updateCharacterControl(ownerId, account.id, update.enabled, universeId, update.lane ?? "social");
      }
    }
    res.json(await ownerSettings(ownerId, universeId));
  } catch (error) {
    const safe = error instanceof EngineError ? error : new EngineError("AUTONOMY_SETTINGS_UPDATE_FAILED", 500);
    res.status(safe.status).json({ error: safe.code });
  }
});

router.post("/autonomy/dry-run", requireAuth, async (req, res): Promise<void> => {
  const parsed = RunAutonomyDryRunBody.strict().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "INVALID_AUTONOMY_DRY_RUN_INPUT" }); return; }
  const ownerId = req.userId!;
  const now = Date.now();
  const retryAt = ownerGates.get(ownerId) ?? 0;
  if (retryAt > now) {
    res.setHeader("Retry-After", String(Math.ceil((retryAt - now) / 1000)));
    res.status(429).json({ error: "AUTONOMY_DRY_RUN_BUSY" }); return;
  }
  ownerGates.set(ownerId, now + 5000);
  try {
    const report = await runAutonomyDryRun(ownerId, parsed.data, {
      repository, provider: new MeteredTextProvider(ownerId, "autonomy", provider),
    });
    res.json(report);
  } catch (error) {
    const safe = error instanceof EngineError ? error : new EngineError("AUTONOMY_DRY_RUN_FAILED", 502);
    req.log.warn({ code: safe.code, status: safe.status, cause: error instanceof Error ? error.message : String(error) }, "Text autonomy dry run failed");
    if (safe.retryAfterMs) res.setHeader("Retry-After", String(Math.ceil(safe.retryAfterMs / 1000)));
    res.status(safe.status).json({ error: safe.code, socialActionsExecuted: false });
  } finally {
    ownerGates.set(ownerId, Date.now() + 5000);
  }
});

/*
 * Deliberate, non-persisting provider validation for disposable Clerk test users.
 * This endpoint is not registered in production and never calls the live executor.
 */
if (testPreviewRouteEnabled) {
  router.post("/autonomy/test-preview", requireAuth, async (req, res): Promise<void> => {
    const ownerId = req.userId!;
    const body = req.body as Record<string, unknown> | null;
    const allowedKeys = ["characterId", "idempotencyKey", "situation", "targetId"];
    if (!body || typeof body !== "object" ||
      Object.keys(body).sort().join("|") !== allowedKeys.sort().join("|") ||
      typeof body.characterId !== "string" ||
      typeof body.targetId !== "string" ||
      typeof body.idempotencyKey !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.idempotencyKey) ||
      typeof body.situation !== "string" ||
      !testPreviewSituations.has(body.situation)) {
      res.status(400).json({ mode: "test_preview", executed: false, socialActionsExecuted: false, error: "INVALID_TEST_PREVIEW_INPUT" });
      return;
    }

    try {
      const user = await clerkClient.users.getUser(ownerId);
      const isDisposableTestOwner =
        user.publicMetadata?.echoAutonomyPreviewTest === true &&
        user.emailAddresses.some((email) => /^echo_[^@]+\+clerk_test@example\.com$/i.test(email.emailAddress));
      if (!isDisposableTestOwner) {
        res.status(404).json({ mode: "test_preview", executed: false, socialActionsExecuted: false, error: "TEST_OWNER_NOT_FOUND" });
        return;
      }
    } catch {
      res.status(404).json({ mode: "test_preview", executed: false, socialActionsExecuted: false, error: "TEST_OWNER_NOT_FOUND" });
      return;
    }

    const previousUse = testPreviewOwnersUsed.get(ownerId);
    if (isAutonomyLiveExecutionEnabled() || (previousUse !== undefined && Date.now() - previousUse < 30 * 60_000)) {
      res.status(409).json({
        mode: "test_preview", executed: false, liveExecutionEnabled: false, socialActionsExecuted: false,
        error: previousUse !== undefined ? "TEST_OWNER_PREVIEW_ALREADY_USED" : "LIVE_EXECUTION_MUST_REMAIN_DISABLED",
      });
      return;
    }

    const controls = await readOwnerControls(ownerId);
    const characterControl = controls.characters.get(body.characterId as string) ?? DEFAULT_CHARACTER_CONTROL;
    if (!controls.globalKillSwitchEngaged || characterControl.enabled) {
      res.status(403).json({
        mode: "test_preview", executed: false, liveExecutionEnabled: false, socialActionsExecuted: false,
        error: "TEST_PREVIEW_REQUIRES_KILL_SWITCH_AND_OPT_IN_OFF",
      });
      return;
    }

    const snapshot = await readUniverse(ownerId);
    if (!snapshot.state) {
      res.status(404).json({ mode: "test_preview", executed: false, liveExecutionEnabled: false, socialActionsExecuted: false, error: "UNIVERSE_NOT_FOUND" });
      return;
    }
    const stored = SaveUniverseBody.safeParse({ state: snapshot.state, expectedRevision: snapshot.revision });
    if (!stored.success) {
      res.status(422).json({ mode: "test_preview", executed: false, liveExecutionEnabled: false, socialActionsExecuted: false, error: "INVALID_STORED_UNIVERSE" });
      return;
    }

    const character = stored.data.state.characters.find((item) => item.id === body.characterId && !item.archived);
    if (!character) {
      res.status(404).json({ mode: "test_preview", executed: false, liveExecutionEnabled: false, socialActionsExecuted: false, error: "CHARACTER_NOT_FOUND" });
      return;
    }
    const situation = body.situation as "like_post" | "like_comment" | "story_reaction" | "dm_reaction";
    const targetId = body.targetId as string;
    const decisionInput: Record<string, string> = { characterId: character.id, situation };
    if (situation === "like_post") decisionInput.postId = targetId;
    if (situation === "like_comment") {
      const comment = stored.data.state.comments.find((item) => item.id === targetId);
      if (!comment) {
        res.status(404).json({ mode: "test_preview", executed: false, liveExecutionEnabled: false, socialActionsExecuted: false, error: "TEST_TARGET_NOT_FOUND" });
        return;
      }
      decisionInput.postId = comment.postId;
      decisionInput.commentId = targetId;
    }
    if (situation === "story_reaction") decisionInput.storyId = targetId;
    if (situation === "dm_reaction") decisionInput.messageId = targetId;

    testPreviewOwnersUsed.set(ownerId, Date.now());
    try {
      const preview = await previewForOwner(ownerId, decisionInput as unknown as CharacterDecisionInput, {
        read: readUniverse,
        provider,
        vision: (id, state, input) => visionService.loadContext(id, state, input),
      });
      const attempts = preview.attempts;
      const freeOnly = preview.model.endsWith(":free") &&
        preview.provider.toLowerCase().includes("openrouter") &&
        attempts.length > 0 &&
        attempts.every((attempt) => attempt.model.endsWith(":free")) &&
        (preview.usage.cost == null || preview.usage.cost <= 0);
      if (!freeOnly) {
        res.status(502).json({
          mode: "test_preview", executed: false, liveExecutionEnabled: false, socialActionsExecuted: false,
          providerCalled: attempts.length > 0, validatorAccepted: false, error: "FREE_ONLY_PROVIDER_GUARD_FAILED",
          attempts: attempts.map((attempt) => ({
            model: attempt.model, outcome: attempt.outcome, code: attempt.code, usage: attempt.usage,
          })),
        });
        return;
      }
      res.json({
        mode: "test_preview",
        executed: false,
        liveExecutionEnabled: false,
        socialActionsExecuted: false,
        providerCalled: true,
        validatorAccepted: true,
        targetId: preview.targetId,
        preview,
      });
    } catch (error) {
      const safe = error instanceof EngineError ? error : new EngineError("TEST_PREVIEW_FAILED", 502);
      const attempts = safeProviderAttempts(error);
      const validatorCodes = new Set([
        "INVALID_MODEL_JSON", "INVALID_MODEL_DECISION", "UNSAFE_OR_INCONSISTENT_DECISION",
      ]);
      const validatorAccepted = attempts.some((attempt) => validatorCodes.has(attempt.code ?? "")) ? false : null;
      res.status(safe.status).json({
        mode: "test_preview",
        executed: false,
        liveExecutionEnabled: false,
        socialActionsExecuted: false,
        providerCalled: attempts.length > 0,
        validatorAccepted,
        error: safe.code,
        attempts,
      });
    }
  });

  router.post("/autonomy/test-live-one-shot", requireAuth, async (req, res): Promise<void> => {
    const ownerId = req.userId!;
    const body = req.body as Record<string, unknown> | null;
    const allowedKeys = ["characterId", "idempotencyKey", "situation", "targetId"];
    if (!body || typeof body !== "object" ||
      Object.keys(body).sort().join("|") !== allowedKeys.sort().join("|") ||
      body.characterId !== "mar" ||
      body.situation !== "like_comment" ||
      typeof body.targetId !== "string" ||
      typeof body.idempotencyKey !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.idempotencyKey)) {
      res.status(400).json({ status: "blocked", error: "INVALID_ONE_SHOT_TEST_INPUT", executed: false, socialActionsExecuted: false });
      return;
    }
    if (testLiveOwnersUsed.has(ownerId)) {
      res.status(409).json({ status: "blocked", error: "TEST_OWNER_LIVE_ATTEMPT_ALREADY_USED", executed: false, socialActionsExecuted: false });
      return;
    }
    try {
      const user = await clerkClient.users.getUser(ownerId);
      if (user.publicMetadata?.echoAutonomyPreviewTest !== true ||
        !user.emailAddresses.some((email) => /^echo_[^@]+\+clerk_test@example\.com$/i.test(email.emailAddress))) {
        res.status(404).json({ status: "blocked", error: "TEST_OWNER_NOT_FOUND", executed: false, socialActionsExecuted: false });
        return;
      }
    } catch {
      res.status(404).json({ status: "blocked", error: "TEST_OWNER_NOT_FOUND", executed: false, socialActionsExecuted: false });
      return;
    }
    if (isAutonomyLiveExecutionEnabled()) {
      res.status(409).json({ status: "blocked", error: "GLOBAL_LIVE_GATE_MUST_START_OFF", executed: false, socialActionsExecuted: false });
      return;
    }

    const controls = await readOwnerControls(ownerId);
    const characterControl = controls.characters.get("mar") ?? DEFAULT_CHARACTER_CONTROL;
    if (!controls.globalKillSwitchEngaged || characterControl.enabled) {
      res.status(403).json({ status: "blocked", error: "TEST_CONTROLS_MUST_START_SAFE", executed: false, socialActionsExecuted: false });
      return;
    }
    const snapshot = await readUniverse(ownerId);
    if (!snapshot.state) {
      res.status(404).json({ status: "blocked", error: "UNIVERSE_NOT_FOUND", executed: false, socialActionsExecuted: false });
      return;
    }
    const stored = SaveUniverseBody.safeParse({ state: snapshot.state, expectedRevision: snapshot.revision });
    if (!stored.success) {
      res.status(422).json({ status: "blocked", error: "INVALID_STORED_UNIVERSE", executed: false, socialActionsExecuted: false });
      return;
    }
    const comment = stored.data.state.comments.find((item) => item.id === body.targetId);
    if (!comment) {
      res.status(404).json({ status: "blocked", error: "TEST_TARGET_NOT_FOUND", executed: false, socialActionsExecuted: false });
      return;
    }

    const idempotencyKey = body.idempotencyKey;
    const testInput = {
      characterId: "mar",
      situation: "like_comment" as const,
      commentId: comment.id,
      postId: comment.postId,
    };
    testLiveOwnersUsed.add(ownerId);
    let preview: Awaited<ReturnType<typeof previewForOwner>>;
    try {
      preview = await previewForOwner(ownerId, testInput, {
        read: readUniverse,
        provider,
        vision: (id, state, input) => visionService.loadContext(id, state, input),
      });
    } catch (error) {
      const safe = error instanceof EngineError ? error : new EngineError("TEST_PREVIEW_FAILED", 502);
      const attempts = safeProviderAttempts(error);
      res.status(safe.status).json({
        status: "blocked", error: safe.code, executed: false, socialActionsExecuted: false,
        providerCalled: attempts.length > 0, validatorAccepted: false, attempts,
      });
      return;
    }
    const freeOnly = preview.provider.toLowerCase().includes("openrouter") &&
      preview.model.endsWith(":free") && preview.attempts.length > 0 &&
      preview.attempts.every((attempt) => attempt.model.endsWith(":free")) &&
      (preview.usage.cost == null || preview.usage.cost <= 0);
    if (!freeOnly) {
      res.status(502).json({
        status: "blocked", error: "FREE_ONLY_PROVIDER_GUARD_FAILED", executed: false, socialActionsExecuted: false,
        providerCalled: preview.attempts.length > 0, validatorAccepted: false,
        attempts: preview.attempts.map((attempt) => ({ model: attempt.model, outcome: attempt.outcome, code: attempt.code })),
      });
      return;
    }
    if (preview.decision.action === "none") {
      res.json({
        status: "no_action", executed: false, socialActionsExecuted: false,
        providerCalled: true, validatorAccepted: true, liveExecutionEnabled: false,
        preview, reservation: null,
      });
      return;
    }
    if (preview.decision.action !== "like" || preview.decision.situation !== "like_comment") {
      res.status(422).json({
        status: "blocked", error: "TEST_ACTION_NOT_ALLOWLISTED", executed: false, socialActionsExecuted: false,
        providerCalled: true, validatorAccepted: true, preview,
      });
      return;
    }

    const firstReservation = await reserveDryRun(ownerId, "mar", idempotencyKey, preview.sourceRevision);
    if (firstReservation.kind !== "created") {
      res.status(409).json({
        status: "blocked", error: "ONE_SHOT_RUN_RESERVATION_FAILED", executed: false, socialActionsExecuted: false,
        firstReservation,
      });
      return;
    }
    const retryWhileRunning = await reserveDryRun(ownerId, "mar", idempotencyKey, preview.sourceRevision);
    if (retryWhileRunning.kind !== "duplicate" ||
      retryWhileRunning.runId !== firstReservation.runId ||
      retryWhileRunning.status !== "running") {
      res.status(409).json({
        status: "blocked", error: "IDEMPOTENCY_RESERVATION_RETRY_FAILED", executed: false, socialActionsExecuted: false,
        firstReservation, retryWhileRunning,
      });
      return;
    }

    let outcome: Awaited<ReturnType<typeof executeAutonomyDecision>> | undefined;
    let after: Awaited<ReturnType<typeof readUniverse>> | undefined;
    let retryAfterExecution: Awaited<ReturnType<typeof reserveDryRun>> | undefined;
    let restoredControls = false;
    try {
      await updateCharacterControl(ownerId, "mar", true);
      await updateOwnerKillSwitch(ownerId, false);
      outcome = await withIsolatedAutonomyLiveEnabledForTest(async () => {
        if (!isAutonomyLiveExecutionEnabled()) throw new EngineError("GLOBAL_LIVE_GATE_DID_NOT_OPEN", 500);
        return executeAutonomyDecision({
          ownerId,
          runId: firstReservation.runId,
          characterId: "mar",
          sourceRevision: preview.sourceRevision,
          opportunity: {
            situation: "like_comment",
            postId: comment.postId,
            commentId: comment.id,
            reasonCode: "OPPORTUNITY_SELECTED",
            reason: "isolated one-shot validation",
            localHour: 12,
            timezone: "UTC",
          } satisfies Opportunity,
          decision: preview.decision,
          contextHash: preview.contextAudit.contextHash,
          model: preview.model,
        });
      });
      after = await readUniverse(ownerId);
      const afterState = SaveUniverseBody.safeParse({
        state: after.state,
        expectedRevision: after.revision,
      });
      if (outcome.status !== "executed" || !afterState.success || after.revision !== snapshot.revision + 1) {
        throw new EngineError("ONE_SHOT_EXECUTION_NOT_VERIFIED", 502);
      }
      const persistedComment = afterState.data.state.comments.find((item) => item.id === comment.id);
      if (!persistedComment || persistedComment.likes.filter((id) => id === "mar").length !== 1 ||
        !persistedComment.likes.includes("mar") ||
        afterState.data.state.notifications.length !== stored.data.state.notifications.length + 1) {
        throw new EngineError("ONE_SHOT_SOCIAL_WRITE_NOT_VERIFIED", 502);
      }
      retryAfterExecution = await reserveDryRun(ownerId, "mar", idempotencyKey, preview.sourceRevision);
      if (retryAfterExecution.kind !== "duplicate" ||
        retryAfterExecution.runId !== firstReservation.runId ||
        retryAfterExecution.status !== "executed") {
        throw new EngineError("IDEMPOTENCY_EXECUTED_RETRY_FAILED", 502);
      }
    } finally {
      await updateCharacterControl(ownerId, "mar", false);
      await updateOwnerKillSwitch(ownerId, true);
      const finalControls = await readOwnerControls(ownerId);
      restoredControls = finalControls.globalKillSwitchEngaged &&
        !(finalControls.characters.get("mar") ?? DEFAULT_CHARACTER_CONTROL).enabled &&
        !isAutonomyLiveExecutionEnabled();
      if (!restoredControls) throw new EngineError("ONE_SHOT_CONTROLS_NOT_RESTORED", 500);
    }

    res.json({
      status: "executed",
      executed: true,
      socialActionsExecuted: true,
      ownerScope: "disposable-clerk-test-owner",
      characterId: "mar",
      providerCalled: true,
      validatorAccepted: true,
      preview,
      run: {
        runId: firstReservation.runId,
        idempotencyKey,
        firstReservation: firstReservation.kind,
        retryWhileRunning: retryWhileRunning.kind,
        retryAfterExecution: retryAfterExecution?.kind ?? null,
        retryRunId: retryAfterExecution?.runId ?? null,
        retryStatus: retryAfterExecution?.status ?? null,
      },
      executor: outcome,
      universe: {
        sourceRevision: snapshot.revision,
        afterRevision: after?.revision,
        targetId: comment.id,
        actorLikeCount: after?.state
          ? (SaveUniverseBody.parse({ state: after.state, expectedRevision: after.revision }).state.comments
            .find((item) => item.id === comment.id)?.likes.filter((id) => id === "mar").length ?? 0)
          : 0,
        exactlyOneAction: true,
      },
      globalLiveFlagDuringExecutor: true,
      globalLiveFlagAfter: isAutonomyLiveExecutionEnabled(),
      controlsRestored: restoredControls,
      schedulerInvoked: false,
    });
  });
}

export default router;
