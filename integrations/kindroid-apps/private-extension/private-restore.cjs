"use strict";
const {createHash}=require("node:crypto");
const digest=value=>createHash("sha256").update(value).digest("hex");
const collections=["profiles","posts","stories","journal","places","positions","relationships","phone","chats","musicLibrary","soundtracks","callInvites"];
const jobs=["receipts","voiceJobs","pictureJobs","podcastJobs"];
function inventory(s,core){
 return {...Object.fromEntries(collections.map(k=>[k,(s[k]||[]).length])),messages:(s.chats||[]).reduce((n,c)=>n+c.messages.length,0),comments:(s.posts||[]).reduce((n,p)=>n+p.comments.length,0),media:core.mediaRefs(s).size};
}
function prepareState(input,core){
 const s=core.validate(structuredClone(input));
 if(jobs.some(k=>s[k]?.length))throw Error("Active jobs or generation receipts must be archived separately before restore");
 if(s.callInvites.some(x=>x.status==="ringing"))throw Error("Active call must be archived before restore");
 // Keep identity, dates, permissions and content; never resume autonomous activity.
 s.revision=1;s.autonomy.enabled=false;s.autonomy.background=false;
 s.nativePhotos.enabled=false;s.nativePhotos.groupEnabled=false;s.voiceAutonomy.enabled=false;s.videoAudio=false;
 for(const p of s.profiles)for(const k of ["privateAutoChat","privateSpontaneous","privateGeneratePhoto","privateGenerateVoice"])if(p[k]!==undefined)p[k]=false;
 const json=JSON.stringify(s);
 if(core.stateBytes(json)>core.MAX_STATE_BYTES)throw Error("State exceeds limit; no truncation allowed");
 return {s,json,sha256:digest(json),counts:inventory(s,core)};
}
function readSnapshot(core,get,raw){
 if(typeof raw!=="string"||core.stateBytes(raw)>core.MAX_STATE_BYTES)throw Error("Restore snapshot exceeds limit");
 const index=core.stateManifest(raw);if(!index)return raw;
 const body=index.blocks.map(name=>{const part=get(name);if(typeof part!=="string"||core.stateBlockName(part,digest(part))!==name)throw Error("Missing or corrupt restore state block");return part;}).join("");
 if(core.stateBytes(body)!==index.bytes||digest(body)!==index.sha)throw Error("Restore snapshot checksum mismatch");return body;
}
function checkedLongVideo(core,get,ref){
 const index=core.longVideoIndex(ref,get(ref));
 const body=index.parts.map(name=>{const part=get(name);if(typeof part!=="string"||core.longVideoPartName(part,digest(part))!==name)throw Error("Missing or corrupt migration video block");return part;}).join("");
 if(!core.longVideoInlineOk(body)||core.longVideoName(body,digest(body))!==ref||Buffer.from(body.slice(22),"base64").toString("ascii",4,8)!=="ftyp")throw Error("Missing or corrupt migration video");
}
function checkFiles(s,core,get){
 for(const ref of core.mediaRefs(s)){
  if(core.longVideoRefOk(ref)){checkedLongVideo(core,get,ref);continue;}
  const body=get(ref);
  if(!core.inlineVisualOk(body)||body.length!==core.mediaLength(ref)||core.mediaKey(body,digest(body))!==ref)throw Error("Missing or corrupt migration media");
 }
 for(const m of s.musicLibrary||[])for(const v of m.privateFullVideos||[]){
  if(!s.profiles.some(p=>p.id===v.author))throw Error("Full video author missing");
  const hash=createHash("sha256");let length=0;
  for(const ref of v.parts){const body=get(ref);if(!core.inlineVisualOk(body)||core.mediaKey(body,digest(body))!==ref)throw Error("Full video part damaged");const bytes=Buffer.from(body.split(",")[1],"base64");if(length===0&&bytes.toString("ascii",4,8)!=="ftyp")throw Error("Invalid MP4 header");length+=bytes.length;hash.update(bytes);}
  if(length!==v.bytes||hash.digest("hex")!==v.sha256)throw Error("Full video checksum mismatch");
 }
}
function restoreFresh({core,readState,get,save,attachedIds,input}){
 if(!input||!/^restore-[a-f0-9]{64}\.json$/.test(input.stage)||input.confirm!=="RESTORE_EMPTY_PRIVATE_INSTANCE")throw Error("Explicit restore confirmation required");
 const before=readState();
 if(before.revision!==0||collections.some(k=>before[k]?.length)||jobs.some(k=>before[k]?.length))throw Error("Restore requires empty destination");
 const raw=readSnapshot(core,get,get(input.stage));
 if(input.stage!=="restore-"+digest(raw)+".json")throw Error("Restore snapshot checksum mismatch");
 const candidate=prepareState(JSON.parse(raw),core);
 // Offline preparation already normalized the state; any alteration is rejected.
 if(candidate.json!==raw)throw Error("Restore snapshot not normalized");
 const native=candidate.s.profiles.filter(p=>p.type==="kin");if(native.length){const mapped=core.attachedProfileIds(candidate.s,attachedIds());if(!native.every(p=>mapped.has(p.id)))throw Error("Unattached native character mapping");}
 checkFiles(candidate.s,core,get);
 const current=readState();
 if(current.revision!==0||collections.some(k=>current[k]?.length)||jobs.some(k=>current[k]?.length))throw Error("Destination changed");
 save(candidate.s);
 const after=readState();
 if(digest(JSON.stringify(after))!==candidate.sha256)throw Error("Restore read-back mismatch; preserve source, inspect destination");
 return {sha256:candidate.sha256,counts:candidate.counts,autonomyEnabled:false};
}
function demoStatus(s,core){
 const counts=inventory(s,core),other=collections.filter(k=>k!=="profiles").some(k=>s[k]?.length)||jobs.some(k=>s[k]?.length)||counts.media!==0;
 const eligible=!s.autonomy.enabled&&!s.autonomy.background&&!s.nativePhotos.enabled&&!s.nativePhotos.groupEnabled&&!s.voiceAutonomy.enabled&&!s.videoAudio&&!other&&s.profiles.length===1&&s.profiles[0].name==="Alanis Fairchild"&&!s.profiles[0].privateAutoChat&&!s.profiles[0].privateSpontaneous&&!s.profiles[0].privateGeneratePhoto&&!s.profiles[0].privateGenerateVoice;
 return {eligible,counts,revision:s.revision,sha256:digest(JSON.stringify(s)),profileNames:s.profiles.map(p=>p.name)};
}
function archiveDemo({core,readState,get,put,save,input}){
 const s=readState(),status=demoStatus(s,core);
 if(!status.eligible||input?.confirm!=="ARCHIVE_ALANIS_DEMO"||input.sha256!==status.sha256)throw Error("Demo changed or not eligible for archive");
 const raw=get("universe.json"),body=readSnapshot(core,get,raw);
 if(digest(JSON.stringify(core.validate(JSON.parse(body))))!==status.sha256)throw Error("Demo state changed");
 const backup="demo-backup-"+digest(raw)+".json",previous=get(backup,true);
 if(previous!==null&&previous!==raw)throw Error("Backup collision");
 if(previous===null)put(backup,raw);
 if(get(backup)!==raw||readSnapshot(core,get,get(backup))!==body)throw Error("Backup verification failed");
 if(digest(JSON.stringify(readState()))!==status.sha256)throw Error("Demo changed");
 const fresh=core.validate(core.empty());save(fresh);
 if(JSON.stringify(readState())!==JSON.stringify(fresh))throw Error("Empty state readback failed; original backup retained");
 return {backup,empty:true,autonomyEnabled:false};
}

function restoreBatch({core,readState,get,put,save,attachedIds,input,now=Date.now,onPhase=()=>{}}){
 if(!input||!/^restore-[a-f0-9]{64}\.json$/.test(input.stage)||input.confirm!=="RESTORE_EMPTY_PRIVATE_INSTANCE")throw Error("Explicit restore confirmation required");
 const started=now(),empty=s=>s.revision===0&&!collections.some(k=>s[k]?.length)&&!jobs.some(k=>s[k]?.length)&&!s.autonomy.enabled&&!s.autonomy.background;
 onPhase("destination");const before=readState();
 // A lost final response is recoverable without another write.
 if(!empty(before)){
  if(input.stage==="restore-"+digest(JSON.stringify(before))+".json"&&before.revision===1&&!before.autonomy.enabled)return {restored:true,sha256:digest(JSON.stringify(before)),counts:inventory(before,core),autonomyEnabled:false};
  throw Error("Restore requires empty destination");
 }
 onPhase("snapshot index");const index=get(input.stage);onPhase("snapshot blocks");const raw=readSnapshot(core,get,index);
 if(input.stage!=="restore-"+digest(raw)+".json")throw Error("Restore snapshot checksum mismatch");
 onPhase("snapshot normalization");const candidate=prepareState(JSON.parse(raw),core);
 if(candidate.json!==raw)throw Error("Restore snapshot not normalized");
 const refs=[...core.mediaRefs(candidate.s)],videos=(candidate.s.musicLibrary||[]).flatMap(m=>m.privateFullVideos||[]);
 const total=refs.length+videos.length,checkpoint="restore-progress-"+candidate.sha256+".json";
 onPhase("checkpoint read");const old=get(checkpoint,true);
 let done=0;
 if(old!==null){
  const p=JSON.parse(old);
  if(p.version!==1||p.stage!==input.stage||p.total!==total||!Number.isSafeInteger(p.done)||p.done<0||p.done>total)throw Error("Invalid restore checkpoint");
  done=p.done;
 }
 if(done===total){
  onPhase("native mapping");
  const native=candidate.s.profiles.filter(p=>p.type==="kin");
  if(native.length){const mapped=core.attachedProfileIds(candidate.s,attachedIds());if(!native.every(p=>mapped.has(p.id)))throw Error("Unattached native character mapping");}
  if(!empty(readState()))throw Error("Destination changed");
  onPhase("final save");save(candidate.s);onPhase("final readback");
  if(digest(JSON.stringify(readState()))!==candidate.sha256)throw Error("Restore read-back mismatch; preserve source, inspect destination");
  return {restored:true,done,total,sha256:candidate.sha256,counts:candidate.counts,autonomyEnabled:false};
 }
 const initial=done;
 while(done<total&&done-initial<8&&(done===initial||now()-started<18000)){
  onPhase("media check "+(done+1)+"/"+total);
  if(done<refs.length){
   const ref=refs[done];
   if(core.longVideoRefOk(ref))checkedLongVideo(core,get,ref);
   else {const body=get(ref);if(!core.inlineVisualOk(body)||body.length!==core.mediaLength(ref)||core.mediaKey(body,digest(body))!==ref)throw Error("Missing or corrupt migration media");}
  }else{
   const v=videos[done-refs.length];
   if(!candidate.s.profiles.some(p=>p.id===v.author))throw Error("Full video author missing");
   const hash=createHash("sha256");let length=0;
   for(const ref of v.parts){const body=get(ref);if(!core.inlineVisualOk(body)||core.mediaKey(body,digest(body))!==ref)throw Error("Full video part damaged");const bytes=Buffer.from(body.split(",")[1],"base64");if(length===0&&bytes.toString("ascii",4,8)!=="ftyp")throw Error("Invalid MP4 header");length+=bytes.length;hash.update(bytes);}
   if(length!==v.bytes||hash.digest("hex")!==v.sha256)throw Error("Full video checksum mismatch");
  }
  done++;
 }
 if(!empty(readState()))throw Error("Destination changed");
 onPhase("checkpoint write");const next=JSON.stringify({version:1,stage:input.stage,total,done});
 put(checkpoint,next);if(get(checkpoint)!==next)throw Error("Restore checkpoint readback failed");
 return {restored:false,done,total,sha256:candidate.sha256,autonomyEnabled:false};
}

module.exports={restoreBatch,prepareState,checkFiles,restoreFresh,inventory,digest,readSnapshot,demoStatus,archiveDemo};
