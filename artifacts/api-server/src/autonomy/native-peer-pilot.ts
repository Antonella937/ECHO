import {randomUUID} from "node:crypto";
import {db} from "@workspace/db";
import {sql} from "drizzle-orm";
import {SaveUniverseBody,type CharacterDecision} from "@workspace/api-zod";
import {readUniverse,writeUniverse} from "../lib/universeRepository";
import {kindroidPeerGroupProvider} from "../ai-engine/kindroid";
import {sendKindroidSocialGroupContext,withGroupLock} from "../ai-engine/kindroid-social-group";
import {orderedBridgeKinId} from "../ai-engine/echo-bridge-dm";
import {MAR,NOAH,PEER_GROUP,peerPilot,peerJobKey,peerThreadHash,peerContext,peerAnswer,peerHash,type PeerPilot} from "../ai-engine/native-peer-pilot-policy";
import {AUTONOMY_LIVE_EXECUTION_ENABLED,isAutonomyOwnerAuthorized} from "./constants";
import {reserveDryRun} from "./repository";
import {applyAutonomyDecision} from "./executor";

type Job={phase:number;status:string;thread_hash:string;run_id:number|null;answer:string|null;updated_at:Date|string};
type Query=Pick<typeof db,"execute">;
const scope=(p:PeerPilot,characterId:string)=>({...p,characterId});
const runKey=(p:PeerPilot,phase:number)=>"native-peer-pilot:"+peerJobKey(p)+":"+phase;
const actor=(phase:number)=>phase===0?MAR:NOAH;
const receiver=(phase:number)=>phase===0?NOAH:MAR;
function enabled(p:PeerPilot){
 const current=peerPilot();
 return !!current&&peerJobKey(current)===peerJobKey(p)&&AUTONOMY_LIVE_EXECUTION_ENABLED&&isAutonomyOwnerAuthorized(p.ownerId);
}
async function allowed(q:Query,p:PeerPilot,ownRun:number|null=null){
 if(!enabled(p))return false;
 const mar=orderedBridgeKinId(scope(p,MAR)),noah=orderedBridgeKinId(scope(p,NOAH));
 if(!mar||!noah||mar===noah)return false;
 const result=await q.execute(sql`SELECT 1 FROM echo_ai_autonomy_owners o
 JOIN echo_kindroid_character_links m ON m.owner_id=o.owner_id AND m.universe_id=${p.universeId} AND m.character_id=${MAR} AND m.enabled=true AND m.kin_id=${mar}
 JOIN echo_kindroid_character_links n ON n.owner_id=o.owner_id AND n.universe_id=${p.universeId} AND n.character_id=${NOAH} AND n.enabled=true AND n.kin_id=${noah}
 JOIN echo_character_dm_permissions pm ON pm.owner_id=o.owner_id AND pm.universe_id=m.universe_id AND pm.character_id=m.character_id AND pm.enabled=true AND ${NOAH}=ANY(pm.allowed_peer_ids)
 JOIN echo_character_dm_permissions pn ON pn.owner_id=o.owner_id AND pn.universe_id=n.universe_id AND pn.character_id=n.character_id AND pn.enabled=true AND ${MAR}=ANY(pn.allowed_peer_ids)
 WHERE o.owner_id=${p.ownerId} AND o.kill_switch_engaged=false
 AND NOT EXISTS (SELECT 1 FROM echo_scenes s WHERE s.owner_id=o.owner_id AND s.universe_id=m.universe_id AND s.status='active' AND (s.participant_ids ? ${MAR} OR s.participant_ids ? ${NOAH}))
 AND NOT EXISTS (SELECT 1 FROM echo_dm_request_decisions d WHERE d.owner_id=o.owner_id AND d.universe_id=m.universe_id AND d.status='blocked' AND ((d.actor_id=${MAR} AND d.sender_id=${NOAH}) OR (d.actor_id=${NOAH} AND d.sender_id=${MAR})))
 AND NOT EXISTS (SELECT 1 FROM echo_character_blocks b WHERE b.blocker_owner_id=o.owner_id AND b.blocked_owner_id=o.owner_id AND b.blocker_universe_id=m.universe_id AND b.blocked_universe_id=m.universe_id AND ((b.blocker_character_id=${MAR} AND b.blocked_character_id=${NOAH}) OR (b.blocker_character_id=${NOAH} AND b.blocked_character_id=${MAR})))
 AND NOT EXISTS (SELECT 1 FROM echo_ai_autonomy_runs r WHERE r.owner_id=o.owner_id AND r.universe_id=m.universe_id AND r.character_id IN (${MAR},${NOAH}) AND r.status='running' AND r.id<>COALESCE(${ownRun}::integer,-1) AND r.updated_at>now()-interval '15 minutes')
 LIMIT 1 FOR SHARE OF o,m,n,pm,pn`);
 return result.rows.length===1;
}
async function context(p:PeerPilot,ownRun:number|null=null){
 if(!await allowed(db,p,ownRun))return;
 const snapshot=await readUniverse(p.ownerId,p.universeId);
 if((snapshot.state as {settings?:{autonomyPaused?:boolean}}|null)?.settings?.autonomyPaused)return;
 const parsed=SaveUniverseBody.safeParse({state:snapshot.state,expectedRevision:snapshot.revision});
 if(!parsed.success)return;
 const state=parsed.data.state,hash=peerThreadHash(state,p);
 if(!hash)return;
 return {state,revision:snapshot.revision,hash};
}
async function readJob(p:PeerPilot){
 const q=await db.execute(sql`SELECT phase,status,thread_hash,run_id,answer,updated_at FROM echo_native_peer_pilot WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${peerJobKey(p)}`);
 return q.rows[0] as Job|undefined;
}
async function change(p:PeerPilot,j:Job,status:string,answer:string|null=null){
 const r=await db.execute(sql`UPDATE echo_native_peer_pilot SET status=${status},answer=${answer},updated_at=now() WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${peerJobKey(p)} AND phase=${j.phase} AND status=${j.status} RETURNING job_key`);
 return r.rows.length===1;
}
async function stop(p:PeerPilot,j:Job,status:"blocked"|"uncertain",code:string){
 await db.transaction(async tx=>{
  const result=await tx.execute(sql`UPDATE echo_native_peer_pilot SET status=${status},error_code=${code},updated_at=now() WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${peerJobKey(p)} AND phase=${j.phase} AND status=${j.status} RETURNING job_key`);
  if(result.rows.length&&j.run_id)await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='provider_failed',last_error_code=${code},finished_at=now(),updated_at=now() WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND id=${j.run_id} AND character_id=${actor(j.phase)} AND status='running'`);
 });
}
async function deliver(p:PeerPilot,j:Job){
 if(!j.answer||!j.run_id||j.phase>1)return;
 const ctx=await context(p,j.run_id);
 if(!ctx)return; // permission or pending unrelated turn: keep checkpoint, never regenerate
 if(ctx.hash!==j.thread_hash){await stop(p,j,"blocked","PEER_THREAD_CHANGED");return;}
 const decision:CharacterDecision={action:"draft",situation:"dm",text:j.answer,reason:"Native private peer DM",suggestedDelayMinutes:0,galleryPhotoId:null,reaction:null,contextSections:[]};
 const messageId="peer_pilot_"+peerHash(peerJobKey(p)+":"+j.phase).slice(0,40);
 let first=true;
 const mutation=applyAutonomyDecision(ctx.state,actor(j.phase),{situation:"dm",recipientId:receiver(j.phase),reasonCode:"OPPORTUNITY_SELECTED",reason:"Authorized native peer pilot",localHour:0,timezone:"UTC"},decision,new Date(),()=>{if(first){first=false;return messageId;}return randomUUID();});
 const nextHash=peerThreadHash(mutation.state,p);
 if(!mutation.changed||!nextHash||!mutation.state.messages.some(m=>m.id===messageId))throw Error("PEER_MUTATION_INVALID");
 await writeUniverse(p.ownerId,mutation.state as unknown as Record<string,unknown>,ctx.revision,p.universeId,async tx=>{
  const row=await tx.execute(sql`SELECT 1 FROM echo_native_peer_pilot WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${peerJobKey(p)} AND phase=${j.phase} AND status='saved' FOR UPDATE`);
  if(!row.rows.length||!await allowed(tx,p,j.run_id))throw Error("PEER_SCOPE_CHANGED");
  const run=await tx.execute(sql`UPDATE echo_ai_autonomy_runs SET status='executed',action='draft',situation='dm',target_id=${receiver(j.phase)},model='kindroid',context_hash=${j.thread_hash},finished_at=now(),updated_at=now() WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND id=${j.run_id} AND character_id=${actor(j.phase)} AND status='running' RETURNING id`);
  if(!run.rows.length)throw Error("PEER_RUN_UNAVAILABLE");
  await tx.execute(sql`UPDATE echo_native_peer_pilot SET phase=phase+1,status=${j.phase===1?"committed":"ready"},thread_hash=${nextHash},answer=NULL,run_id=NULL,updated_at=now() WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${peerJobKey(p)} AND phase=${j.phase} AND status='saved'`);
 });
}
async function run(p:PeerPilot){
 let j=await readJob(p);
 if(j?.status==="saved"){await deliver(p,j);return;}
 if(j?.status==="dispatching"||j?.status==="context_dispatching"){
  if(Date.now()-new Date(j.updated_at).getTime()>180000)await stop(p,j,"uncertain","PEER_DISPATCH_UNCONFIRMED");
  return;
 }
 if(j&&!(j.status==="reserved"||j.status==="ready"))return;
 const ctx=await context(p,j?.run_id??null);
 if(!ctx)return;
 if(!j){
  await db.execute(sql`INSERT INTO echo_native_peer_pilot(owner_id,universe_id,job_key,source_id,status,thread_hash) VALUES(${p.ownerId},${p.universeId},${peerJobKey(p)},${p.sourceId},'reserved',${ctx.hash}) ON CONFLICT DO NOTHING`);
  j=await readJob(p);
 }
 if(!j||j.phase>1)return;
 if(j.thread_hash!==ctx.hash){await stop(p,j,"blocked","PEER_THREAD_CHANGED");return;}
 if(!j.run_id){
  const reservation=await reserveDryRun(p.ownerId,actor(j.phase),runKey(p,j.phase),ctx.revision,p.universeId,"dm");
  if(reservation.kind!=="created")return;
  const stored=await db.execute(sql`UPDATE echo_native_peer_pilot SET run_id=${Number(reservation.runId)},updated_at=now() WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND job_key=${peerJobKey(p)} AND phase=${j.phase} AND status=${j.status} AND run_id IS NULL RETURNING job_key`);
  if(!stored.rows.length)return;
  j=await readJob(p);
 }
 if(!j||!j.run_id)return;
 if(j.status==="reserved"){
  const fresh=await context(p,j.run_id);
  if(!fresh||fresh.hash!==j.thread_hash)return;
  if(!await change(p,j,"context_dispatching"))return;
  const pending={...j,status:"context_dispatching"};
  try{await sendKindroidSocialGroupContext(PEER_GROUP,peerContext);}
  catch{await stop(p,pending,"uncertain","PEER_CONTEXT_UNCONFIRMED");return;}
  if(!await change(p,pending,"ready"))return;
  j={...j,status:"ready"};
 }
 if(j.status!=="ready")return;
 const turn=j,kin=orderedBridgeKinId(scope(p,actor(turn.phase)));
 if(!kin)return;
 let dispatched=false;
 try{
  const provider=kindroidPeerGroupProvider(PEER_GROUP,kin,actor(turn.phase),fetch,true,async()=>{
   const fresh=await context(p,turn.run_id);
   if(!fresh||fresh.hash!==turn.thread_hash)throw Error("PEER_SCOPE_CHANGED");
   if(!await change(p,turn,"dispatching"))throw Error("PEER_ALREADY_DISPATCHED");
   dispatched=true;
  });
  const output=await provider.complete({system:"",context:"",outputSchema:{}});
  const answer=peerAnswer(output.text);
  if(!answer){await stop(p,{...turn,status:"dispatching"},"blocked","PEER_INVALID_ANSWER");return;}
  if(!await change(p,{...turn,status:"dispatching"},"saved",answer))return;
 }catch{
  if(dispatched)await stop(p,{...turn,status:"dispatching"},"uncertain","PEER_GENERATION_UNCONFIRMED");
  else await stop(p,turn,"blocked","PEER_PRE_DISPATCH_FAILED");
  return;
 }
 const current=await readJob(p);if(current?.status==="saved")await deliver(p,current);
}
let active=false;
export async function scanNativePeerPilot(){
 const p=peerPilot();if(!p||active||!enabled(p))return;
 active=true;try{await withGroupLock(PEER_GROUP,()=>run(p));}finally{active=false;}
}
