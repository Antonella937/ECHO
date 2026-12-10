import {randomUUID} from "node:crypto";
import {bridgeReplyId,bridgeIncomingRunKey,bridgeTargetAnswered} from "../ai-engine/bridge-order";
import {db,echoUniversesTable,echoAutonomyOwnersTable,echoAutonomyCharactersTable,echoMemoryArchiveTable} from "@workspace/db";
import {SaveUniverseBody} from "@workspace/api-zod";
import {and,eq,sql} from "drizzle-orm";
import {orderedBridgeScopeMatches,orderedBridgeKinId,orderedBridgeCharacterIds,bridgeReceiptKey,bridgeFingerprint,readBridgeResult,submitStoredBridgeJob} from "../ai-engine/echo-bridge-dm";
import {applyAutonomyDecision,canCommitKindroidOwnerReply,incomingDmFingerprint} from "./executor";
import {isNativeBridgePayload,runNativeBridgeJob} from "../ai-engine/native-bridge-dm";
import {repairUniverseJson} from "../lib/universeRepository";
import {displacedMemories} from "../lib/memoryArchive";
import {sendNewOwnerPush} from "../lib/onesignal-push";
import {isAutonomyLiveExecutionEnabled,isAutonomyOwnerAuthorized} from "./constants";

// Retire a pending job only when its exact turn was answered, imported, or removed.
export async function cancelObsoleteBridgeReceipt(ownerId:string,universeId:string,characterId:string,messageId:string):Promise<boolean>{
 if(!orderedBridgeScopeMatches({ownerId,universeId,characterId}))return false;
 const key=bridgeReceiptKey(characterId,messageId);
 return db.transaction(async tx=>{
  const [u]=await tx.select().from(echoUniversesTable).where(and(eq(echoUniversesTable.ownerId,ownerId),eq(echoUniversesTable.universeId,universeId))).for("update").limit(1);
  if(!u||u.archivedAt||u.deletedAt)return false;
  const parsed=SaveUniverseBody.shape.state.safeParse(u.state);if(!parsed.success)return false;
  const state=parsed.data;
  const target=state.messages.find(m=>m.id===messageId);
  if(target && !target.historyOnly && !bridgeTargetAnswered(state.messages,target))return false;
  const r=await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='bridge_cancelled',finished_at=now(),updated_at=now(),last_error_code='HISTORY_OR_ALREADY_ANSWERED' WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND idempotency_key=${key} AND target_id=${messageId} AND status='bridge_payload' RETURNING id`);
  if(r.rows.length)await tx.execute(sql`DELETE FROM echo_bridge_dm_outbox WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND message_id=${messageId}`);
  return !!r.rows.length;
 });
}
export async function recoverBridgeDm(ownerId:string,universeId:string,characterId:string,messageId:string):Promise<"recovered"|"pending"|"uncertain"|"not_verified"|"unavailable">{
 const scope={ownerId,universeId,characterId};
 if(!isAutonomyLiveExecutionEnabled()||!isAutonomyOwnerAuthorized(ownerId)||!orderedBridgeScopeMatches(scope))return "unavailable";
 const key=bridgeReceiptKey(characterId,messageId);
 const normalKey=bridgeIncomingRunKey(ownerId,universeId,characterId,messageId);
 const link=await db.execute(sql`SELECT kin_id FROM echo_kindroid_character_links WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND enabled=true LIMIT 1`);
 const kinId=link.rows[0]?.kin_id;
 if(typeof kinId!=="string"||kinId!==orderedBridgeKinId(scope))return "unavailable";
 const receipt=await db.execute(sql`SELECT status FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND idempotency_key=${key} AND target_id=${messageId} LIMIT 1`);
 if(receipt.rows[0]?.status!=="bridge_payload")return "not_verified";
 if(await cancelObsoleteBridgeReceipt(ownerId,universeId,characterId,messageId))return "not_verified";
 const storedJob=await db.execute(sql`SELECT prompt FROM echo_bridge_dm_outbox WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND message_id=${messageId}`);
 const native=isNativeBridgePayload(storedJob.rows[0]?.prompt);
 const result=native?await runNativeBridgeJob(scope,messageId,kinId):await readBridgeResult(scope,kinId,messageId);
 if(!result)return "unavailable";
 if(result.status==="missing"){
  // Replay only an explicit remote 404, using the exact payload committed
  // before the original network write. No new prompt or new job ID.
  const stored=await db.transaction(async tx=>{
   const [owner]=await tx.select().from(echoAutonomyOwnersTable).where(eq(echoAutonomyOwnersTable.ownerId,ownerId)).for("update").limit(1);
   const [control]=await tx.select().from(echoAutonomyCharactersTable).where(and(eq(echoAutonomyCharactersTable.ownerId,ownerId),eq(echoAutonomyCharactersTable.universeId,universeId),eq(echoAutonomyCharactersTable.characterId,characterId))).for("update").limit(1);
   if(!owner||owner.killSwitchEngaged||control?.directReplyEnabled!==true)return null;
   const [u]=await tx.select().from(echoUniversesTable).where(and(eq(echoUniversesTable.ownerId,ownerId),eq(echoUniversesTable.universeId,universeId))).for("update").limit(1);
   if(!u||u.archivedAt||u.deletedAt||(u.state as {settings?:{autonomyPaused?:boolean}})?.settings?.autonomyPaused)return null;
   const parsed=SaveUniverseBody.shape.state.safeParse(u.state);if(!parsed.success)return null;
   const row=await tx.execute(sql`SELECT context_hash,status FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND idempotency_key=${key} AND target_id=${messageId} FOR UPDATE`);
   const target=parsed.data.messages.find(m=>m.id===messageId);
   if(row.rows[0]?.status!=="bridge_payload")return null;
   if(!target||bridgeFingerprint(incomingDmFingerprint(target))!==row.rows[0].context_hash){
    await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='bridge_cancelled',updated_at=now(),finished_at=now() WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${key}`);
    await tx.execute(sql`DELETE FROM echo_bridge_dm_outbox WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND message_id=${messageId}`);
    return null;
   }
   const opportunity={situation:"dm" as const,messageId,recipientId:target.senderId,reasonCode:"OPPORTUNITY_SELECTED" as const,reason:"Stored bridge request",localHour:0,timezone:"UTC"};
   if(!canCommitKindroidOwnerReply(parsed.data,characterId,opportunity,incomingDmFingerprint(target),true))return null;
   const permission=await tx.execute(sql`SELECT 1 FROM echo_kindroid_character_links WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND kin_id=${kinId} AND enabled=true AND NOT EXISTS(SELECT 1 FROM echo_dm_request_decisions WHERE owner_id=${ownerId} AND universe_id=${universeId} AND actor_id=${target.senderId} AND sender_id=${characterId} AND status='blocked')`);
   if(!permission.rows.length)return null;
   const r=await tx.execute(sql`UPDATE echo_bridge_dm_outbox SET replay_attempts=replay_attempts+1 WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND message_id=${messageId} AND kin_id=${kinId} AND replay_attempts<3 RETURNING job_id,prompt`);
   const value=r.rows[0];return typeof value?.job_id==="string"&&typeof value?.prompt==="string"?{jobId:value.job_id,prompt:value.prompt}:null;
  });
  if(!stored)return "not_verified";
  return await submitStoredBridgeJob(scope,kinId,messageId,stored)?"pending":"unavailable";
 }
 if(result.status==="uncertain")return "uncertain";
 if(result.status!=="done"||!result.answer)return "pending";
 const answer=result.answer;
 const push:{snapshots?:[Parameters<typeof sendNewOwnerPush>[1],Parameters<typeof sendNewOwnerPush>[2]]}={};
 const outcome=await db.transaction(async tx=>{
  await tx.execute(sql`SELECT id FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${normalKey} FOR UPDATE`);
  // Same lock order as the normal executor. Receipt is closed with the
  // universe write, so normal delivery and recovery cannot both commit.
  const [owner]=await tx.select().from(echoAutonomyOwnersTable).where(eq(echoAutonomyOwnersTable.ownerId,ownerId)).for("update").limit(1);
  const [control]=await tx.select().from(echoAutonomyCharactersTable).where(and(eq(echoAutonomyCharactersTable.ownerId,ownerId),eq(echoAutonomyCharactersTable.universeId,universeId),eq(echoAutonomyCharactersTable.characterId,characterId))).for("update").limit(1);
  if(!owner||owner.killSwitchEngaged||control?.directReplyEnabled!==true)return "not_verified" as const;
  const [u]=await tx.select().from(echoUniversesTable).where(and(eq(echoUniversesTable.ownerId,ownerId),eq(echoUniversesTable.universeId,universeId))).for("update").limit(1);
  if(!u||u.archivedAt||u.deletedAt||(u.state as {settings?:{autonomyPaused?:boolean}})?.settings?.autonomyPaused)return "not_verified" as const;
  const parsed=SaveUniverseBody.shape.state.safeParse(u.state);if(!parsed.success)return "not_verified" as const;
  const state=parsed.data;
  const r=await tx.execute(sql`SELECT status,context_hash FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND idempotency_key=${key} AND target_id=${messageId} FOR UPDATE`);
  if(r.rows[0]?.status!=="bridge_payload")return "not_verified" as const;
  const target=state.messages.find(m=>m.id===messageId);
  if(!target||bridgeFingerprint(incomingDmFingerprint(target))!==r.rows[0]?.context_hash){
   await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='bridge_cancelled',finished_at=now(),updated_at=now() WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${key}`);
   await tx.execute(sql`DELETE FROM echo_bridge_dm_outbox WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND message_id=${messageId}`);
   return "not_verified" as const;
  }
  const opportunity={situation:"dm" as const,messageId,recipientId:target.senderId,reasonCode:"OPPORTUNITY_SELECTED" as const,reason:"Confirmed bridge response",localHour:0,timezone:"UTC"};
  if(!canCommitKindroidOwnerReply(state,characterId,opportunity,incomingDmFingerprint(target),true))return "not_verified" as const;
  const permission=await tx.execute(sql`SELECT 1 FROM echo_kindroid_character_links WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND kin_id=${kinId} AND enabled=true AND NOT EXISTS(SELECT 1 FROM echo_dm_request_decisions WHERE owner_id=${ownerId} AND universe_id=${universeId} AND actor_id=${target.senderId} AND sender_id=${characterId} AND status='blocked')`);
  if(!permission.rows.length)return "not_verified" as const;
  let firstId=true;
  const mutation=applyAutonomyDecision(state,characterId,opportunity,{action:"draft",situation:"dm",text:answer,reason:"Recovered confirmed bridge answer",suggestedDelayMinutes:0,contextSections:[],galleryPhotoId:null,reaction:null},new Date(),()=>{if(firstId){firstId=false;return bridgeReplyId(characterId,messageId);}return randomUUID();});
  if(!mutation.changed||!SaveUniverseBody.shape.state.safeParse(mutation.state).success)return "not_verified" as const;
  await tx.update(echoUniversesTable).set({state:repairUniverseJson(mutation.state as unknown as Record<string,unknown>),revision:sql`${echoUniversesTable.revision}+1`,updatedAt:new Date()}).where(and(eq(echoUniversesTable.ownerId,ownerId),eq(echoUniversesTable.universeId,universeId)));
  if(process.env.ECHO_MEMORY_ARCHIVE_ENABLED==="true"){
   const events=displacedMemories(state,mutation.state);
   if(events.length)await tx.insert(echoMemoryArchiveTable).values(events.map(e=>({ownerId,universeId,...e}))).onConflictDoNothing();
  }
  await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='bridge_delivered',finished_at=now(),updated_at=now() WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${key}`);
  await tx.execute(sql`DELETE FROM echo_bridge_dm_outbox WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND message_id=${messageId}`);
  await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='executed',action='draft',situation='dm',target_id=${target.senderId},model='kindroid',finished_at=now(),updated_at=now(),last_error_code=NULL WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${normalKey} AND status<>'executed'`);
  push.snapshots=[state,mutation.state];return "recovered" as const;
 });
 if(outcome==="recovered"&&push.snapshots)void sendNewOwnerPush(ownerId,...push.snapshots,universeId).catch(()=>{});
 return outcome;
}
export async function scanBridgeReceipts(){
 const ids=orderedBridgeCharacterIds();
 if(!ids.length)return;
 const r=await db.execute(sql`SELECT owner_id,universe_id,character_id,target_id FROM echo_ai_autonomy_runs WHERE owner_id=${process.env.ECHO_BRIDGE_DM_OWNER_ID} AND universe_id='primary' AND character_id IN (${sql.join(ids.map(id=>sql`${id}`),sql`, `)}) AND status='bridge_payload' AND target_id IS NOT NULL AND updated_at<now()-interval '120 seconds' ORDER BY updated_at LIMIT 3`);
 for(const row of r.rows){
  await recoverBridgeDm(String(row.owner_id),String(row.universe_id),String(row.character_id),String(row.target_id)).catch(()=>{});
  await db.execute(sql`UPDATE echo_ai_autonomy_runs SET updated_at=now() WHERE owner_id=${String(row.owner_id)} AND universe_id=${String(row.universe_id)} AND idempotency_key=${bridgeReceiptKey(String(row.character_id),String(row.target_id))} AND status='bridge_payload'`);
 }
}
