import {db,echoUniversesTable} from "@workspace/db";
import {and,eq,sql} from "drizzle-orm";
import {SaveUniverseBody} from "@workspace/api-zod";
import {createHash} from "node:crypto";
import {cameraScene} from "./dm-camera-policy";
import {existingPhotoIntent} from "./dm-gallery-selection";
import {canGenerateImages} from "../lib/imageGenerationAccess";
import {paidImageGenerationActivated} from "../lib/imageGenerationActivation";
import {generateCharacterImage} from "../lib/imageGenerationService";
import {buildCharacterImagePrompt} from "../lib/imagePromptBuilder";
import {spendCredits,refundCredits} from "../lib/creditWallet";
import {isAutonomyLiveExecutionEnabled,isAutonomyOwnerAuthorized} from "./constants";
type Query=Pick<typeof db,"execute">;
type Scope={ownerId:string;universeId:string;groupId:string;messageId:string;characterId:string};
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const enabled=(ownerId:string)=>process.env.ECHO_NARRATED_DM_PHOTOS_OWNER_ID===ownerId&&!!process.env.ECHO_NARRATED_NATIVE_PHOTOS_CUTOVER_AT&&isAutonomyLiveExecutionEnabled()&&isAutonomyOwnerAuthorized(ownerId);
export async function enqueueGroupCamera(q:Query,p:Scope,body:string,audience:string[]){
 if(!enabled(p.ownerId)||existingPhotoIntent(body)||!cameraScene(body))return;
 await q.execute(sql`INSERT INTO echo_group_camera_jobs(owner_id,universe_id,group_id,message_id,character_id,body_hash,audience)
 SELECT ${p.ownerId},${p.universeId},${p.groupId},${p.messageId},${p.characterId},${hash(body)},${JSON.stringify([...new Set(audience)].sort())}::jsonb
 WHERE EXISTS(SELECT 1 FROM echo_character_camera_preferences WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND character_id=${p.characterId} AND generation_enabled=true)
 ON CONFLICT DO NOTHING`);
}
async function load(q:Query,p:Scope){
 const r=await q.execute(sql`SELECT j.status,j.body_hash,j.audience,m.body,m.attachments,g.participant_ids,u.state
 FROM echo_group_camera_jobs j JOIN echo_group_messages m ON m.owner_id=j.owner_id AND m.universe_id=j.universe_id AND m.group_id=j.group_id AND m.id=j.message_id AND m.sender_id=j.character_id
 JOIN echo_group_conversations g ON g.owner_id=j.owner_id AND g.universe_id=j.universe_id AND g.id=j.group_id
 JOIN echo_universes u ON u.owner_id=j.owner_id AND u.universe_id=j.universe_id
 JOIN echo_character_camera_preferences p ON p.owner_id=j.owner_id AND p.universe_id=j.universe_id AND p.character_id=j.character_id
 JOIN echo_ai_autonomy_owners o ON o.owner_id=j.owner_id
 JOIN echo_kindroid_character_links k ON k.owner_id=j.owner_id AND k.universe_id=j.universe_id AND k.character_id=j.character_id
 WHERE j.owner_id=${p.ownerId} AND j.universe_id=${p.universeId} AND j.group_id=${p.groupId} AND j.message_id=${p.messageId} AND j.character_id=${p.characterId}
 AND g.kindroid_group_id IS NOT NULL AND g.participant_ids ? j.character_id AND p.generation_enabled=true AND o.kill_switch_engaged=false AND k.enabled=true
 AND u.archived_at IS NULL AND u.deleted_at IS NULL AND coalesce(u.state->'settings'->>'autonomyPaused','false')<>'true'
 AND NOT EXISTS(SELECT 1 FROM echo_character_blocks b WHERE b.blocker_owner_id=j.owner_id AND b.blocked_owner_id=j.owner_id AND b.blocker_universe_id=j.universe_id AND b.blocked_universe_id=j.universe_id AND ((b.blocker_character_id=j.character_id AND g.participant_ids ? b.blocked_character_id) OR (b.blocked_character_id=j.character_id AND g.participant_ids ? b.blocker_character_id))) LIMIT 1`);
 const row=r.rows[0];
 if(!row||!Array.isArray(row.audience)||!Array.isArray(row.participant_ids)||JSON.stringify([...row.participant_ids].sort())!==JSON.stringify(row.audience)||typeof row.body!=="string"||hash(row.body)!==row.body_hash||Array.isArray(row.attachments)&&row.attachments.some(a=>a&&typeof a==="object"&&a.type==="image"))return;
 const state=SaveUniverseBody.shape.state.safeParse(row.state);if(!state.success)return;
 const sender=state.data.characters.find(c=>c.id===p.characterId&&!c.archived);
 if(!sender||!row.audience.every(id=>state.data.characters.some(c=>c.id===id&&!c.archived)))return;
 const scene=existingPhotoIntent(row.body)?null:cameraScene(row.body);
 if(!scene)return;
 return {sender,scene,status:row.status};
}
async function status(q:Query,p:Scope,from:string,to:string){
 const r=await q.execute(sql`UPDATE echo_group_camera_jobs SET status=${to},updated_at=now() WHERE owner_id=${p.ownerId} AND universe_id=${p.universeId} AND group_id=${p.groupId} AND message_id=${p.messageId} AND status=${from} RETURNING message_id`);
 return r.rows.length===1;
}
export async function scanGroupCamera(){
 const ownerId=process.env.ECHO_NARRATED_DM_PHOTOS_OWNER_ID;
 if(!ownerId||!enabled(ownerId)||!canGenerateImages(ownerId)||!paidImageGenerationActivated()||!process.env.FAL_KEY)return;
 const q=await db.execute(sql`SELECT universe_id,group_id,message_id,character_id FROM echo_group_camera_jobs WHERE owner_id=${ownerId} AND status='pending' AND created_at>now()-interval '30 minutes' ORDER BY created_at LIMIT 1`);
 const r=q.rows[0];if(!r)return;
 const p={ownerId,universeId:String(r.universe_id),groupId:String(r.group_id),messageId:String(r.message_id),characterId:String(r.character_id)};
 const context=await load(db,p);if(!context){await status(db,p,"pending","skipped");return;}
 const {sender,scene}=context;
 const selfie=/\bselfie\b/i.test(scene);
 const ref=selfie?[sender.avatar,...(sender.identity?.referenceImages??[])].find(x=>typeof x==="string"&&/^\/objects\/(?:uploads|r2)\/[a-f0-9-]{36}$/i.test(x)):undefined;
 if(selfie&&!ref){await status(db,p,"pending","skipped");return;}
 const key="group-camera:"+hash(JSON.stringify(p));
 const claimed=await db.transaction(async tx=>{
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ownerId}),482906)`);
  const count=await tx.execute(sql`SELECT count(*)::int AS attempts FROM echo_dm_camera_attempts WHERE owner_id=${ownerId} AND created_at>=now()-interval '24 hours'`);
  if(Number(count.rows[0]?.attempts)>=1)return false;
  if(!await status(tx,p,"pending","processing"))return false;
  const attempt=await tx.execute(sql`INSERT INTO echo_dm_camera_attempts(owner_id,universe_id,message_id) VALUES(${ownerId},${p.universeId},${key}) ON CONFLICT DO NOTHING RETURNING message_id`);
  if(!attempt.rows.length)throw Error("CAMERA_ATTEMPT_EXISTS");
  return true;
 });
 if(!claimed)return;
 let delivered=false,charged=false;
 try{
  const fresh=await load(db,p);if(!fresh||fresh.status!=="processing"||fresh.scene!==scene)return;
  const debit=await spendCredits(ownerId,"photo",1,key);charged=debit.charged;if(!charged)return;
  const prompt=selfie?buildCharacterImagePrompt({name:sender.name,scene:"Candid smartphone selfie, not a phone screen. "+scene,style:"phone",identity:sender.identity??{}}):"Candid photograph from the photographer's viewpoint. "+scene;
  const image=await generateCharacterImage({ownerId,universeId:p.universeId,characterId:p.characterId,preparedPrompt:prompt,style:"phone",referencePaths:ref?[ref]:[]});
  delivered=await db.transaction(async tx=>{
   await tx.execute(sql`SELECT id FROM echo_group_conversations WHERE owner_id=${ownerId} AND universe_id=${p.universeId} AND id=${p.groupId} FOR UPDATE`);
   await tx.execute(sql`SELECT 1 FROM echo_character_camera_preferences WHERE owner_id=${ownerId} AND universe_id=${p.universeId} AND character_id=${p.characterId} FOR SHARE`);
   const current=await load(tx,p);if(!current||current.status!=="processing"||current.scene!==scene||!enabled(ownerId))return false;
   const attachment={id:"camera-"+p.messageId,type:"image",url:image.objectPath,mimeType:image.mimeType};
   const updated=await tx.execute(sql`UPDATE echo_group_messages SET attachments=coalesce(attachments,'[]'::jsonb)||${JSON.stringify([attachment])}::jsonb WHERE owner_id=${ownerId} AND universe_id=${p.universeId} AND group_id=${p.groupId} AND id=${p.messageId} AND sender_id=${p.characterId} AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(attachments,'[]'::jsonb)) a WHERE a->>'type'='image') RETURNING id`);
   if(!updated.rows.length)return false;
   await tx.execute(sql`INSERT INTO echo_character_gallery(owner_id,universe_id,character_id,media_ref,description,placement,reserved,reusable,used_count,last_used_at,vision_status) VALUES(${ownerId},${p.universeId},${p.characterId},${image.objectPath},${scene.slice(0,500)},'chat',true,false,1,now(),'pending')`);
   if(!await status(tx,p,"processing","attached"))throw Error("CAMERA_JOB_CHANGED");
   return true;
  });
 }finally{
  if(!delivered){if(charged)await refundCredits(ownerId,key).catch(()=>{});await status(db,p,"processing","uncertain").catch(()=>{});}
 }
}
