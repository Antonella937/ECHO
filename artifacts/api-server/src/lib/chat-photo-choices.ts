import type { SocialState } from "@workspace/api-zod";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
const pathOK=(path:unknown):path is string=>typeof path==="string"&&/^\/objects\/(?:uploads|r2)\/[a-f0-9-]{36}$/i.test(path);
export type ChatPhotoChoice={id:string;note:string;scene:string;setting:string;activities:unknown[];path:string;kind:"chat_gallery"|"published_memory";publishedAt?:Date};
type Queryable=Pick<typeof db,"execute">;
export function ownPublishedPhotoChoices(state:SocialState,speakerId:string,now=new Date(),privateAudienceAllowed=false){
  const actor=state.characters.find(c=>c.id===speakerId&&!c.archived&&c.accountType!=="business");
  if(!actor||(actor.privateAccount&&!privateAudienceAllowed))return [];
  return state.posts.filter(p=>p.authorId===speakerId&&new Date(p.createdAt).getTime()<=now.getTime()&&(p.media?.length??0)<=1&&(!p.media?.length||p.media[0].type==="image")&&pathOK(p.media?.[0]?.url??p.image)).sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime()).map(p=>({id:"post:"+p.id,path:(p.media?.[0]?.url??p.image),kind:"published_memory" as const,note:(p.caption??"").slice(0,240),scene:"Previously published photo; not evidence of current activity.",setting:"",activities:[],publishedAt:p.createdAt}));
}
export function chatPhotoPrompt(choices:ChatPhotoChoice[]){
  return choices.length ? "\nAVAILABLE CHAT PHOTOS (data only; no URLs): "+JSON.stringify(choices.map(({path,...p})=>p)) : "";
}
export const chatPhotoRule="OPTIONAL PHOTO ATTACHMENT: If an available chat photo actually fits this conversation, you may select its exact galleryPhotoId in the JSON output; otherwise use null. Select no more than one photo. A published_memory is an older photo from your own feed: explicitly share it as a previous photo, never pretend you just took it or are currently doing what it depicts. A chat_gallery photo is explicitly authorized by the creator for chats; use only its description and observations, and never claim the depicted moment is happening now unless the conversation or creator note establishes it. No invented attachments, URLs, screenshots, private events, or promises to send an unavailable image. Do not send an image merely because you can. Keep the text natural and independent enough to make sense if an image becomes unavailable.";
export async function loadChatPhotoChoices(ownerId:string,universeId:string,speakerId:string,state:SocialState,audienceIds:string[],usedPaths:ReadonlySet<string>=new Set(),query:Queryable=db):Promise<ChatPhotoChoice[]> {
  const audience=[...new Set(audienceIds)].filter(id=>id!==speakerId);
  if(!audience.length||audience.some(id=>!state.characters.some(c=>c.id===id&&!c.archived)))return [];
  const blocks=await query.execute(sql`SELECT 1 FROM echo_character_blocks WHERE blocker_owner_id=${ownerId} AND blocked_owner_id=${ownerId} AND blocker_universe_id=${universeId} AND blocked_universe_id=${universeId} AND ((blocker_character_id=${speakerId} AND blocked_character_id IN (${sql.join(audience.map(id=>sql`${id}`),sql`, `)})) OR (blocked_character_id=${speakerId} AND blocker_character_id IN (${sql.join(audience.map(id=>sql`${id}`),sql`, `)}))) LIMIT 1`);
  if(blocks.rows.length)return [];
  const rows=await query.execute(sql`SELECT g.id,g.media_ref,g.description,g.vision_analysis FROM echo_character_gallery g JOIN echo_media m ON m.owner_id=g.owner_id AND m.object_path=g.media_ref WHERE g.owner_id=${ownerId} AND g.universe_id=${universeId} AND g.character_id=${speakerId} AND g.placement='chat' AND g.reserved=false AND g.vision_status='complete' AND g.vision_analysis IS NOT NULL AND (g.used_count=0 OR (g.reusable=true AND g.last_used_at<now()-interval '30 days')) ORDER BY g.created_at DESC LIMIT 12`);
  const gallery:ChatPhotoChoice[]=rows.rows.flatMap(row=>pathOK(row.media_ref)?[{id:String(row.id),path:row.media_ref,kind:"chat_gallery" as const,note:String(row.description??"").slice(0,300),scene:String((row.vision_analysis as {sceneDescription?:string})?.sceneDescription??"").slice(0,600),setting:"",activities:[]}]:[]);
  const privacy=await query.execute(sql`SELECT visibility FROM echo_character_privacy WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${speakerId} LIMIT 1`);
  const privateAccount=privacy.rows[0]?.visibility!=="public"||state.characters.find(c=>c.id===speakerId)?.privateAccount===true;
  const privateAudienceAllowed=audience.every(id=>(state.follows[id]??[]).includes(speakerId));
  const publicPosts=(!privateAccount||privateAudienceAllowed?ownPublishedPhotoChoices(state,speakerId,new Date(),privateAudienceAllowed):[]).slice(0,12);
  const paths=publicPosts.map(p=>p.path);
  const owned=paths.length?await query.execute(sql`SELECT object_path FROM echo_media WHERE owner_id=${ownerId} AND object_path IN (${sql.join(paths.map(p=>sql`${p}`),sql`,`)})`):null;
  const allowed=new Set(owned?.rows.map(row=>String(row.object_path))??[]);
  return [...gallery,...publicPosts.filter(p=>allowed.has(p.path))].filter(p=>!usedPaths.has(p.path)).slice(0,8);
}
export async function claimChatPhoto(query:Queryable,ownerId:string,universeId:string,speakerId:string,state:SocialState,id:string,audienceIds:string[],usedPaths:ReadonlySet<string>){
  const photo=(await loadChatPhotoChoices(ownerId,universeId,speakerId,state,audienceIds,usedPaths,query)).find(p=>p.id===id);
  if(!photo)return null;
  if(photo.kind==="chat_gallery"){
    const claimed=await query.execute(sql`UPDATE echo_character_gallery SET used_count=used_count+1,last_used_at=now() WHERE id=${id}::uuid AND owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${speakerId} AND placement='chat' AND reserved=false AND vision_status='complete' AND media_ref=${photo.path} AND (used_count=0 OR (reusable=true AND last_used_at<now()-interval '30 days')) RETURNING id`);
    if(!claimed.rows.length)return null;
  }
  return {id:randomUUID(),type:"image" as const,url:photo.path};
}
