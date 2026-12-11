import {randomUUID} from "node:crypto";
import {db} from "@workspace/db";
import {sql} from "drizzle-orm";
import {SaveUniverseBody,type SocialState,type CharacterDecision} from "@workspace/api-zod";
import {readUniverse,writeUniverse} from "../lib/universeRepository";
import {loadChatPhotoChoices,claimChatPhoto} from "../lib/chat-photo-choices";
import {kindroidDmProvider} from "../ai-engine/kindroid";
import {orderedBridgeKinId} from "../ai-engine/echo-bridge-dm";
import {nativePhotoPilot,nativePhotoKey,nativePhotoThread,nativePhotoPrompt,photoHash,validNativePhotoAnswer,type NativePhotoPilot} from "../ai-engine/native-photo-outreach-policy";
import {AUTONOMY_LIVE_EXECUTION_ENABLED,isAutonomyOwnerAuthorized} from "./constants";
import {reserveDryRun,readOwnerControls} from "./repository";
import {applyAutonomyDecision} from "./executor";

type Query=Pick<typeof db,"execute">;
type Job={status:string;run_id:number;thread_hash:string;prompt_hash:string;kin_id:string;media_ref:string;answer:string|null;updated_at:Date|string};
const err=(code:string):never=>{throw new Error(code);};
const usedPaths=(state:SocialState,p:NativePhotoPilot)=>new Set(state.messages.filter(m=>m.senderId===p.characterId&&m.recipientId===p.recipientId).flatMap(m=>(m.attachments??[]).map(a=>a.url)));
function stillAuthorized(p:NativePhotoPilot){
 const current=nativePhotoPilot();return !!current&&nativePhotoKey(current)===nativePhotoKey(p)&&current.recipientId===p.recipientId&&AUTONOMY_LIVE_EXECUTION_ENABLED&&isAutonomyOwnerAuthorized(p.ownerId);
}
async function checkScope(q:Query,p:NativePhotoPilot,kinId:string){
 if(!stillAuthorized(p)||orderedBridgeKinId(p)!==kinId)return false;
 const controls=await q.execute(sql`SELECT 1 FROM echo_ai_autonomy_owners o
 JOIN echo_ai_autonomy_characters c ON c.owner_id=o.owner_id
 JOIN echo_kindroid_character_links k ON k.owner_id=c.owner_id AND k.universe_id=c.universe_id AND k.character_id=c.character_id
 WHERE o.owner_id=${p.ownerId} AND c.universe_id=${p.universeId} AND c.character_id=${p.characterId}
 AND o.kill_switch_engaged=false AND c.direct_reply_enabled=true AND k.enabled=true AND k.kin_id=${kinId}
 AND NOT EXISTS(SELECT 1 FROM echo_scenes s WHERE s.owner_id=c.owner_id AND s.universe_id=c.universe_id AND s.status='active'
   AND s.participant_ids ? c.character_id)
 AND NOT EXISTS(SELECT 1 FROM echo_dm_request_decisions d WHERE d.owner_id=c.owner_id AND d.universe_id=c.universe_id
   AND d.actor_id=${p.recipientId} AND d.sender_id=c.character_id AND d.status='blocked')
 AND NOT EXISTS(SELECT 1 FROM echo_ai_autonomy_runs r JOIN echo_kindroid_character_links alias
 ON alias.owner_id=r.owner_id AND alias.universe_id=r.universe_id AND alias.character_id=r.character_id
 WHERE r.owner_id=c.owner_id AND r.universe_id=c.universe_id AND alias.kin_id=k.kin_id
 AND alias.enabled=true AND r.status='running' AND r.idempotency_key<>${nativePhotoKey(p)} AND r.updated_at>now()-interval '15 minutes')
 LIMIT 1 FOR SHARE OF o,c,k`);
 return controls.rows.length===1;
}
async function getContext(p:NativePhotoPilot){
 const kinId=orderedBridgeKinId(p);
 if(!kinId||!await checkScope(db,p,kinId))return;
 const controls=await readOwnerControls(p.ownerId,p.universeId);
 if(!controls.liveExecutionEnabled||controls.globalKillSwitchEngaged)return;
 const snapshot=await readUniverse(p.ownerId,p.universeId);
 const parsed=SaveUniverseBody.safeParse({state:snapshot.state,expectedRevision:snapshot.revision});
 if(!parsed.success)return;
 const state=parsed.data.state, threadHash=nativePhotoThread(state,p);
 if(!threadHash)return;
 const photo=(await loadChatPhotoChoices(p.ownerId,p.universeId,p.characterId,state,[p.recipientId],usedPaths(state,p))).find(f=>f.id===p.photoId&&f.kind==="chat_gallery");
 if(!photo||!photo.note||!photo.scene)return;
 const journal=await db.execute(sql`SELECT content FROM echo_world_journals WHERE id=${p.journalId}::uuid
 AND owner_id=${p.ownerId} AND universe_id=${p.universeId} AND category='secret' AND status='published' AND truth_status='confirmed'
 AND knowledge_scope='selected' AND known_character_ids=ARRAY[${p.characterId}]::text[] LIMIT 1`);
 if(typeof journal.rows[0]?.content!=="string")return;
 const prompt=nativePhotoPrompt(journal.rows[0].content,photo.note,photo.scene);
 return {state,revision:snapshot.revision,kinId,threadHash,photo,prompt,promptHash:photoHash(prompt)};
}
async function readJob(p:NativePhotoPilot){
 const r=await db.execute(sql`SELECT status,run_id,thread_hash,prompt_hash,kin_id,media_ref,answer,updated_at
 FROM echo_native_photo_outreach WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${nativePhotoKey(p)}`);
 return r.rows[0] as Job|undefined;
}
function matches(job:Job,ctx:NonNullable<Awaited<ReturnType<typeof getContext>>>){
 return job.thread_hash===ctx.threadHash&&job.prompt_hash===ctx.promptHash&&job.kin_id===ctx.kinId&&job.media_ref===ctx.photo.path;
}
async function finish(p:NativePhotoPilot,job:Job,status:"failed"|"uncertain"|"blocked",code:string){
 await db.transaction(async tx=>{
  const changed=await tx.execute(sql`UPDATE echo_native_photo_outreach SET status=${status},error_code=${code},updated_at=now()
  WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${nativePhotoKey(p)} AND status=${job.status} RETURNING run_id`);
  if(changed.rows.length)await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='provider_failed',last_error_code=${code},finished_at=now(),updated_at=now()
  WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND character_id=${p.characterId} AND id=${job.run_id} AND status='running'`);
 });
}
async function commit(p:NativePhotoPilot,job:Job){
 if(!validNativePhotoAnswer(job.answer)){await finish(p,job,"blocked","PHOTO_OUTREACH_INVALID_ANSWER");return;}
 const ctx=await getContext(p);
 if(!ctx||!matches(job,ctx)){await finish(p,job,"blocked","PHOTO_OUTREACH_CONTEXT_CHANGED");return;}
 const decision:CharacterDecision={action:"draft",situation:"dm",text:job.answer.trim(),reason:"Private native photo outreach",suggestedDelayMinutes:0,galleryPhotoId:p.photoId,reaction:null,contextSections:[]};
 const messageId="photo_outreach_"+photoHash(nativePhotoKey(p)).slice(0,40);
 let first=true;
 const mutation=applyAutonomyDecision(ctx.state,p.characterId,{situation:"dm",recipientId:p.recipientId,reasonCode:"OPPORTUNITY_SELECTED",reason:"Explicit one-shot private photo",localHour:0,timezone:"UTC"},decision,new Date(),()=>{if(first){first=false;return messageId;}return randomUUID();});
 const message=mutation.state.messages.find(m=>m.id===messageId);
 if(!message||!mutation.changed)err("PHOTO_OUTREACH_MESSAGE_INVALID");
 message!.attachments=[{id:randomUUID(),type:"image",url:ctx.photo.path}];
 // The exact image claim, durable job and run completion roll back with the DM.
 // A CAS conflict leaves the saved native answer available, without re-generating.
 await writeUniverse(p.ownerId,mutation.state as unknown as Record<string,unknown>,ctx.revision,p.universeId,async tx=>{
  const pending=await tx.execute(sql`SELECT status FROM echo_native_photo_outreach WHERE owner_id=${p.ownerId}
   AND universe_id=${p.universeId} AND job_key=${nativePhotoKey(p)} AND status='saved' FOR UPDATE`);
  if(!pending.rows.length||!await checkScope(tx,p,ctx.kinId))err("PHOTO_OUTREACH_PERMISSION_CHANGED");
  const journal=await tx.execute(sql`SELECT content FROM echo_world_journals WHERE id=${p.journalId}::uuid AND owner_id=${p.ownerId} AND universe_id=${p.universeId} AND category='secret' AND status='published' AND truth_status='confirmed' AND knowledge_scope='selected' AND known_character_ids=ARRAY[${p.characterId}]::text[] FOR SHARE`);
  if(typeof journal.rows[0]?.content!=="string"||photoHash(nativePhotoPrompt(journal.rows[0].content,ctx.photo.note,ctx.photo.scene))!==ctx.promptHash)err("PHOTO_OUTREACH_CANON_CHANGED");
  const photo=await claimChatPhoto(tx,p.ownerId,p.universeId,p.characterId,ctx.state,p.photoId,[p.recipientId],usedPaths(ctx.state,p));
  if(!photo||photo.url!==ctx.photo.path)err("PHOTO_OUTREACH_PHOTO_UNAVAILABLE");
  const updated=await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='executed',action='draft',situation='dm',target_id=${p.recipientId},
    model='kindroid',context_hash=${ctx.promptHash},finished_at=now(),updated_at=now() WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId}
    AND character_id=${p.characterId} AND id=${job.run_id} AND status='running' RETURNING id`);
  if(!updated.rows.length)err("PHOTO_OUTREACH_RUN_UNAVAILABLE");
  await tx.execute(sql`UPDATE echo_native_photo_outreach SET status='committed',message_id=${messageId},updated_at=now()
   WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${nativePhotoKey(p)} AND status='saved'`);
 });
}
async function run(p:NativePhotoPilot){
 let job=await readJob(p);
 if(job?.status==="saved"){await commit(p,job);return;}
 if(job?.status==="dispatching"){
  if(Date.now()-new Date(job.updated_at).getTime()>180_000)await finish(p,job,"uncertain","PHOTO_OUTREACH_UNCONFIRMED");
  return;
 }
 if(job&&job.status!=="reserved")return;
 const ctx=await getContext(p);
 if(!ctx)return;
 if(!job){
  const reservation=await reserveDryRun(p.ownerId,p.characterId,nativePhotoKey(p),ctx.revision,p.universeId,"dm");
  if(reservation.kind!=="created")return;
  const inserted=await db.execute(sql`INSERT INTO echo_native_photo_outreach
   (owner_id,universe_id,character_id,recipient_id,job_key,run_id,photo_id,journal_id,kin_id,media_ref,thread_hash,prompt_hash,status)
   VALUES(${p.ownerId},${p.universeId},${p.characterId},${p.recipientId},${nativePhotoKey(p)},${Number(reservation.runId)},${p.photoId}::uuid,
    ${p.journalId}::uuid,${ctx.kinId},${ctx.photo.path},${ctx.threadHash},${ctx.promptHash},'reserved') ON CONFLICT DO NOTHING RETURNING job_key`);
  if(!inserted.rows.length)return;
  job=await readJob(p);
 }
 if(!job)return;
 if(!matches(job,ctx)){await finish(p,job,"blocked","PHOTO_OUTREACH_CONTEXT_CHANGED");return;}
 let dispatched=false;
 try{
  const provider=kindroidDmProvider(ctx.prompt,ctx.kinId,"",undefined,"dm",p.characterId,{
   beforeSend:async(payload)=>{
    const fresh=await getContext(p);
    if(!fresh||!matches(job!,fresh)||photoHash(payload)!==job!.prompt_hash)err("PHOTO_OUTREACH_CONTEXT_CHANGED");
    const claimed=await db.execute(sql`UPDATE echo_native_photo_outreach SET status='dispatching',updated_at=now()
      WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${nativePhotoKey(p)} AND status='reserved' RETURNING job_key`);
    if(!claimed.rows.length)err("PHOTO_OUTREACH_ALREADY_DISPATCHED");
    dispatched=true;
   },
   rejected:async()=>{}, // Do not automatically resend this one-shot native prompt.
   saveReply:async(answer)=>{
    const stored=await db.execute(sql`UPDATE echo_native_photo_outreach SET status='saved',answer=${answer},updated_at=now()
     WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${nativePhotoKey(p)} AND status='dispatching' RETURNING job_key`);
    if(!stored.rows.length)err("PHOTO_OUTREACH_CHECKPOINT_FAILED");
   },
  });
  await provider.complete({system:"",context:"",outputSchema:{}});
 }catch{
  const current=await readJob(p);
  if(current?.status==="saved"){await commit(p,current);return;}
  if(dispatched&&current?.status==="dispatching")await finish(p,current,"uncertain","PHOTO_OUTREACH_UNCONFIRMED");
  else if(current?.status==="reserved")await finish(p,current,"failed","PHOTO_OUTREACH_PRE_DISPATCH_FAILED");
  return;
 }
 const current=await readJob(p);if(current?.status==="saved")await commit(p,current);
}
let active=false;
/** Off unless an exact, expiring one-shot is explicitly authorized. Does not enable unsolicited DMs generally. */
export async function scanNativePhotoOutreach(){
 const pilot=nativePhotoPilot();
 if(!pilot||active||!stillAuthorized(pilot))return;
 active=true;try{await run(pilot);}finally{active=false;}
}
