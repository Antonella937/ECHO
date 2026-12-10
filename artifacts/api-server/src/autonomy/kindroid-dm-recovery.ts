import { claimKindroidHistoryRead, backoffKindroidHistory } from "../lib/kindroid-history-budget";
import { createHash } from "node:crypto";
import { db } from "@workspace/db";
import { SaveUniverseBody } from "@workspace/api-zod";
import { sql } from "drizzle-orm";
import { readUniverse, writeUniverse } from "../lib/universeRepository";

type HistoryMessage = { id?: string | number; sender?: string; sender_type?: string; message?: string; timestamp?: number };
export type RecoveryMatch = { reply: HistoryMessage; text: string };
const hashText = (value:string) => createHash("sha256").update(value.trim()).digest("hex");
const payloadKey = (characterId:string,messageId:string) =>
  "kindroid-dm-payload:"+hashText(JSON.stringify([characterId,messageId]));

// Record the exact payload fingerprint before the network write. No private
// message body is added to the operational log. The same message cannot be
// dispatched twice unless the provider explicitly rejected the first write.
export function kindroidDmDispatchReceipt(ownerId:string,universeId:string,characterId:string,messageId:string,revision:number) {
  const key=payloadKey(characterId,messageId);
  return {
    async beforeSend(payload:string) {
      const claimed=await db.execute(sql`INSERT INTO echo_ai_autonomy_runs
        (owner_id,universe_id,character_id,idempotency_key,status,source_revision,context_hash,attempt_count,created_at,updated_at)
        VALUES (${ownerId},${universeId},${characterId},${key},'kindroid_payload',${revision},${hashText(payload)},1,now(),now())
        ON CONFLICT (owner_id,universe_id,idempotency_key) DO UPDATE SET
          status='kindroid_payload',context_hash=EXCLUDED.context_hash,updated_at=now(),
          attempt_count=echo_ai_autonomy_runs.attempt_count+1
        WHERE echo_ai_autonomy_runs.status='kindroid_payload_rejected'
        AND echo_ai_autonomy_runs.attempt_count<3
        RETURNING id`);
      if (!claimed.rows.length) throw new Error("KINDROID_DM_ALREADY_DISPATCHED");
    },
    async rejected(status:number) {
      if(status!==429)return;
      await db.execute(sql`UPDATE echo_ai_autonomy_runs SET status='kindroid_payload_rejected',updated_at=now()
        WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${key}
        AND status='kindroid_payload'`);
    },
  };
}

// Same receipt namespace as the legacy send-message adapter. A turn may never
// be dispatched by both providers, including after a configuration rollback.
export async function claimBridgeDmReceipt(ownerId:string,universeId:string,characterId:string,messageId:string,revision:number,fingerprint:string,kinId:string,jobId:string,prompt:string){
  const key=payloadKey(characterId,messageId);
  await db.transaction(async tx=>{
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ownerId}),hashtext(${universeId}))`);
  const pending=await tx.execute(sql`SELECT 1 FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND status='bridge_payload' LIMIT 1`);
  if(pending.rows.length)throw new Error('BRIDGE_DM_ALREADY_RESERVED');
  const result=await tx.execute(sql`INSERT INTO echo_ai_autonomy_runs
    (owner_id,universe_id,character_id,idempotency_key,status,source_revision,context_hash,target_id,attempt_count,created_at,updated_at)
    VALUES (${ownerId},${universeId},${characterId},${key},'bridge_payload',${revision},${fingerprint},${messageId},1,now(),now())
    ON CONFLICT (owner_id,universe_id,idempotency_key) DO NOTHING RETURNING id`);
  if(!result.rows.length)throw new Error("BRIDGE_DM_ALREADY_RESERVED");
  await tx.execute(sql`INSERT INTO echo_bridge_dm_outbox(owner_id,universe_id,character_id,message_id,kin_id,job_id,prompt) VALUES(${ownerId},${universeId},${characterId},${messageId},${kinId},${jobId}::uuid,${prompt})`);
  });
}
export async function hasBridgeDmReceipt(ownerId:string,universeId:string,characterId:string,messageId:string){
  const r=await db.execute(sql`SELECT 1 FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId}
    AND idempotency_key=${payloadKey(characterId,messageId)} AND status IN ('bridge_payload','bridge_delivered','bridge_cancelled') LIMIT 1`);
  return r.rows.length>0;
}

const role = (m: HistoryMessage, kinId: string) =>
  m.sender === kinId || m.sender_type?.toLowerCase() === "ai" || m.sender?.toLowerCase() === "ai" ? "ai" :
    ["user", "human"].includes(m.sender_type?.toLowerCase() ?? "") ||
    ["user", "human"].includes(m.sender?.toLowerCase() ?? "") ? "user" : "unknown";
const timeMs = (m: HistoryMessage) => typeof m.timestamp === "number" && Number.isFinite(m.timestamp)
  ? (m.timestamp > 1e12 ? m.timestamp : m.timestamp * 1000) : NaN;

// Fail closed on repeated text, uncertain attribution or missing timestamps.
// Do not mistake a technical story prompt for the owner's private message.
export function findVerifiedKindroidReply(history: HistoryMessage[], kinId: string, text: string, sentAt: number, payloadHash?: string): RecoveryMatch | null {
  const expected = text.trim();
  if ((!expected && !payloadHash) || !Number.isFinite(sentAt)) return null;
  const ordered = [...history].sort((a,b) => timeMs(a) - timeMs(b));
  const matches = ordered.map((m,i) => ({ m,i })).filter(({m}) =>
    role(m,kinId) === "user" && typeof m.message === "string" &&
    (payloadHash ? hashText(m.message)===payloadHash : m.message.trim() === expected) &&
    timeMs(m) >= sentAt - 5000 && timeMs(m) <= sentAt + 300_000);
  if (matches.length !== 1) return null;
  const {m,i} = matches[0]!;
  const reply = ordered[i+1];
  if (!reply || role(reply,kinId) !== "ai" || !Number.isFinite(timeMs(reply)) ||
      timeMs(reply) < timeMs(m) || timeMs(reply) > sentAt + 300_000 || (!reply.id && !reply.timestamp)) return null;
  const answer = reply.message?.trim().split("\n")
    .filter(line => !/^\s*(?:(?:<<|\[|<)\s*)?(?:start|end)[ _-]*message\s*(?:(?:>>|\]|>))?\s*:?\s*$/i.test(line))
    .join("\n").trim();
  if (!answer || answer.length > 8000 || /^<<(?:HTTP_)?ERROR>>/.test(answer)) return null;
  return {reply, text: answer};
}

// Preserve the cursor between budgeted reads; a multi-page history must
// not restart from page one forever when the shared gate denies a request.
const historyProgress = new Map<string,{cursor:number;history:HistoryMessage[];expires:number}>();
/** History-only recovery. Never writes to Kindroid or asks it to generate. */
export async function recoverKindroidDmFromHistory(ownerId: string, universeId: string, characterId: string, messageId: string): Promise<"recovered"|"not_verified"|"unavailable"> {
  const snapshot = await readUniverse(ownerId, universeId);
  const parsed = SaveUniverseBody.shape.state.safeParse(snapshot.state);
  if (!parsed.success) return "not_verified";
  const incoming = parsed.data.messages.find(m => m.id === messageId && m.recipientId === characterId &&
    m.senderId === parsed.data.primaryCharacterId && m.origin === "user" && !m.storyId && !m.hiddenForIds?.includes(characterId));
  if (!incoming) return "not_verified";
  if(await hasBridgeDmReceipt(ownerId,universeId,characterId,messageId))return "not_verified";
  const sentAt = new Date(incoming.createdAt).getTime();
  if (incoming.historyOnly || (snapshot.state as {settings?:{autonomyPaused?:boolean}})?.settings?.autonomyPaused) return "not_verified";
  const hasAdvanced = (state: typeof parsed.data) => state.messages.some(m => m.id !== incoming.id &&
    m.threadId === incoming.threadId && !m.storyId &&
    ((m.senderId === characterId && m.recipientId === incoming.senderId) ||
     (m.senderId === incoming.senderId && m.recipientId === characterId)) &&
    new Date(m.createdAt).getTime() >= sentAt);
  if (hasAdvanced(parsed.data)) return "not_verified";
  const link = await db.execute(sql`SELECT kin_id FROM echo_kindroid_character_links WHERE owner_id=${ownerId}
    AND universe_id=${universeId} AND character_id=${characterId} AND enabled=true LIMIT 1`);
  const kinId = link.rows[0]?.kin_id;
  const key = process.env.ECHO_KINDROID_API_KEY;
  if (typeof kinId !== "string" || !key) return "unavailable";
  // Only recover a recorded native dispatch, never infer delivery from matching
  // text alone (e.g. imported/manual history or another conversation).
  const receipt=await db.execute(sql`SELECT context_hash,updated_at FROM echo_ai_autonomy_runs WHERE
    owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${payloadKey(characterId,messageId)}
    AND character_id=${characterId} AND status='kindroid_payload' LIMIT 1`);
  const payloadHash=receipt.rows[0]?.context_hash;
  const rawDispatchAt=receipt.rows[0]?.updated_at;
  const dispatchAt=rawDispatchAt instanceof Date?rawDispatchAt.getTime():new Date(String(rawDispatchAt)).getTime();
  if(typeof payloadHash!=="string"||!Number.isFinite(dispatchAt))return "not_verified";
  const allowed=await db.execute(sql`SELECT 1 FROM echo_ai_autonomy_owners o
    JOIN echo_ai_autonomy_characters c ON c.owner_id=o.owner_id
    WHERE o.owner_id=${ownerId} AND o.kill_switch_engaged=false AND c.universe_id=${universeId}
      AND c.character_id=${characterId} AND c.direct_reply_enabled=true
      AND NOT EXISTS(SELECT 1 FROM echo_dm_request_decisions WHERE owner_id=${ownerId}
        AND universe_id=${universeId} AND actor_id=${incoming.senderId} AND sender_id=${characterId} AND status='blocked')`);
  if(!allowed.rows.length)return "not_verified";
  const progressKey=JSON.stringify([ownerId,universeId,characterId,messageId,kinId,payloadHash,dispatchAt]);
  for(const [k,v] of historyProgress) if(v.expires<=Date.now()) historyProgress.delete(k);
  const progress=historyProgress.get(progressKey);
  let cursor = progress?.cursor ?? Math.floor(dispatchAt / 1000) - 5;
  const history: HistoryMessage[] = progress?.history ?? [];
  for (let page=0; page<5; page++) {
    const url = new URL("https://api.kindroid.ai/v1/get-chat-messages");
    url.searchParams.set("ai_id",kinId);
    url.searchParams.set("limit","100");
    url.searchParams.set("start_after_timestamp",String(cursor));
    let data: {messages?:HistoryMessage[];pagination?:{hasMore?:boolean;lastTimestamp?:number}};
    try {
      if (!await claimKindroidHistoryRead()) return "unavailable";
      const response = await fetch(url,{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(15000)});
      if (!response.ok) {
        await backoffKindroidHistory(response);
        console.warn("Kindroid history reconciliation upstream unavailable", {status:response.status});
        return "unavailable";
      }
      data = await response.json() as typeof data;
    } catch { return "unavailable"; }
    if (!Array.isArray(data.messages)) return "unavailable";
    history.push(...data.messages);
    if (!data.pagination?.hasMore) { historyProgress.delete(progressKey); break; }
    const next = data.pagination.lastTimestamp;
    if (typeof next !== "number" || next <= cursor || history.length>=500) { historyProgress.delete(progressKey); return "unavailable"; }
    cursor = next;
    historyProgress.set(progressKey,{cursor,history,expires:Date.now()+24*60*60_000});
    return "unavailable";
  }
  const match = findVerifiedKindroidReply(history,kinId,incoming.text,dispatchAt,payloadHash);
  if (!match) return "not_verified";
  const replyId = "kindroid_recovered_" + createHash("sha256").update(JSON.stringify([characterId,messageId,match.reply.id ?? match.reply.timestamp])).digest("hex").slice(0,40);
  // Re-read and compare-and-swap: unrelated conversation activity is harmless.
  for (let attempt=0; attempt<4; attempt++) {
    const fresh = await readUniverse(ownerId,universeId);
    const current = SaveUniverseBody.shape.state.safeParse(fresh.state);
    if (!current.success || (fresh.state as {settings?:{autonomyPaused?:boolean}})?.settings?.autonomyPaused) return "not_verified";
    if (current.data.messages.some(m=>m.id===replyId)) return "recovered";
    const target = current.data.messages.find(m=>m.id===messageId);
    if (!target || target.text!==incoming.text || target.threadId!==incoming.threadId ||
        target.senderId!==incoming.senderId || target.recipientId!==characterId ||
        target.historyOnly || target.hiddenForIds?.includes(characterId) || hasAdvanced(current.data)) return "not_verified";
    // Recheck the original receipt, linked Kin and all permissions inside the
    // same transaction that commits the recovered message.
    const permissionDenied = "RECOVERY_PERMISSION_CHANGED";
    const createdAt = new Date().toISOString();
    const candidate = {...current.data, messages:[...current.data.messages,{
      id:replyId,threadId:incoming.threadId,senderId:characterId,recipientId:incoming.senderId,
      text:match.text,createdAt,storyId:null,postId:null,readBy:[characterId],origin:"autonomy" as const,
    }],notifications:[...current.data.notifications,{
      id:replyId+"_notification",recipientId:incoming.senderId,actorId:characterId,kind:"message",
      excerpt:match.text.slice(0,180),postId:null,commentId:null,storyId:null,createdAt,read:false,
    }]};
    if (!SaveUniverseBody.shape.state.safeParse(candidate).success) return "not_verified";
    try {
      if (await writeUniverse(ownerId,candidate,fresh.revision,universeId,async tx=>{
        const controls=await tx.execute(sql`SELECT 1 FROM echo_ai_autonomy_owners o
          JOIN echo_ai_autonomy_characters c ON c.owner_id=o.owner_id
          JOIN echo_kindroid_character_links k ON k.owner_id=o.owner_id AND k.universe_id=c.universe_id AND k.character_id=c.character_id
          WHERE o.owner_id=${ownerId} AND o.kill_switch_engaged=false
            AND c.universe_id=${universeId} AND c.character_id=${characterId} AND c.direct_reply_enabled=true
            AND k.enabled=true AND k.kin_id=${kinId} FOR SHARE OF o,c,k`);
        const blocked=await tx.execute(sql`SELECT 1 FROM echo_dm_request_decisions WHERE owner_id=${ownerId}
          AND universe_id=${universeId} AND actor_id=${incoming.senderId} AND sender_id=${characterId} AND status='blocked'`);
        const sameReceipt=await tx.execute(sql`SELECT 1 FROM echo_ai_autonomy_runs
          WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId}
          AND idempotency_key=${payloadKey(characterId,messageId)} AND status='kindroid_payload'
          AND context_hash=${payloadHash} AND date_trunc('milliseconds',updated_at)=${new Date(dispatchAt).toISOString()}::timestamptz FOR UPDATE`);
        if(!controls.rows.length||blocked.rows.length||!sameReceipt.rows.length)throw new Error(permissionDenied);
        // Close the receipt atomically: recovery cannot commit twice.
        await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='kindroid_recovered',finished_at=now(),updated_at=now()
          WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${payloadKey(characterId,messageId)} AND status='kindroid_payload'`);
      })) return "recovered";
    } catch(error) {
      if(error instanceof Error && error.message===permissionDenied)return "not_verified";
      // A concurrent write or deadlock rolls back the entire recovery.
      return "unavailable";
    }
  }
  return "unavailable";
}
