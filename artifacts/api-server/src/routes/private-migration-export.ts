import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middlewares/requireAuth";
import { readUniverse } from "../lib/universeRepository";
import { db, echoCharacterGalleryTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
const input=z.object({universeId:z.string().min(1).max(160),characterIds:z.array(z.string().min(1).max(160)).min(1).max(100),confirm:z.literal("EXPORT_SELECTED_PRIVATE_UNIVERSE")}).strict();
type Row=Record<string,unknown>;
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.filter((x):x is Row=>!!x&&typeof x==="object"&&!Array.isArray(x)):[];
const pick=(r:Row,fields:string[])=>Object.fromEntries(fields.filter(k=>Object.hasOwn(r,k)).map(k=>[k,r[k]]));
export const privateMigrationExportRouter=Router();
// Explicitly owner-approved, read-only metadata export. No provider credentials,
// billing records, active jobs, raw state, or unrelated universe contents.
privateMigrationExportRouter.post("/private-migration/export",requireAuth,async(req,res)=>{
 res.setHeader("Cache-Control","private, no-store");
 if(process.env.ECHO_PRIVATE_MIGRATION_EXPORT_ENABLED!=="true"){res.status(404).json({error:"NOT_AVAILABLE"});return;}
 const p=input.safeParse(req.body),owner=req.userId;
 if(!p.success||!owner){res.status(400).json({error:"INVALID_EXPORT"});return;}
 if(owner!==process.env.ECHO_PRIVATE_APP_OWNER_ID||p.data.universeId!==process.env.ECHO_PRIVATE_APP_UNIVERSE_ID){res.status(403).json({error:"SCOPE_MISMATCH"});return;}
 try{
  const snapshot=await readUniverse(owner,p.data.universeId);
  if(!snapshot.state){res.status(404).json({error:"UNIVERSE_NOT_FOUND"});return;}
  const raw=snapshot.state as Row,selected=new Set(p.data.characterIds);
  const characters=rows(raw.characters).filter(c=>typeof c.id==="string"&&selected.has(c.id)&&c.archived!==true);
  if(characters.length!==selected.size){res.status(422).json({error:"INVALID_SELECTION"});return;}
  const inScope=(id:unknown)=>typeof id==="string"&&selected.has(id);
  const privacy=await db.execute(sql`SELECT character_id,visibility FROM echo_character_privacy WHERE owner_id=${owner} AND universe_id=${p.data.universeId}`);
  const privacyById=new Map(privacy.rows.map(r=>[r.character_id,r.visibility]));
  const privacyReview=characters.filter(c=>privacyById.has(c.id)&&(privacyById.get(c.id)==="private")!==(c.privateAccount===true)).map(c=>({sourceId:c.id,reason:"Privacy sources disagree; more restrictive visibility retained"}));
  const closeLists=(raw.closeFriends||{}) as Row;
  function storyAudience(st:Row){
   if(st.closeFriendsOnly===true){
    const current=closeLists[String(st.authorId)],snapshot=st.allowedViewerIds===undefined?current:st.allowedViewerIds;
    if(!Array.isArray(current)||!Array.isArray(snapshot)||current.some(id=>typeof id!=="string")||snapshot.some(id=>typeof id!=="string"))return {audience:"unresolved"};
    return {audience:"close",audienceIds:[...new Set(current.filter(id=>inScope(id)&&snapshot.includes(id)))]};
   }
   if((st.closeFriendsOnly===undefined||st.closeFriendsOnly===false)&&(st.allowedViewerIds===undefined||Array.isArray(st.allowedViewerIds)&&st.allowedViewerIds.length===0))return {audience:"all"};
   return {audience:"unresolved"};
  }
  const posts=rows(raw.posts).filter(p=>inScope(p.authorId));
  const postIds=new Set(posts.map(p=>p.id));
  const links=await db.execute(sql`SELECT character_id,kin_id FROM echo_kindroid_character_links WHERE owner_id=${owner} AND universe_id=${p.data.universeId} AND enabled=true`);
  const overrides=await db.execute(sql`SELECT character_id FROM echo_character_engine_overrides WHERE owner_id=${owner} AND universe_id=${p.data.universeId} AND engine='kyrune'`);
  const bindings=links.rows.filter(r=>inScope(r.character_id)).map(r=>({sourceId:r.character_id,nativeKinId:r.kin_id}));
  const secondaryIds=overrides.rows.filter(r=>inScope(r.character_id)).map(r=>r.character_id);
  // Read stored data only; never trigger history reconciliation or generation.
  const groupResult=await db.execute(sql`SELECT id,name,participant_ids AS "participantIds",avatar,wallpaper_url AS "wallpaperUrl",scene_observer_enabled AS "observer" FROM echo_group_conversations WHERE owner_id=${owner} AND universe_id=${p.data.universeId} ORDER BY id LIMIT 1001`);
  const sceneResult=await db.execute(sql`SELECT scene_id AS "id",title,premise,canon,participant_ids AS "participantIds",status FROM echo_scenes WHERE owner_id=${owner} AND universe_id=${p.data.universeId} ORDER BY scene_id LIMIT 1001`);
  if(groupResult.rows.length>1000||sceneResult.rows.length>1000){res.status(422).json({error:"EXPORT_LIMIT_EXCEEDED"});return;}
  const groups=groupResult.rows.filter(g=>Array.isArray(g.participantIds)&&g.participantIds.every(inScope));
  const scenes=sceneResult.rows.filter(g=>Array.isArray(g.participantIds)&&g.participantIds.every(inScope));
  const groupMessages:Row[]=[],sceneEvents:Row[]=[];
  for(const g of groups){
   const result=await db.execute(sql`SELECT id,group_id AS "groupId",sender_id AS "senderId",body AS text,attachments,read_by AS "readBy",quote_message_id AS "quoteMessageId",pinned_at AS "pinnedAt",created_at AS "createdAt" FROM echo_group_messages WHERE owner_id=${owner} AND universe_id=${p.data.universeId} AND group_id=${g.id} ORDER BY created_at,id LIMIT 1001`);
   if(result.rows.length>1000||groupMessages.length+result.rows.length>10000){res.status(422).json({error:"EXPORT_LIMIT_EXCEEDED"});return;}
   groupMessages.push(...result.rows);
  }
  for(const g of scenes){
   const result=await db.execute(sql`SELECT event_id AS id,scene_id AS "sceneId",actor_id AS "actorId",visibility,audience_ids AS "audienceIds",text,photo_path AS "photoPath",created_at AS "createdAt" FROM echo_scene_events WHERE owner_id=${owner} AND universe_id=${p.data.universeId} AND scene_id=${g.id} ORDER BY created_at,event_id LIMIT 1001`);
   if(result.rows.length>1000||sceneEvents.length+result.rows.length>10000){res.status(422).json({error:"EXPORT_LIMIT_EXCEEDED"});return;}
   sceneEvents.push(...result.rows);
  }
  const gallery=await db.select().from(echoCharacterGalleryTable).where(and(eq(echoCharacterGalleryTable.ownerId,owner),eq(echoCharacterGalleryTable.universeId,p.data.universeId))).limit(1001);
  if(gallery.length>1000){res.status(422).json({error:"EXPORT_LIMIT_EXCEEDED"});return;}
  const characterGallery=gallery.filter(g=>inScope(g.characterId)).map(g=>pick(g as unknown as Row,["id","characterId","mediaRef","description","placement","reusable","reserved","createdAt"]));
  // Secret entries are creator-owned, but must stay attached to their original
  // fictional identity. Never export PINs, provider configuration or tokens.
  const secret=await db.execute(sql`SELECT character_id AS "characterId",state FROM echo_phone_secret WHERE owner_id=${owner} AND universe_id=${p.data.universeId} LIMIT 101`);
  const hub=await db.execute(sql`SELECT character_id AS "characterId",state FROM echo_phone_hub WHERE owner_id=${owner} AND universe_id=${p.data.universeId} LIMIT 101`);
  const pulse=await db.execute(sql`SELECT state FROM echo_pulse_state WHERE owner_id=${owner} AND universe_id=${p.data.universeId} LIMIT 1`);
  const memory=await db.execute(sql`SELECT character_id AS "characterId",memory_id AS id,kind,content,target_id AS "targetId",occurred_at AS "createdAt" FROM echo_memory_archive WHERE owner_id=${owner} AND universe_id=${p.data.universeId} ORDER BY occurred_at,memory_id LIMIT 10001`);
  if(secret.rows.length>100||hub.rows.length>100||memory.rows.length>10000){res.status(422).json({error:"EXPORT_LIMIT_EXCEEDED"});return;}
  const phoneSecret=secret.rows.filter(r=>inScope(r.characterId)).map(r=>({characterId:r.characterId,folders:rows((r.state as Row)?.folders).map(f=>pick(f,["id","name"])),entries:rows((r.state as Row)?.entries).map(e=>pick(e,["id","folderId","title","text","mood","date","createdAt","updatedAt","signature"]))}));
  const phoneAlbums=hub.rows.filter(r=>inScope(r.characterId)).map(r=>({characterId:r.characterId,albums:rows((r.state as Row)?.albums).map(a=>pick(a,["id","name","photoIds","coverId"])),favorites:Array.isArray((r.state as Row)?.favorites)?(r.state as Row).favorites:[]}));
  const pulsePosts=rows((pulse.rows[0]?.state as Row)?.posts).filter(p=>inScope(p.characterId)).map(p=>pick(p,["id","characterId","text","date","parentId","quoteId","images","likedBy","repostedBy"]));
  const memoryArchive=memory.rows.filter(r=>inScope(r.characterId));
  // Library is owner-wide: include only tracks explicitly assigned to one
  // of the selected characters. Unassigned tracks require separate review.
  const music=await db.execute(sql`SELECT l.id,l.character_id AS "characterId",l.title,l.artist_name AS "artistName",l.prompt,l.status,l.audio_path AS "audioPath",l.cover_path AS "coverPath",l.track_details AS "trackDetails",l.created_at AS "createdAt",l.dna_portraits AS "dnaPortraits",p.bio AS "artistBio",p.logo_path AS "artistLogoPath" FROM echo_music_library l LEFT JOIN echo_music_artist_profiles p ON p.owner_id=l.owner_id AND p.artist_key=lower(btrim(l.artist_name)) WHERE l.owner_id=${owner} AND l.status='saved_audio' ORDER BY l.id LIMIT 1001`);
  if(music.rows.length>1000){res.status(422).json({error:"EXPORT_LIMIT_EXCEEDED"});return;}
  const musicLibrary=music.rows.filter(r=>inScope(r.characterId)).map(r=>({...pick(r,["id","characterId","title","artistName","prompt","audioPath","coverPath","createdAt","artistBio","artistLogoPath","dnaPortraits"]),trackDetails:pick((r.trackDetails||{}) as Row,["lyrics","about","artistBio","credits","trivia","officialVideoPaths"])}));
  const latest=await readUniverse(owner,p.data.universeId);
  if(latest.revision!==snapshot.revision){res.status(409).json({error:"SOURCE_CHANGED"});return;}
  const source={
   groups,groupMessages,scenes,sceneEvents,characterGallery,phoneSecret,phoneAlbums,pulsePosts,memoryArchive,musicLibrary,
   version:raw.version,primaryCharacterId:inScope(raw.primaryCharacterId)?raw.primaryCharacterId:null,
   creatorSetup:pick((raw.creatorSetup||{}) as Row,["universeName"]),...(raw.appearance?{appearance:pick(raw.appearance as Row,["theme","accent"])}:{}),
   characters:characters.map(c=>({...pick(c,["id","name","bio","handle","location","privateAccount","verified","avatar","displayMetrics"]),privateAccount:c.privateAccount===true||privacyById.get(c.id)==="private",configuration:!!c.configuration,identity:!!c.identity,accountIdentity:!!c.accountIdentity,personalConfig:{description:((c.configuration as Row)?.personality as Row)?.description,speakingStyle:((c.configuration as Row)?.voice as Row)?.speakingStyle,basicVoiceId:((c.configuration as Row)?.voice as Row)?.basicVoiceId,memories:["permanent","relationships","recent"].flatMap(kind=>rows(((c.configuration as Row)?.memory as Row)?.[kind]).map(m=>({...pick(m,["id","text","targetId","createdAt"]),kind})))}})),
   follows:Object.fromEntries(Object.entries((raw.follows||{}) as Row).filter(([id])=>inScope(id)).map(([id,v])=>[id,Array.isArray(v)?v.filter(inScope):[]])),
   closeFriends:Object.fromEntries(Object.entries((raw.closeFriends||{}) as Row).filter(([id])=>inScope(id)).map(([id,v])=>[id,Array.isArray(v)?v.filter(inScope):[]])),
   posts:posts.map(p=>pick(p,["id","authorId","image","media","caption","location","createdAt","likes","savedBy","taggedAccountIds","depictedCharacterIds","commentsEnabled","musicClip","displayMetrics","pinned","illustrative","editedAt"])),
   comments:rows(raw.comments).filter(c=>postIds.has(c.postId)&&inScope(c.authorId)).map(c=>pick(c,["id","postId","authorId","text","createdAt","parentId","replyToAuthorId","likes","guestHandle"])),
   stories:rows(raw.stories).filter(s=>inScope(s.authorId)).map(s=>({...pick(s,["id","authorId","image","caption","createdAt","repostOfStoryId","repostOfPostId","seenBy","likes","mentionedAccountIds","depictedCharacterIds","music","musicClip","reactions","displayMetrics","closeFriendsOnly","allowedViewerIds"]),...storyAudience(s)})),
   highlights:rows(raw.highlights).filter(h=>inScope(h.authorId)).map(h=>pick(h,["id","authorId","title","storyIds","coverStoryId","coverImage"])),
   messages:rows(raw.messages).filter(m=>inScope(m.senderId)&&inScope(m.recipientId)).map(m=>pick(m,["id","threadId","senderId","recipientId","text","createdAt","attachments","hiddenForIds","quoteMessageId","musicTrackId","musicTitle","reactions","storyId","postId","readBy"])),
  };
  // Not a complete backup: source and separate relational collections remain
  // untouched. Do not imply that unsupported or unselected records were moved.
  const counts=Object.fromEntries(Object.entries(raw).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,(v as unknown[]).length]));
  res.json({format:"echo-legacy-review-v1",revision:snapshot.revision,source,bindings,secondaryIds,privacyReview,sourceCounts:{...counts,groups:groupResult.rows.length,scenes:sceneResult.rows.length,exportedGroupMessages:groupMessages.length,exportedSceneEvents:sceneEvents.length,characterGallery:gallery.length,phoneSecret:secret.rows.length,phoneAlbums:hub.rows.length,archivedMemories:memory.rows.length,ownerSavedMusic:music.rows.length,selectedMusic:musicLibrary.length},reviewRequired:true,note:"Review authoritative social privacy, separate relational collections and media before restoration."});
 }catch{res.status(503).json({error:"EXPORT_UNAVAILABLE"});}
});
