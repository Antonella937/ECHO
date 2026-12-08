"use strict";
// Offline, private migration preparation only. Never ship this script or its inputs in the app package.
const fs=require("node:fs"),{createHash}=require("node:crypto"),core=require("../echo-edition/core.js");
const {prepareSocial}=require("./social.cjs");
const {prepareContinuity}=require("./continuity.cjs");
const {prepareMusic}=require("./music.cjs");
const {prepareSettings}=require("./settings.cjs");
const digest=s=>createHash("sha256").update(s).digest("hex");
const local=(kind,id)=>kind+"-"+digest(String(id)).slice(0,32);
const arr=v=>Array.isArray(v)?v:[];
const still=v=>core.visualOk(v)&&/^(?:media-|data:image\/jpeg;)/.test(v);
const date=v=>{const n=typeof v==="number"?v:Date.parse(v);if(!Number.isFinite(n)||n<0)throw Error("Invalid source timestamp");return n;};
function prepare(bundle,{media={},musicParts={},followDirection,attachedKinIds=[],excludedKinHandles=[],omitUnavailableStories=false}={}){
 if(!bundle||bundle.version!==1||!bundle.state||!Array.isArray(bundle.state.characters))throw Error("Expected versioned private source bundle");
 const src=bundle.state;
 const primary=src.characters.find(c=>c.id===src.primaryCharacterId);
 if(!primary||!src.characters.some(c=>c.handle==="prettyviolence"))throw Error("Wrong source universe");
 const report={phase:"profiles-conversations-social-continuity",readyToImport:false,issues:[],counts:{},profileMap:Object.create(null),deferred:["unsupported guest comment metadata","comment threads and likes","story reactions","display metrics","music excerpts","notifications","scene turn settings","memory prompt recall policy","relationship scores","music","phone","remaining preferences and social interactions"]};
 const issue=(kind,id,reason)=>report.issues.push({kind,id,reason});
 const s=core.validate(core.empty());s.world="Pretty Violence";
 if(!Array.isArray(excludedKinHandles)||excludedKinHandles.some(h=>typeof h!=="string"))throw Error("Invalid excluded Kin handles");const excluded=new Set(excludedKinHandles.map(h=>h.toLowerCase()));const ids=new Map(),links=new Map(),attached=new Set(attachedKinIds);
 for(const l of arr(bundle.links)){if(!l.enabled)continue;if(links.has(l.character_id))throw Error("Duplicate active link");links.set(l.character_id,l.kin_id);}
 for(const c of src.characters){
  if(typeof c.id!=="string"||!c.id||ids.has(c.id))throw Error("Invalid/duplicate source account");
  const kin=links.get(c.id),isUser=c.id===primary.id,alias=!!kin&&!isUser&&!excluded.has(String(c.handle||"").toLowerCase())&&attached.has(kin)&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/.test(kin)&&!kin.startsWith("alias-");
  const id=local(alias?"alias":"account",c.id);ids.set(c.id,id);report.profileMap[c.id]=id;
  if(kin&&!alias&&!isUser)issue("profile",c.id,excluded.has(String(c.handle||"").toLowerCase())?"Native link intentionally excluded by owner":"Native Kin link not verified against attached Kins");
  const p={id,name:c.name,bio:c.bio||"",type:isUser?"user":alias?"kin":"npc",privacy:c.privateAccount?"private":"public",verified:!!c.verified,followersIds:[]};
  if(alias)p.nativeKinId=kin;
  if(typeof c.handle==="string"&&/^[a-zA-Z0-9_.]{1,30}$/.test(c.handle))p.handle=c.handle;else if(c.handle)issue("profile",c.id,"Handle needs review");
  if(c.professionalCategory||c.occupation)p.category=c.professionalCategory||c.occupation;
  if(c.location)p.location=c.location;
  for(const k of ["followers","following"])if(Number.isSafeInteger(c.displayMetrics?.[k])&&c.displayMetrics[k]>=0)p[k]=c.displayMetrics[k];
  if(c.avatar){const ref=media[c.avatar];if(still(ref))p.avatar=ref;else issue("profile",c.id,"Avatar pending media conversion");}
  if(c.archived)issue("profile",c.id,"Archived status needs explicit mapping");
  s.profiles.push(p);
 }
 const lookup=id=>{if(!ids.has(id))throw Error("Unmapped source participant");return ids.get(id);};
 if(followDirection==="following"||followDirection==="followers"){
  for(const [key,list] of Object.entries(src.follows||{}))for(const other of arr(list)){
   if(!ids.has(key)||!ids.has(other)||key===other){issue("follow",key,"Unknown or self follow");continue;}
   const author=followDirection==="following"?other:key,follower=followDirection==="following"?key:other;
   const p=s.profiles.find(x=>x.id===lookup(author));if(!p.followersIds.includes(lookup(follower)))p.followersIds.push(lookup(follower));
  }
 }else if(Object.keys(src.follows||{}).length)issue("follows","all","Follow direction must be confirmed; private profiles remain closed");
 const chats=new Map(),seenMessages=new Set();
 function add(c,m,group=false){
  if(!m.id||seenMessages.has(m.id))throw Error("Missing or duplicate source message ID");seenMessages.add(m.id);
  if(!group&&arr(m.hiddenForIds).length){issue("message",m.id,"Source message hidden for a participant; retained only in private archive");return;}
  const author=lookup(group?m.sender_id:m.senderId);
  if(!c.members.includes(author))throw Error("Message sender outside conversation");
  const text=(group?m.body:m.text)||"",attachments=arr(m.attachments),images=[];
  for(const a of attachments){const ref=media[typeof a==="string"?a:a?.url];if(core.visualOk(ref)&&images.length<4)images.push(ref);else issue("message",m.id,"Attachment pending or exceeds supported attachment count");}
  if(!text.trim()&&!images.length){issue("message",m.id,"Media-only or empty message deferred, original kept in source bundle");return;}
  const entry={id:local("message",m.id),author,text,at:date(group?m.created_at:m.createdAt),source:"manual"};if(images.length)entry.images=images;
  c.messages.push(entry);
 }
 for(const m of arr(src.messages)){
  if(!m.threadId)throw Error("DM without source thread");
  const key="dm:"+m.threadId,members=[lookup(m.senderId),lookup(m.recipientId)].sort();
  if(members[0]===members[1])throw Error("Self DM");
  let c=chats.get(key);if(!c){c={id:local("dm",m.threadId),kind:"dm",title:"DM",members,context:"",ended:false,messages:[]};chats.set(key,c);}
  if(JSON.stringify(c.members)!==JSON.stringify(members))throw Error("DM participant mismatch");
  add(c,m);
 }
 for(const g of arr(bundle.groups)){
  const key="group:"+g.id;if(chats.has(key))throw Error("Duplicate group");
  const c={id:local("group",g.id),kind:"group",title:g.name,context:g.scene_context||"",members:arr(g.participant_ids).map(lookup),ended:false,messages:[]};
  for(const [from,to] of [["avatar","avatar"],["wallpaper_url","background"]])if(g[from]){const ref=media[g[from]];if(still(ref))c[to]=ref;else issue("group",g.id,from+" pending media conversion");}
  chats.set(key,c);
 }
 for(const m of arr(bundle.groupMessages)){const c=chats.get("group:"+m.group_id);if(!c)throw Error("Orphan group message");add(c,m,true);}
 for(const c of chats.values()){c.messages.sort((a,b)=>a.at-b.at);s.chats.push(c);}
 const socialCounts=prepareSocial(src,s,{local,date,ids,media,issue,omitUnavailableStories});
 const galleryIds=new Set();let galleryPrepared=0;
 for(const g of arr(bundle.gallery)){
  if(!g.id||galleryIds.has(g.id))throw Error("Invalid or duplicate gallery record");galleryIds.add(g.id);
  if(!ids.has(g.character_id)){issue("gallery",g.id,"Gallery owner not mapped");continue;}
  const ref=Object.prototype.hasOwnProperty.call(media,g.media_ref)?media[g.media_ref]:null;
  if(!core.visualOk(ref)){issue("gallery",g.id,"Original gallery media pending conversion");continue;}
  const description=g.description||"";if(typeof description!=="string"||description.length>600){issue("gallery",g.id,"Original description exceeds supported limit; record deferred");continue;}
  s.phone.push({id:local("gallery",g.id),author:lookup(g.character_id),kind:"gallery",text:description,image:ref,share:"private",storyAudience:"all",at:date(g.created_at)});galleryPrepared++;
  if(g.reusable||g.reserved||g.used_count||g.vision_analysis||g.placement)issue("gallery",g.id,"Original reuse/analysis/placement metadata archived; keep private until policy reviewed");
 }
 const continuityCounts=prepareContinuity(bundle,s,{local,date,ids,issue});
 const musicCounts=prepareMusic(bundle,s,{local,date,ids,media,musicParts,issue});
 const settingsCounts=prepareSettings(bundle,s,{ids,issue});
 // All generation settings remain disabled, including background and paid jobs.
 core.validate(s);
 report.counts={...socialCounts,...continuityCounts,...musicCounts,...settingsCounts,gallerySource:arr(bundle.gallery).length,galleryPrepared,profilesSource:src.characters.length,profilesPrepared:s.profiles.length,kinLinksSource:links.size,kinLinksVerified:s.profiles.filter(p=>p.type==="kin").length,dmSource:arr(src.messages).length,dmPrepared:s.chats.filter(c=>c.kind==="dm").reduce((n,c)=>n+c.messages.length,0),groupsSource:arr(bundle.groups).length,groupsPrepared:s.chats.filter(c=>c.kind==="group").length,groupMessagesSource:arr(bundle.groupMessages).length,groupMessagesPrepared:s.chats.filter(c=>c.kind==="group").reduce((n,c)=>n+c.messages.length,0)};
 return {state:s,report};
}
module.exports={prepare};
if(require.main===module){
 const [input,options,out]=process.argv.slice(2);
 if(!input||!options||!out)throw Error("Usage: node prepare.cjs private-source.json private-options.json NEW-output-directory");
 const bundle=JSON.parse(fs.readFileSync(input,"utf8")),opts=JSON.parse(fs.readFileSync(options,"utf8")),result=prepare(bundle,opts);
 fs.mkdirSync(out,{mode:0o700});for(const [file,body] of [["candidate.json",result.state],["report.json",result.report],["source-archive.json",bundle]])fs.writeFileSync(require("node:path").join(out,file),JSON.stringify(body,null,2),{mode:0o600,flag:"wx"});
 console.log(JSON.stringify(result.report.counts));console.log("DRY RUN ONLY; not ready to import");
}
