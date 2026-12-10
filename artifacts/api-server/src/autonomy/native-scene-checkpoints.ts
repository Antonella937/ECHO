import {db} from "@workspace/db";
import {sql} from "drizzle-orm";
import {EngineError} from "../ai-engine/contracts";
import {verifiedNativeGroupReply,verifiedNativeGroupSend,type NativeHistoryItem} from "../ai-engine/native-group-history";
import {claimKindroidHistoryRead,backoffKindroidHistory} from "../lib/kindroid-history-budget";

// The checkpoint is local to an existing scene event and never creates a
// replacement turn. Ambiguous upstream results stay reserved for reconciliation.
export const nativeSceneCheckpointsEnabled=()=>process.env.ECHO_NATIVE_SCENE_CHECKPOINTS_ENABLED==="true";
type Scope={ownerId:string;universeId:string;sceneId:string;eventId:string};
export async function markNativeSceneReply(s:Scope,groupId:string,kinId:string){
 const result=await db.execute(sql`UPDATE echo_scene_events SET native_reply_state='dispatching',native_dispatch_at=now(),native_group_id=${groupId},native_kin_id=${kinId} WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND scene_id=${s.sceneId} AND event_id=${s.eventId} AND text='' AND native_reply_state IS NULL RETURNING event_id`);
 if(!result.rows.length)throw new EngineError("SCENE_NATIVE_REPLY_ALREADY_RESERVED",409);
}
export async function saveNativeSceneReply(s:Scope,text:string){
 if(!text.trim()||text.length>8000)throw new EngineError("SCENE_NATIVE_REPLY_INVALID",502);
 const result=await db.execute(sql`UPDATE echo_scene_events SET native_reply_state='saved',native_reply_text=${text} WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND scene_id=${s.sceneId} AND event_id=${s.eventId} AND native_reply_state='dispatching' AND text='' RETURNING event_id`);
 if(!result.rows.length)throw new EngineError("SCENE_NATIVE_CHECKPOINT_UNAVAILABLE",409);
}
export async function commitNativeSceneReply(s:Scope){
 return db.transaction(async tx=>{
  const scene=(await tx.execute(sql`SELECT status,participant_ids,turn_settings FROM echo_scenes WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND scene_id=${s.sceneId} FOR UPDATE`)).rows[0];
  if(scene?.status!=='active')return false;
  const event=(await tx.execute(sql`SELECT actor_id,native_reply_text,native_reply_state,text FROM echo_scene_events WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND scene_id=${s.sceneId} AND event_id=${s.eventId} FOR UPDATE`)).rows[0];
  if(event?.native_reply_state==='committed')return true;
  if(event?.native_reply_state!=='saved'||typeof event.native_reply_text!=='string'||event.text!==''||!Array.isArray(scene.participant_ids)||!scene.participant_ids.includes(event.actor_id))return false;
  const turn=(scene.turn_settings??{}) as {nextCharacterId?:string|null;order?:string[];cursor?:number};
  if(turn.nextCharacterId&&turn.nextCharacterId!==event.actor_id)return false;
  const latest=(await tx.execute(sql`SELECT event_id FROM echo_scene_events WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND scene_id=${s.sceneId} ORDER BY created_at DESC,event_id DESC LIMIT 1`)).rows[0];
  if(latest?.event_id!==s.eventId)return false;
  const next={...turn,nextCharacterId:null,cursor:turn.order?.length?((turn.order.indexOf(String(event.actor_id))+1)%turn.order.length):0};
  await tx.execute(sql`UPDATE echo_scene_events SET text=native_reply_text,native_reply_text=NULL,native_reply_state='committed' WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND scene_id=${s.sceneId} AND event_id=${s.eventId}`);
  await tx.execute(sql`UPDATE echo_scenes SET turn_settings=${JSON.stringify(next)}::jsonb,updated_at=now() WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND scene_id=${s.sceneId}`);
  return true;
 });
}
export async function recoverSavedNativeSceneReplies(){
 if(!nativeSceneCheckpointsEnabled())return;
 const rows=await db.execute(sql`SELECT e.owner_id,e.universe_id,e.scene_id,e.event_id FROM echo_scene_events e JOIN echo_universes u USING(owner_id,universe_id) JOIN echo_scenes s USING(owner_id,universe_id,scene_id) WHERE e.native_reply_state='saved' AND u.archived_at IS NULL AND u.deleted_at IS NULL AND s.status='active' ORDER BY e.created_at LIMIT 5`);
 for(const row of rows.rows)await commitNativeSceneReply({ownerId:String(row.owner_id),universeId:String(row.universe_id),sceneId:String(row.scene_id),eventId:String(row.event_id)}).catch(()=>{});
}

export async function recoverUnconfirmedNativeSceneTurn(){
 if(!nativeSceneCheckpointsEnabled()||!process.env.ECHO_KINDROID_API_KEY)return;
 const pending=await db.execute(sql`SELECT e.owner_id,e.universe_id,e.scene_id,e.event_id,e.actor_id,e.native_group_id,e.native_kin_id,e.native_payload,e.native_dispatch_at,e.native_reply_state,e.native_delivery_state FROM echo_scene_events e JOIN echo_scenes s USING(owner_id,universe_id,scene_id) JOIN echo_universes u USING(owner_id,universe_id) WHERE s.status='active' AND u.archived_at IS NULL AND u.deleted_at IS NULL AND e.native_dispatch_at<now()-interval '3 minutes' AND e.native_group_id=s.turn_settings->>'kindroidGroupId' AND (e.native_reply_state='dispatching' OR e.native_delivery_state IN ('dispatching','uncertain')) ORDER BY e.native_dispatch_at LIMIT 10`);
 for(const row of pending.rows){
  if(typeof row.native_group_id!=='string'||!/^[-\w]{10,120}$/.test(row.native_group_id))continue;
  const scope={ownerId:String(row.owner_id),universeId:String(row.universe_id),sceneId:String(row.scene_id),eventId:String(row.event_id)};
  const dispatchAt=new Date(String(row.native_dispatch_at)).getTime();
  if(!Number.isFinite(dispatchAt))continue;
  if(row.native_reply_state==='dispatching'){
   const link=await db.execute(sql`SELECT 1 FROM echo_kindroid_character_links WHERE owner_id=${scope.ownerId} AND universe_id=${scope.universeId} AND character_id=${String(row.actor_id)} AND kin_id=${String(row.native_kin_id)} AND enabled=true`);
   if(!link.rows.length)continue;
  }
  if(!await claimKindroidHistoryRead())return;
  try{
   const url=new URL("https://api.kindroid.ai/v1/get-chat-messages");
   url.searchParams.set("group_id",row.native_group_id);url.searchParams.set("limit","100");url.searchParams.set("start_after_timestamp",String(Math.floor(dispatchAt/1000)-2));
   const response=await fetch(url,{headers:{Authorization:"Bearer "+process.env.ECHO_KINDROID_API_KEY},signal:AbortSignal.timeout(15000)});
   if(!response.ok){await backoffKindroidHistory(response);return;}
   const data=await response.json() as {messages?:NativeHistoryItem[];pagination?:{hasMore?:boolean}};
   if(!Array.isArray(data.messages)||data.pagination?.hasMore)return;
   if(row.native_reply_state==='dispatching'&&typeof row.native_kin_id==='string'){
    const answer=verifiedNativeGroupReply(data.messages,row.native_kin_id,dispatchAt);
    if(answer){await saveNativeSceneReply(scope,answer);await commitNativeSceneReply(scope);}
   }else if(typeof row.native_payload==='string'&&verifiedNativeGroupSend(data.messages,row.native_payload,dispatchAt)){
    await db.execute(sql`UPDATE echo_scene_events SET native_delivery_state='sent',native_payload=NULL WHERE owner_id=${scope.ownerId} AND universe_id=${scope.universeId} AND scene_id=${scope.sceneId} AND event_id=${scope.eventId} AND native_delivery_state IN ('dispatching','uncertain') AND native_group_id=${row.native_group_id}`);
   }
  }catch{/* Keep the original receipt for a later verified read. */}
  return;
 }
}
