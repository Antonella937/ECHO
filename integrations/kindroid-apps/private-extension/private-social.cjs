"use strict";
const {randomUUID}=require("node:crypto");
const {prepareMedia}=require("./private-media.cjs");
const KINDS=["mood","inspo","keepsake","pulse","like","comment","story_view","story_like","story_reply","gallery_post","gallery_story"];
const peerOk=(s,a,b)=>!(s.autonomy.rules||[]).some(r=>(r.id===a&&r.blockedPeers.includes(b))||(r.id===b&&r.blockedPeers.includes(a)));
const visible=(s,p,id)=>!!p&&(p.privacy!=="private"||p.id===id||p.followersIds?.includes(id));
function createPrivateSocial({readState,save,core,apply,authorized,generate,waitWrite=()=>{},get,mediaEnabled=false}){
 function project(s,id,receipt){return {...s,receipts:s.receipts.filter(r=>r.id!==receipt),autonomy:{...s.autonomy,characters:[...new Set([...s.autonomy.characters,id])]}};}
 function allowed(s,t,receipt,now=Date.now()){
  const p=s.profiles.find(p=>p.id===t.id);
  if(!p||!authorized(s,t.id)||!s.autonomy.enabled||!s.autonomy.background||!KINDS.includes(t.kind)||!Array.isArray(p.privateSocialKinds)||!p.privateSocialKinds.includes(t.kind)||!s.autonomy[t.kind])return false;
  const check=project(s,t.id,receipt);
  if(check.receipts.length>=(core.MAX_RECEIPTS??5000)||!core.autoBudget(check,now)||check.receipts.some(r=>r.status==="pending"&&now-r.at<300000||r.auto&&now-r.at<s.autonomy.interval*60000||r.author===t.id&&r.kind===t.kind&&t.kind!=="mood"&&((!["pulse","keepsake","inspo"].includes(t.kind)&&r.anchor===t.target)||now-r.at<86400000)))return false;
  if(["mood","inspo","keepsake"].includes(t.kind)&&!s.autonomy.characters.includes(t.id))return false;
  if(!core.textTaskEligible(check,t.id,t.kind,t.target,now))return false;
  if(["like","comment","story_view","story_like","story_reply"].includes(t.kind)){
   const e=(t.kind.startsWith("story")?s.stories:s.posts).find(x=>x.id===t.target);
   if(!e||!peerOk(s,t.id,e.author)||!visible(s,s.profiles.find(x=>x.id===e.author),t.id))return false;
   // Secondary model sees caption only, never the image or inaccessible reshare.
   if(e.sharedPostId)return false;
   if(["comment","story_reply"].includes(t.kind)&&!e.text?.trim()&&!(mediaEnabled&&e.images?.some(x=>!core.audioMedia(x))))return false;
   if(t.kind==="story_reply"){const c=s.chats.find(c=>c.kind==="dm"&&c.members.length===2&&c.members.includes(t.id)&&c.members.includes(e.author));if(!c||c.ended||!p.privateAutoChat||!p.privateAutoChannels?.includes(c.id)||!s.autonomy.channels.includes(c.id))return false;}
  }
  if(t.kind.startsWith("gallery_")){
   const e=s.phone.find(x=>x.id===t.target&&x.author===t.id);
   if(!e||(!e.text?.trim()&&!mediaEnabled)||!e.image||core.audioMedia(e.image))return false;
   if(e.privateGenerated===true&&(!p.privateGeneratePhoto||!(p.privatePhotoShare==="either"||p.privatePhotoShare===(t.kind==="gallery_post"?"feed":"story"))||t.kind==="gallery_story"&&p.privatePhotoStoryAudience==="close"&&e.storyAudience!=="close"))return false;
   if(s.profiles.some(x=>x.id!==t.id&&visible(s,p,x.id)&&!peerOk(s,t.id,x.id)))return false;
  }
  return true;
 }
 function choose(s){
  const tasks=[];
  for(const p of s.profiles.filter(p=>authorized(s,p.id))){
   for(const kind of KINDS){
    const targets=kind==="pulse"?[core.canonPulseCandidate?.(s,p.id)?.calendarId||""]:["keepsake","inspo","mood"].includes(kind)?[""]:kind.startsWith("gallery_")?s.phone.filter(e=>e.kind==="gallery"&&e.author===p.id).map(e=>e.id):kind.startsWith("story_")?s.stories.map(e=>e.id):s.posts.map(e=>e.id);
    for(const target of targets){const t={id:p.id,kind,target};if(allowed(s,t,null))tasks.push(t);}
   }
  }
  const last=t=>Math.max(0,...s.receipts.filter(r=>r.author===t.id&&r.kind===t.kind&&r.auto).map(r=>r.at));
  return tasks.sort((a,b)=>last(a)-last(b)||Math.max(0,...s.receipts.filter(r=>r.author===a.id&&r.auto).map(r=>r.at))-Math.max(0,...s.receipts.filter(r=>r.author===b.id&&r.auto).map(r=>r.at)))[0];
 }
 function prompt(s,t){
  if(t.kind==="pulse"&&t.target)return core.canonPulsePrompt(s,t.id,t.target);
  if(t.kind==="mood")return core.moodPrompt(s,t.id);
  if(t.kind==="inspo")return core.inspoPrompt(s,t.id);
  if(t.kind==="keepsake")return core.keepsakePrompt(s,t.id);
  const p=s.profiles.find(p=>p.id===t.id),e=(t.kind.startsWith("gallery_")?s.phone:t.kind.startsWith("story_")?s.stories:s.posts).find(e=>e.id===t.target);
  const context={name:p.name,bio:p.bio,personality:typeof p.privatePersonality==="string"?p.privatePersonality.slice(0,2000):"",action:t.kind,target:e?{author:s.profiles.find(p=>p.id===e.author)?.name,caption:e.text?.slice(0,600),hasMedia:!!(e.image||e.images?.length)}:null};
  return "Decide whether this fictional social action fits your character. Return exactly SKIP if not. For like/story_like/story_view return exactly YES or SKIP. For pulse write a natural standalone text status, max 280 characters. For comment and story_reply respond based on the caption and supplied visual evidence, if available. For gallery_post/gallery_story write a caption using the owner-approved description and supplied visual evidence; do not invent details. No private chats, secret facts or invented events. Do not claim to see omitted media or hear audio unless actual sound evidence is supplied. Output plain text only. Fictional context: "+JSON.stringify(context);
 }
 async function tick(){
  const s=readState(),t=choose(s);if(!t)return "No due secondary activity";
  const r={id:randomUUID(),author:t.id,kind:t.kind,anchor:t.target,at:Date.now(),auto:true,status:"pending"};
  s.receipts.push(r);s.revision++;save(s);
  let answer="";try{const e=(t.kind.startsWith("gallery_")?s.phone:t.kind.startsWith("story_")?s.stories:s.posts).find(e=>e.id===t.target);const refs=e?(e.image?[e.image]:e.images||[]):[];const visual=mediaEnabled&&refs.length?prepareMedia(refs,{core,get,enabled:true}):{note:"Visual evidence unavailable; use caption only.",media:undefined};if(!visual.media&&e&&!e.text?.trim()&&["comment","story_reply","gallery_post","gallery_story"].includes(t.kind))throw Error("No observable evidence");answer=(await generate(s,t.id,r.id,prompt(s,t)+"\n"+visual.note,visual.media)).trim();}catch{}
  waitWrite();
  const latest=readState(),receipt=latest.receipts.find(x=>x.id===r.id);
  if(latest.revision!==s.revision||receipt?.status!=="pending")return "State changed; no retry";
  if(!answer||!allowed(latest,t,r.id)||(["like","story_view","story_like"].includes(t.kind)&&!["YES","SKIP"].includes(answer))){receipt.status="failed";}
  else if(answer==="SKIP"){receipt.status="done";}
  else {
   const original=latest.autonomy;
   try{latest.autonomy=project(latest,t.id,r.id).autonomy;apply(latest,t,r.id,answer,Date.now());}finally{latest.autonomy=original;}
  }
  latest.revision++;save(latest);return "Secondary social action handled";
 }
 return {tick,choose};
}
module.exports={createPrivateSocial,KINDS};
