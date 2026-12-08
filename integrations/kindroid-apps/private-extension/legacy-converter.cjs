"use strict";
// Only normalized owner-scoped export data; never fetch network URLs or infer identities.
const {createHash}=require("node:crypto");
const hash=x=>createHash("sha256").update(x).digest("hex");
const uniq=a=>[...new Set(a)];
function convertLegacy({source,selection,media},core){
 if(!source||!Array.isArray(source.characters)||!Array.isArray(selection)||!selection.length||!media||typeof media!=="object")throw Error("Explicit source and identity selection required");
 const s=core.validate(core.empty()),issues=[],map=new Map(),files=new Map();
 const report=(kind,id,reason)=>issues.push({kind,id,reason});
 const byId=new Map(source.characters.map(c=>[c.id,c]));
 if(byId.size!==source.characters.length)throw Error("Duplicate source character ID");
 s.world=source.creatorSetup?.universeName||"Imported universe";
 if(source.appearance)s.appearance=structuredClone(source.appearance);
 for(const pick of selection){
  const c=byId.get(pick.sourceId);if(!c||c.archived||map.has(c.id)||!["kin","npc","user"].includes(pick.type))throw Error("Invalid identity selection");
  if(pick.type==="user"&&c.id!==source.primaryCharacterId)throw Error("User persona must be the primary character");
  if(pick.type==="kin"&&!core.pictureJobId(pick.nativeKinId))throw Error("Explicit native binding required");
  const id=pick.type==="kin"?"alias-"+hash(c.id).slice(0,32):c.id;
  if([...map.values()].includes(id)||id.startsWith("alias-")&&pick.type!=="kin")throw Error("Identity collision");
  map.set(c.id,id);
  const p={id,type:pick.type,name:c.name,bio:c.bio,handle:c.handle,location:c.location,privacy:c.privateAccount?"private":"public",verified:c.verified===true};
  if(pick.type==="kin")p.nativeKinId=pick.nativeKinId;
  if(pick.type==="npc"&&pick.engine==="kyrune"){p.privateTextEnabled=true;p.privateAutoChat=false;p.privateSpontaneous=false;}
  if(p.type==="npc"&&pick.engine==="kyrune"&&c.personalConfig){const cfg=c.personalConfig;const style=[cfg.description,cfg.speakingStyle].filter(x=>typeof x==="string"&&x.trim()).join("\n");if(style.length<=2000)p.privatePersonality=style;else report("profile",c.id,"Personality exceeds destination limit; retain full text for review");if(/^echo-[fm]-0[1-5]$/.test(cfg.basicVoiceId||""))p.privateVoiceId=cfg.basicVoiceId;}
  if(c.configuration||c.identity||c.accountIdentity)report("profile",c.id,"Extended identity, personality, memory and configuration require review; source retained");
  s.profiles.push(p);
 }
 const ids=(list,kind,id,exclude)=>uniq((list||[]).flatMap(x=>{if(!map.has(x)){report(kind,id,"Reference to excluded account");return [];}const dest=map.get(x);return dest===exclude?[]:[dest];}));
 const time=(value)=>{const t=new Date(value).getTime();if(!Number.isFinite(t))throw Error("Invalid source timestamp");return t;};
 function file(path,kind,id){
  if(!path)return undefined;
  const data=Object.hasOwn(media,path)?media[path]:undefined;
  if(!core.inlineVisualOk(data)){report(kind,id,"Media not supplied or incompatible");return undefined;}
  const ref=core.mediaKey(data,hash(data));files.set(ref,data);return ref;
 }
 function attachments(paths,kind,id,max,allowAudio=false){
  if(paths.length>max){report(kind,id,"Attachment count exceeds destination limit");return null;}
  const results=paths.map(x=>file(x,kind,id));
  if(results.some(x=>!x||!allowAudio&&core.audioMedia(x)))return null;
  return results;
 }
 for(const c of source.characters.filter(c=>map.has(c.id))){
  const p=s.profiles.find(p=>p.id===map.get(c.id));
  if(c.avatar){const ref=file(c.avatar,"profile",c.id);if(ref&&core.visualFormat(ref)==="jpg")p.avatar=ref;else report("profile",c.id,"Avatar requires compatible image");}
  p.followersIds=ids(Object.keys(source.follows||{}).filter(id=>Array.isArray(source.follows[id])&&source.follows[id].includes(c.id)),"profile",c.id,p.id);
  p.closeFriends=ids(source.closeFriends?.[c.id],"profile",c.id,p.id);
  if(Number.isSafeInteger(c.displayMetrics?.followers))p.followers=c.displayMetrics.followers;
  if(Number.isSafeInteger(c.displayMetrics?.following))p.following=c.displayMetrics.following;
 }
 const includedPosts=new Set();
 for(const p of source.posts||[]){
  if(!map.has(p.authorId)){report("post",p.id,"Excluded author");continue;}
  const images=attachments(p.media?.length?p.media.map(m=>m.url):p.image?[p.image]:[],"post",p.id,4);
  if(images===null)continue;
  const author=map.get(p.authorId);
  const comments=(source.comments||[]).filter(c=>c.postId===p.id).flatMap(c=>{
   if(!map.has(c.authorId)||c.guestHandle){report("comment",c.id,"Excluded or guest author");return [];}
   if(c.parentId||c.replyToAuthorId||c.likes?.length)report("comment",c.id,"Thread/reaction metadata requires review");
   return [{id:c.id,author:map.get(c.authorId),text:c.text,at:time(c.createdAt)}];
  });
  if(p.musicClip||p.displayMetrics||p.pinned||p.illustrative||p.editedAt)report("post",p.id,"Additional source metadata requires review");
  s.posts.push({id:p.id,author,text:p.caption,location:p.location,at:time(p.createdAt),source:"manual",images,likes:ids(p.likes,"post",p.id),savedBy:ids(p.savedBy,"post",p.id),comments,tags:ids(p.taggedAccountIds,"post",p.id,author),depicted:ids(p.depictedCharacterIds,"post",p.id),...(typeof p.commentsEnabled==="boolean"?{commentsEnabled:p.commentsEnabled}:{})});includedPosts.add(p.id);
 }
 for(const st of source.stories||[]){
  if(!map.has(st.authorId)){report("story",st.id,"Excluded author");continue;}
  // Never assume a legacy story was public. An explicit source audience is required.
  if(!["all","close"].includes(st.audience)||st.audience==="close"&&!Array.isArray(st.audienceIds)){report("story",st.id,"Audience not explicitly reconciled; story withheld");continue;}
  if(st.repostOfStoryId||st.repostOfPostId&&!includedPosts.has(st.repostOfPostId)){report("story",st.id,"Unresolved reshare");continue;}
  const author=map.get(st.authorId),images=attachments(st.repostOfPostId?[]:st.image?[st.image]:[],"story",st.id,1);
  if(images===null)continue;
  if(st.music||st.musicClip||st.reactions?.length||st.displayMetrics)report("story",st.id,"Music or reaction metadata requires review");
  s.stories.push({id:st.id,author,text:st.caption,at:time(st.createdAt),source:"manual",images,audience:st.audience,...(st.audience==="close"?{audienceIds:ids(st.audienceIds,"story",st.id,author)}:{}),...(st.repostOfPostId?{sharedPostId:st.repostOfPostId}:{}),views:ids(st.seenBy,"story",st.id,author),storyLikes:ids(st.likes,"story",st.id,author),mentions:ids(st.mentionedAccountIds,"story",st.id,author),depicted:ids(st.depictedCharacterIds,"story",st.id)});
 }
 for(const h of source.highlights||[]){
  const p=s.profiles.find(p=>p.id===map.get(h.authorId));if(!p||!h.storyIds.every(id=>s.stories.some(st=>st.id===id&&st.author===p.id))){report("highlight",h.id,"Unresolved author or stories");continue;}
  const entry={id:h.id,title:h.title,storyIds:[...h.storyIds]};
  if(h.coverStoryId&&h.storyIds.includes(h.coverStoryId))entry.coverStory=h.coverStoryId;
  else if(h.coverImage){const ref=file(h.coverImage,"highlight",h.id);if(ref&&core.visualFormat(ref)==="jpg")entry.cover=ref;}
  (p.highlights||=[]).push(entry);
 }
 const threads=new Map();
 for(const m of source.messages||[]){
  if(!map.has(m.senderId)||!map.has(m.recipientId)||m.senderId===m.recipientId){report("message",m.id,"Excluded participant or invalid DM");continue;}
  if(m.hiddenForIds?.length){report("message",m.id,"Per-viewer hidden message withheld");continue;}
  const members=[map.get(m.senderId),map.get(m.recipientId)].sort();
  let c=threads.get(m.threadId);
  if(c&&JSON.stringify(c.members)!==JSON.stringify(members))throw Error("Thread participant mismatch");
  if(!c){c={id:m.threadId,title:members.map(id=>s.profiles.find(p=>p.id===id).name).join(" & "),kind:"dm",members,context:"",ended:false,messages:[]};threads.set(m.threadId,c);}
  const images=attachments((m.attachments||[]).map(a=>a.url),"message",m.id,4,true);if(images===null)continue;
  if(m.quoteMessageId||m.musicTrackId||m.musicTitle||m.reactions?.length||m.storyId||m.postId||m.readBy?.length)report("message",m.id,"Additional message metadata requires review");
  c.messages.push({id:m.id,author:map.get(m.senderId),text:m.text,at:time(m.createdAt),source:"manual",...(images.length?{images}:{})});
 }
 s.chats=[...threads.values()].filter(c=>c.messages.length);for(const c of s.chats)c.messages.sort((a,b)=>a.at-b.at);
 // The target chat exposes every message to every participant. Never
 // shrink a roster or widen a private scene event to make it fit.
 for(const [kind,channels,events] of [["group",source.groups||[],source.groupMessages||[]],["scene",source.scenes||[],source.sceneEvents||[]]]){
  const key=kind==="group"?"groupId":"sceneId";
  const knownChannels=new Set(channels.map(c=>c.id));
  for(const m of events)if(!knownChannels.has(m[key]))report(kind+"Message",m.id,"Missing source conversation");
  for(const c of channels){
   const roster=c.participantIds;
   if(!Array.isArray(roster)||roster.length<2||roster.length>12||new Set(roster).size!==roster.length||roster.some(id=>!map.has(id))){report(kind,c.id,"Roster incomplete or exceeds destination limit; whole conversation withheld");continue;}
   if(s.chats.some(x=>x.id===c.id)){report(kind,c.id,"Conversation ID collision");continue;}
   if(kind==="scene"&&!["active","ended","closed","completed"].includes(c.status)){report(kind,c.id,"Unrecognized scene status; withheld");continue;}
   const members=roster.map(id=>map.get(id)),messages=[];
   let incomplete=false;
   const entries=events.filter(m=>m[key]===c.id);
   for(const m of entries){
    const sender=kind==="group"?m.senderId:m.actorId;
    if(!roster.includes(sender)||m.hiddenForIds?.length){report(kind+"Message",m.id,"Unresolved author or hidden event; whole conversation withheld");incomplete=true;continue;}
    if(kind==="scene"){
     const audience=m.audienceIds;
     const safe=m.visibility==="public"||m.visibility==="participants"&&Array.isArray(audience)&&(audience.length===0||roster.every(id=>id===sender||audience.includes(id)));
     if(!safe){report("sceneEvent",m.id,"Restricted audience cannot be represented; whole scene withheld");incomplete=true;continue;}
    }
    const paths=kind==="scene"?(m.photoPath?[m.photoPath]:[]):(m.attachments||[]).map(a=>a.url);
    const images=attachments(paths,kind+"Message",m.id,4,true);
    if(images===null||typeof m.text!=="string"||(!m.text.trim()&&!images.length)){report(kind+"Message",m.id,"Unresolved content; whole conversation withheld");incomplete=true;continue;}
    if(m.quoteMessageId||m.pinnedAt||m.readBy?.length)report(kind+"Message",m.id,"Quote, pin or read state requires review");
    messages.push({id:m.id,author:map.get(sender),text:m.text,at:time(m.createdAt),source:"manual",...(images.length?{images}:{})});
   }
   if(incomplete)continue;
   const chat={id:c.id,title:kind==="group"?c.name:c.title,kind,members,context:kind==="scene"?c.premise||"":"",ended:kind==="scene"&&c.status!=="active",messages:messages.sort((a,b)=>a.at-b.at)};
   if(c.observer||kind==="scene"&&c.canon)report(kind,c.id,"Observer or canon settings require review");
   for(const [field,path] of [["avatar",c.avatar],["background",c.wallpaperUrl]])if(path){const ref=file(path,kind,c.id);if(ref&&core.visualFormat(ref)==="jpg")chat[field]=ref;else{report(kind,c.id,"Conversation image unavailable");incomplete=true;}}
   if(!incomplete)s.chats.push(chat);
  }
 }
 for(const g of source.characterGallery||[]){
  if(!map.has(g.characterId)){report("gallery",g.id,"Excluded owner");continue;}
  const ref=file(g.mediaRef,"gallery",g.id);if(!ref||core.audioMedia(ref)){report("gallery",g.id,"Unsupported gallery media");continue;}
  // Original reusable/reserved/placement rules are not equivalent to permission
  // to autonomously republish. Restore privately and review each sharing rule.
  s.phone.push({id:g.id,author:map.get(g.characterId),kind:"gallery",text:g.description||"",image:ref,share:"private",storyAudience:"all",at:time(g.createdAt)});
  report("gallery",g.id,"Restored privately; original placement and reuse settings require review");
 }
 // Private diaries and memory archive stay attached to a single author.
 const folders={diary:"journal",thoughts:"thoughts",memories:"memories",ideas:"ideas",letters:"unsent",dreams:"dreams"};
 const localId=(kind,owner,id)=>"legacy-"+hash(JSON.stringify([kind,owner,id])).slice(0,40);
 for(const group of source.phoneSecret||[]){
  const author=map.get(group.characterId);
  if(!author){report("secret",group.characterId,"Excluded owner");continue;}
  const profile=s.profiles.find(p=>p.id===author);
  const archiveFolders=(group.folders||[]).map(f=>({id:f.id,name:f.name}));
  const archiveEntries=[];
  for(const e of group.entries||[]){
   if(typeof e.text==="string"&&e.text.length<=6000&&archiveFolders.some(f=>f.id===e.folderId)){
    archiveEntries.push({id:e.id,folderId:e.folderId,title:e.title||"",text:e.text,mood:e.mood||"",date:e.date||"",createdAt:time(e.createdAt),updatedAt:e.updatedAt?time(e.updatedAt):time(e.createdAt),signature:e.signature||""});
   }else report("secret",e.id,"Missing source folder or incompatible entry; retain in source");
   const kind=Object.hasOwn(folders,e.folderId)?folders[e.folderId]:null;
   if(!kind||typeof e.text!=="string"||e.text.length>1900){if(!archiveEntries.some(x=>x.id===e.id))report("secret",e.id,"Custom folder or entry length requires private archive");continue;}
   const entry={id:localId("secret",group.characterId,e.id),author,text:e.text,at:time(e.createdAt)};
   if(kind==="journal")s.journal.push({...entry,source:"manual"});else s.phone.push({...entry,kind,...(e.title?{title:e.title}:{}),...(e.date?{date:e.date}:{})});
   if((e.title||e.mood||e.signature||e.updatedAt)&&!archiveEntries.some(x=>x.id===e.id))report("secret",e.id,"Original diary metadata retained only in source; review");
  }
  if(archiveFolders.length||archiveEntries.length)profile.privateSecretArchive={folders:archiveFolders,entries:archiveEntries};
 }
 for(const c of source.characters.filter(c=>map.has(c.id)))for(const e of c.personalConfig?.memories||[]){
  if(e.targetId&&!map.has(e.targetId)){report("memory",e.id,"Unselected memory target; retained in source");continue;}
  if(typeof e.text!=="string"||e.text.length>1900){report("memory",e.id,"Long character memory; retained in source");continue;}
  s.phone.push({id:localId("character-memory-"+e.kind,c.id,e.id),author:map.get(c.id),kind:"memories",text:e.text,at:time(e.createdAt),...(e.targetId?{privateRecallPeer:map.get(e.targetId)}:{})});
  report("memory",e.id,"Imported as private character record; model recall requires separate review");
 }
 for(const e of source.memoryArchive||[]){
  const author=map.get(e.characterId);
  if(!author||e.targetId&&!map.has(e.targetId)||typeof e.content!=="string"||e.content.length>1900){report("memory",e.id,"Unresolved author or long memory; retain in source");continue;}
  s.phone.push({id:localId("memory",e.characterId,e.id),author,kind:"memories",text:e.content,at:time(e.createdAt),...(e.targetId?{privateRecallPeer:map.get(e.targetId)}:{})});
  report("memory",e.id,"Private historical record only; not promoted to shared canon or model memory");
 }
 for(const e of source.pulsePosts||[]){
  const author=map.get(e.characterId);
  if(!author||e.parentId||e.quoteId||e.images?.length||typeof e.text!=="string"||!e.text.trim()||e.text.length>280||!e.date){report("pulse",e.id,"Unresolved date, author, thread or attachment; retain in source");continue;}
  s.phone.push({id:localId("pulse",e.characterId,e.id),author,kind:"pulse",text:e.text,at:time(e.date)});
  if(e.likedBy?.length||e.repostedBy?.length)report("pulse",e.id,"Reaction metadata requires review");
 }
 for(const a of source.phoneAlbums||[]){
  const author=map.get(a.characterId),p=s.profiles.find(p=>p.id===author);
  if(!p){report("album",a.characterId,"Excluded owner");continue;}
  const photos=s.phone.filter(e=>e.author===author&&e.kind==="gallery");
  const albums=[];
  for(const album of a.albums||[]){
   if(typeof album.name!=="string"||album.name.length>60||!Array.isArray(album.photoIds)||album.photoIds.some(id=>!photos.some(e=>e.id===id))){report("album",album.id,"Unresolved photo or album name");continue;}
   albums.push({id:album.id,name:album.name});
   for(const photo of photos.filter(e=>album.photoIds.includes(e.id)))(photo.albumIds||=[]).push(album.id);
   if(album.coverId)report("album",album.id,"Custom cover requires review");
  }
  p.galleryAlbums=albums;
  for(const id of a.favorites||[]){const photo=photos.find(e=>e.id===id);if(photo)photo.favorite=true;else report("gallery",id,"Favorite photo not imported");}
 }
 for(const m of source.musicLibrary||[]){
  if(!map.has(m.characterId)){report("music",m.id,"Track not assigned to selected character");continue;}
  // The audio map must contain actual validated file data, or a pre-split
  // list of compatible parts. Never fetch URLs, regenerate songs or guess lyrics.
  const raw=Object.hasOwn(media,m.audioPath)?media[m.audioPath]:null;
  const chunks=Array.isArray(raw)?raw:raw?[raw]:[];
  if(!chunks.length||chunks.length>5||chunks.some(x=>!core.inlineVisualOk(x)||!core.audioMedia(x))||new Set(chunks.map(core.visualFormat)).size!==1){report("music",m.id,"Audio missing or incompatible; track withheld");continue;}
  const details=m.trackDetails||{},description=details.about||m.prompt||"";
  if(description.length>1900||(details.lyrics||"").length>12000||(details.transcript||"").length>12000){report("music",m.id,"Long metadata requires review; track withheld");continue;}
  const parts=chunks.map(data=>{const ref=core.mediaKey(data,hash(data));files.set(ref,data);return ref;});
  const podcast=m.kind==="podcast";if(m.kind!==undefined&&!["song","podcast"].includes(m.kind)){report("music",m.id,"Unknown media kind");continue;}if(m.sequence===true&&(!podcast||chunks.some(x=>core.visualFormat(x)!=="mp3"))){report("music",m.id,"Invalid episode sequence");continue;}
  const track={id:m.id,kind:podcast?"podcast":"song",...(m.sequence===true?{sequence:true}:{}),title:m.title,artist:m.artistName||"",description,lyrics:(podcast?details.transcript??details.lyrics:details.lyrics)||"",at:time(m.createdAt),parts,artistBio:m.artistBio||details.artistBio||"",credits:details.credits||"",trivia:details.trivia||""};
  for(const [key,path] of [["cover",m.coverPath],["artistLogo",m.artistLogoPath]])if(path){const ref=file(path,"music",m.id);if(ref&&core.visualFormat(ref)==="jpg")track[key]=ref;else report("music",m.id,"Artwork missing");}
  const contributors=core.musicContributors(track),portraits=m.dnaPortraits||{};
  for(const [name,path] of Object.entries(portraits)){
   const person=contributors.find(c=>c.name.trim().toLowerCase()===name.trim().toLowerCase());
   if(!person){report("music",m.id,"Unmatched contributor portrait");continue;}
   const ref=file(path,"music",m.id);
   if(!ref||core.visualFormat(ref)!=="jpg"){report("music",m.id,"Contributor portrait incompatible");continue;}
   (track.dna||=[]).push({name:person.name,roles:person.roles,image:ref});
  }
  // Keep an exact link to existing, imported video publications only.
  // No duplication into the feed and no wider audience.
  for(const path of details.officialVideoPaths||[]){
   const full=Object.hasOwn(media,path)?media[path]:null;
   if(full?.kind==="full-mp4"){
    const matches=(source.posts||[]).filter(p=>map.has(p.authorId)&&(p.media?.length?p.media.map(v=>v.url):[p.image]).includes(path));
    if(matches.length!==1||!Number.isSafeInteger(full.bytes)||full.bytes<12||full.bytes>48000000||!Array.isArray(full.parts)||!full.parts.length||full.parts.length>16||full.parts.some(x=>!core.inlineVisualOk(x)||core.visualFormat(x)!=="mp4")||!(/^[a-f0-9]{64}$/).test(full.sha256)){report("music",m.id,"Full video manifest or source publication ambiguous");continue;}
    const bytes=Buffer.concat(full.parts.map(x=>Buffer.from(x.split(",")[1],"base64")));
    if(bytes.length!==full.bytes||hash(bytes)!==full.sha256||bytes.toString("ascii",4,8)!=="ftyp"){report("music",m.id,"Full video checksum mismatch");continue;}
    const parts=full.parts.map(data=>{const ref=core.mediaKey(data,hash(data));files.set(ref,data);return ref;});
    (track.privateFullVideos||=[]).push({postId:matches[0].id,author:map.get(matches[0].authorId),bytes:full.bytes,sha256:full.sha256,parts});
    report("music",m.id,"Full original preserved for author-only playback; original feed publication requires separate reconciliation");
    continue;
   }
   const ref=file(path,"music",m.id);
   if(!ref||core.visualFormat(ref)!=="mp4"){report("music",m.id,"Official video missing or exceeds supported size");continue;}
   const matches=s.posts.filter(p=>p.images?.includes(ref)&&p.images.filter(v=>core.visualFormat(v)==="mp4").length===1);
   if(matches.length!==1){report("music",m.id,"Official video has no unique imported publication; retained in source");continue;}
   (track.privateVideoPosts||=[]).push(matches[0].id);
  }
  if(track.privateVideoPosts)track.privateVideoPosts=uniq(track.privateVideoPosts);
  s.musicLibrary.push(track);
 }
 for(const k of ["notifications","phoneExtras"])if(source[k]?.length||source[k]&&typeof source[k]==="object"&&!Array.isArray(source[k])&&Object.keys(source[k]).length)report("collection",k,"Additional collection requires dedicated converter");
 for(const c of source.comments||[])if(!includedPosts.has(c.postId))report("comment",c.id,"Parent post not imported");
 // Unknown source fields are explicitly listed, never silently treated as migrated.
 const known=new Set(["characters","posts","stories","comments","messages","follows","highlights","closeFriends","appearance","creatorSetup","version","currentCharacterId","primaryCharacterId","accountCatalogVersion","notifications","groups","groupMessages","scenes","sceneEvents","musicLibrary","characterGallery","phoneExtras","memoryArchive","phoneSecret","phoneAlbums","pulsePosts"]);
 for(const k of Object.keys(source))if(!known.has(k))report("field",k,"Unmapped source field");
 s.autonomy.enabled=false;s.autonomy.background=false;
 let validationError=null;let normalizedStateBytes=null;const storageLimitBytes=core.MAX_STATE_BYTES||2000000;try{core.validate(s);normalizedStateBytes=Buffer.byteLength(JSON.stringify(s));if(normalizedStateBytes>storageLimitBytes)throw Error("State exceeds limit; no records removed");}catch(e){validationError=e.message;}
 return {state:s,files,report:{ready:issues.length===0&&!validationError,issues,validationError,normalizedStateBytes,storageLimitBytes,counts:{profiles:s.profiles.length,posts:s.posts.length,stories:s.stories.length,chats:s.chats.length,messages:s.chats.reduce((n,c)=>n+c.messages.length,0),media:files.size,gallery:s.phone.filter(e=>e.kind==="gallery").length,diary:s.journal.length,phone:s.phone.length,music:s.musicLibrary.length}}};
}
module.exports={convertLegacy};
