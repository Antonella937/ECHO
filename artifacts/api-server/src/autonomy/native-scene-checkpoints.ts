import {db} from "@workspace/db";
import {sql} from "drizzle-orm";
import {EngineError} from "../ai-engine/contracts";

// The checkpoint is local to an existing scene event and never creates a
// replacement turn. Ambiguous upstream results stay reserved for reconciliation.
export const nativeSceneCheckpointsEnabled=()=>process.env.ECHO_NATIVE_SCENE_CHECKPOINTS_ENABLED==="true";
type Scope={ownerId:string;universeId:string;sceneId:string;eventId:string};
export async function markNativeSceneReply(s:Scope){
 const result=await db.execute(sql`UPDATE echo_scene_events SET native_reply_state='dispatching' WHERE owner_id=${s.ownerId} AND universe_id=${s.universeId} AND scene_id=${s.sceneId} AND event_id=${s.eventId} AND text='' AND native_reply_state IS NULL RETURNING event_id`);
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
