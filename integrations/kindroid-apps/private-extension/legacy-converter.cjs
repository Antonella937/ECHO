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
  if(p.musicClip||p.savedBy?.length||p.displayMetrics||p.pinned||p.illustrative||p.editedAt)report("post",p.id,"Additional source metadata requires review");
  s.posts.push({id:p.id,author,text:p.caption,location:p.location,at:time(p.createdAt),source:"manual",images,likes:ids(p.likes,"post",p.id),comments,tags:ids(p.taggedAccountIds,"post",p.id,author),depicted:ids(p.depictedCharacterIds,"post",p.id),...(typeof p.commentsEnabled==="boolean"?{commentsEnabled:p.commentsEnabled}:{})});includedPosts.add(p.id);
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
 for(const k of ["notifications","groups","groupMessages","scenes","sceneEvents","musicLibrary","characterGallery","phoneExtras","memoryArchive"])if(source[k]?.length||source[k]&&typeof source[k]==="object"&&!Array.isArray(source[k])&&Object.keys(source[k]).length)report("collection",k,"Additional collection requires dedicated converter");
 for(const c of source.comments||[])if(!includedPosts.has(c.postId))report("comment",c.id,"Parent post not imported");
 // Unknown source fields are explicitly listed, never silently treated as migrated.
 const known=new Set(["characters","posts","stories","comments","messages","follows","highlights","closeFriends","appearance","creatorSetup","version","currentCharacterId","primaryCharacterId","accountCatalogVersion","notifications","groups","groupMessages","scenes","sceneEvents","musicLibrary","characterGallery","phoneExtras","memoryArchive"]);
 for(const k of Object.keys(source))if(!known.has(k))report("field",k,"Unmapped source field");
 s.autonomy.enabled=false;s.autonomy.background=false;
 let validationError=null;try{core.validate(s);if(Buffer.byteLength(JSON.stringify(s))>2000000)throw Error("State exceeds limit");}catch(e){validationError=e.message;}
 return {state:s,files,report:{ready:issues.length===0&&!validationError,issues,validationError,counts:{profiles:s.profiles.length,posts:s.posts.length,stories:s.stories.length,chats:s.chats.length,messages:s.chats.reduce((n,c)=>n+c.messages.length,0),media:files.size}}};
}
module.exports={convertLegacy};
