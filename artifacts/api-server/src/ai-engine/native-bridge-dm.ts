import {db} from "@workspace/db";
import {sql} from "drizzle-orm";
import {SaveUniverseBody} from "@workspace/api-zod";
import {EngineError,unknownUsage,type TextProvider} from "./contracts";
import {bridgeJobId,orderedBridgeScopeMatches,orderedBridgeTurnMatches,orderedBridgeKinId,bridgeReceiptKey,bridgeFingerprint} from "./echo-bridge-dm";
import {kindroidDmProvider} from "./kindroid";
import {findVerifiedKindroidReply} from "../autonomy/kindroid-dm-recovery";
import {incomingDmFingerprint,canCommitKindroidOwnerReply} from "../autonomy/executor";
import {claimKindroidHistoryRead,backoffKindroidHistory} from "../lib/kindroid-history-budget";
import {kindroidEnginePolicy} from "./kindroid-engine-policy";

type Scope={ownerId:string;universeId:string;characterId:string};
type Result={status:"done"|"pending"|"uncertain";answer:string|null};
const prefix="ECHO_NATIVE_V1\n";
export const isNativeBridgePayload=(prompt:unknown):prompt is string=>typeof prompt==="string"&&prompt.startsWith(prefix);
export function nativeBridgePayload(message:string){
 if(!message.trim()||message.length>2800)throw new EngineError("KINDROID_MESSAGE_TOO_LONG",400);
 return prefix+message;
}
export const nativeBridgeEnabled=()=>process.env.ECHO_BRIDGE_DM_GENERATION==="native";
const active=new Map<string,Promise<Result>>();
const pending=():Result=>({status:"pending",answer:null});

async function readJob(s:Scope,messageId:string){
 const r=await db.execute(sql`SELECT job_id,prompt,kin_id,native_state,native_answer,native_sent_at,native_retry_at,native_attempts FROM echo_bridge_dm_outbox
 WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND character_id=${s.characterId} AND message_id=${messageId}`);
 return r.rows[0];
}
async function checkpoint(s:Scope,messageId:string,jobId:string,answer:string){
 if(!answer.trim()||answer.length>8000)throw new EngineError("KINDROID_RESPONSE_FORMAT_UNSUPPORTED",502);
 await db.execute(sql`UPDATE echo_bridge_dm_outbox SET native_state='done',native_answer=${answer}
 WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND character_id=${s.characterId} AND message_id=${messageId}
 AND job_id=${jobId}::uuid AND native_state='sending'`);
}
async function reconcile(s:Scope,messageId:string,kinId:string,jobId:string,message:string,sentAt:number):Promise<Result>{
 const key=process.env.ECHO_KINDROID_API_KEY;
 if(!key||!Number.isFinite(sentAt)||Date.now()-sentAt<150000)return pending();
 if(!await claimKindroidHistoryRead())return pending();
 try{
  const url=new URL("https://api.kindroid.ai/v1/get-chat-messages");
  url.searchParams.set("ai_id",kinId);url.searchParams.set("limit","100");
  url.searchParams.set("start_after_timestamp",String(Math.floor(sentAt/1000)-5));
  const response=await fetch(url,{headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(15000)});
  if(!response.ok){await backoffKindroidHistory(response);return pending();}
  const data=await response.json() as {messages?:Parameters<typeof findVerifiedKindroidReply>[0];pagination?:{hasMore?:boolean}};
  if(!Array.isArray(data.messages)||data.pagination?.hasMore)return pending();
  const match=findVerifiedKindroidReply(data.messages,kinId,message,sentAt);
  if(!match)return {status:"uncertain",answer:null};
  await checkpoint(s,messageId,jobId,match.text);
  const saved=await readJob(s,messageId);
  return saved?.native_state==="done"&&typeof saved.native_answer==="string"?{status:"done",answer:saved.native_answer}:pending();
 }catch{return pending();}
}
async function execute(s:Scope,messageId:string,kinId:string):Promise<Result>{
 if(!orderedBridgeScopeMatches(s)||kinId!==orderedBridgeKinId(s))return pending();
 // Expanded characters must own an unambiguous enabled native link.
 // The existing private pilot is retained because its public alias is intentional.
 const unique=await db.execute(sql`SELECT 1 FROM echo_kindroid_character_links k
  WHERE k.owner_id=${s.ownerId} AND k.universe_id=${s.universeId} AND k.character_id=${s.characterId} AND k.kin_id=${kinId} AND k.enabled=true
  AND (${s.characterId===process.env.ECHO_BRIDGE_DM_CHARACTER_ID} OR NOT EXISTS(
    SELECT 1 FROM echo_kindroid_character_links other WHERE other.owner_id=k.owner_id AND other.kin_id=k.kin_id AND other.enabled=true AND (other.universe_id<>k.universe_id OR other.character_id<>k.character_id)))`);
 if(!unique.rows.length)return pending();
 const row=await readJob(s,messageId);
 if(!row||!isNativeBridgePayload(row.prompt)||row.kin_id!==kinId||row.job_id!==bridgeJobId(s,messageId))return pending();
 const jobId=String(row.job_id),message=row.prompt.slice(prefix.length);
 if(row.native_state==="done"&&typeof row.native_answer==="string")return {status:"done",answer:row.native_answer};
 if(row.native_state==="sending")return reconcile(s,messageId,kinId,jobId,message,new Date(String(row.native_sent_at)).getTime());
 if(row.native_state==="rejected"&&Number(row.native_attempts)>=3)return {status:"uncertain",answer:null};
 if(row.native_retry_at&&new Date(String(row.native_retry_at)).getTime()>Date.now())return pending();
 // Native send only after a durable receipt and a fresh authorization check.
 // A crash after claim is ambiguous: reconcile history, never blindly resend.
 try{
  await kindroidDmProvider(message,kinId,"",fetch,"dm",s.characterId,{
   beforeSend:async(payload)=>{
    if(payload!==message)throw new Error("NATIVE_PAYLOAD_CHANGED");
    await db.transaction(async tx=>{
     const controls=await tx.execute(sql`SELECT o.kill_switch_engaged,c.direct_reply_enabled FROM echo_ai_autonomy_owners o
      JOIN echo_ai_autonomy_characters c ON c.owner_id=o.owner_id WHERE o.owner_id=${s.ownerId} AND c.universe_id=${s.universeId} AND c.character_id=${s.characterId} FOR UPDATE OF o,c`);
     if(controls.rows[0]?.kill_switch_engaged!==false||controls.rows[0]?.direct_reply_enabled!==true)throw new Error("NATIVE_PERMISSION_DISABLED");
     const u=await tx.execute(sql`SELECT state FROM echo_universes WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND archived_at IS NULL AND deleted_at IS NULL FOR UPDATE`);
     const parsed=SaveUniverseBody.shape.state.safeParse(u.rows[0]?.state);
     if(!parsed.success||(u.rows[0]?.state as {settings?:{autonomyPaused?:boolean}})?.settings?.autonomyPaused)throw new Error("NATIVE_UNIVERSE_UNAVAILABLE");
     const target=parsed.data.messages.find(m=>m.id===messageId);
     const receipt=await tx.execute(sql`SELECT context_hash,status FROM echo_ai_autonomy_runs WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND character_id=${s.characterId} AND idempotency_key=${bridgeReceiptKey(s.characterId,messageId)} FOR UPDATE`);
     if(!target||target.historyOnly||receipt.rows[0]?.status!=="bridge_payload"||receipt.rows[0]?.context_hash!==bridgeFingerprint(incomingDmFingerprint(target)))throw new Error("NATIVE_TARGET_CHANGED");
     const opportunity={situation:"dm" as const,messageId,recipientId:target.senderId,reasonCode:"OPPORTUNITY_SELECTED" as const,reason:"Native bridge",localHour:0,timezone:"UTC"};
     if(!canCommitKindroidOwnerReply(parsed.data,s.characterId,opportunity,incomingDmFingerprint(target),true))throw new Error("NATIVE_TARGET_CHANGED");
     const link=await tx.execute(sql`SELECT 1 FROM echo_kindroid_character_links WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND character_id=${s.characterId} AND kin_id=${kinId} AND enabled=true
      AND (${s.characterId===process.env.ECHO_BRIDGE_DM_CHARACTER_ID} OR NOT EXISTS(SELECT 1 FROM echo_kindroid_character_links other WHERE other.owner_id=${s.ownerId} AND other.kin_id=${kinId} AND other.enabled=true AND (other.universe_id<>${s.universeId} OR other.character_id<>${s.characterId})))
      AND NOT EXISTS(SELECT 1 FROM echo_dm_request_decisions WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND actor_id=${target.senderId} AND sender_id=${s.characterId} AND status='blocked')`);
     if(!link.rows.length)throw new Error("NATIVE_LINK_UNAVAILABLE");
     const claim=await tx.execute(sql`UPDATE echo_bridge_dm_outbox SET native_state='sending',native_sent_at=now(),native_attempts=native_attempts+1
      WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND character_id=${s.characterId} AND message_id=${messageId} AND job_id=${jobId}::uuid
      AND (native_state IS NULL OR native_state='rejected') AND native_attempts<3 AND (native_retry_at IS NULL OR native_retry_at<=now()) RETURNING job_id`);
     if(!claim.rows.length)throw new Error("NATIVE_ALREADY_CLAIMED");
    });
   },
   rejected:async(status)=>{
    if(status!==429)return;
    await db.execute(sql`UPDATE echo_bridge_dm_outbox SET native_state='rejected',native_retry_at=now()+interval '120 seconds'
      WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND character_id=${s.characterId} AND message_id=${messageId}
      AND job_id=${jobId}::uuid AND native_state='sending'`);
   },
   saveReply:answer=>checkpoint(s,messageId,jobId,answer),
  }).complete({system:"",context:"",outputSchema:{}});
 }catch{/* persisted state determines recovery, not the transport exception */}
 const saved=await readJob(s,messageId);
 return saved?.native_state==="done"&&typeof saved.native_answer==="string"?{status:"done",answer:saved.native_answer}:pending();
}
export async function nativeBridgeJobStatus(s:Scope,messageId:string,kinId:string){
 const row=await readJob(s,messageId);
 if(!row||!isNativeBridgePayload(row.prompt)||row.kin_id!==kinId)return null;
 const age=Date.now()-new Date(String(row.native_sent_at??'')).getTime();
 const uncertain=(row.native_state==='sending'&&age>=150000)||(row.native_state==='rejected'&&Number(row.native_attempts)>=3);
 return {status:row.native_state==="done"?"done":uncertain?"uncertain":row.native_state==="sending"?"started":"queued"};
}
export function runNativeBridgeJob(s:Scope,messageId:string,kinId:string):Promise<Result>{
 const id=bridgeJobId(s,messageId);
 const existing=active.get(id);if(existing)return existing;
 const task=execute(s,messageId,kinId).finally(()=>active.delete(id));
 active.set(id,task);return task;
}
export function nativeBridgeProvider(s:Scope & {messageId:string;kinId:string;createdAt:Date|string;message:string;beforeSubmit:(payload:string,jobId:string)=>Promise<void>}):TextProvider{
 return {name:"kindroid",nativeDmPrompt:s.message,async complete(input){
  if(kindroidEnginePolicy("direct_reply").engine!=="native"||!nativeBridgeEnabled()||!orderedBridgeTurnMatches(s,s.createdAt))throw new EngineError("NATIVE_BRIDGE_SCOPE_INVALID",503);
  const payload=nativeBridgePayload(s.message);
  await s.beforeSubmit(payload,bridgeJobId(s,s.messageId));
  const result=await runNativeBridgeJob(s,s.messageId,s.kinId);
  if(result.status!=="done"||!result.answer)throw new EngineError("BRIDGE_DELIVERY_UNCONFIRMED",502);
  const text=JSON.stringify({action:"draft",situation:"dm",text:result.answer,reason:"Native Kindroid reply",suggestedDelayMinutes:0,galleryPhotoId:null,reaction:null,contextSections:[]});
  input.validate?.(text);
  return {text,model:"kindroid",usage:unknownUsage(),attempts:[]};
 }};
}
