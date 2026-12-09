"use strict";
const {randomUUID}=require("node:crypto");
function photoShare(s,p){const dest=p.privatePhotoShare;if(!["feed","story","either"].includes(dest))return "private";const kinds=Array.isArray(p.privateSocialKinds)?p.privateSocialKinds:[];const feed=kinds.includes("gallery_post")&&s.autonomy.gallery_post===true,story=kinds.includes("gallery_story")&&s.autonomy.gallery_story===true;if(dest==="feed"&&feed)return "feed";if(dest==="story"&&story)return "story";if(dest==="either")return feed&&story?"either":feed?"feed":story?"story":"private";return "private";}
function createPrivateGeneration({readState,save,core,authorized,generate,store,waitWrite=()=>{},photoEnabled=false,voiceEnabled=false}){
 function allowed(s,t,receipt,now=Date.now()){
  const p=s.profiles.find(x=>x.id===t.id),a=s.autonomy,receipts=s.receipts.filter(r=>r.id!==receipt);
  if(!p||!authorized(s,t.id)||!a.enabled||!a.background||receipts.length>=(core.MAX_RECEIPTS??5000)||!core.autoBudget({...s,receipts},now)||receipts.some(r=>r.status==="pending"&&now-r.at<300000||r.auto&&now-r.at<a.interval*60000||r.kind==="private_media"&&r.author===t.id&&(now-r.at<86400000||t.kind==="voice"&&r.anchor===t.message)))return false;
  if(t.kind==="photo")return photoEnabled&&p.privateGeneratePhoto===true&&typeof p.privatePhotoPrompt==="string"&&p.privatePhotoPrompt.trim().length>=3&&p.privatePhotoPrompt.length<=1500&&s.phone.length<(core.MAX_CONTENT??core.MAX);
  if(t.kind!=="voice"||!voiceEnabled||(a.rules||[]).some(r=>r.id===t.id&&r.disabled?.includes("chat"))||p.privateGenerateVoice!==true||!/^echo-[fm]-0[1-5]$/.test(p.privateVoiceId||""))return false;
  const c=s.chats.find(c=>c.id===t.channel),m=c?.messages.at(-1);
  return !!c&&!c.ended&&c.kind==="dm"&&c.members.length===2&&p.privateAutoChat===true&&p.privateAutoChannels?.includes(c.id)&&a.channels.includes(c.id)&&c.members.includes(t.id)&&c.members.every(peer=>peer===t.id||!(a.rules||[]).some(r=>r.id===t.id&&r.blockedPeers.includes(peer)||r.id===peer&&r.blockedPeers.includes(t.id)))&&m?.id===t.message&&m.author===t.id&&m.source==="auto"&&!m.images?.length&&typeof m.text==="string"&&m.text.trim().length>0&&m.text.length<=500;
 }
 function choose(s){
  const tasks=[];
  for(const p of s.profiles.filter(p=>authorized(s,p.id))){
   const photo={id:p.id,kind:"photo"};if(allowed(s,photo))tasks.push(photo);
   for(const c of s.chats){const voice={id:p.id,kind:"voice",channel:c.id,message:c.messages.at(-1)?.id};if(allowed(s,voice))tasks.push(voice);}
  }
  return tasks.sort((a,b)=>Math.max(0,...s.receipts.filter(r=>r.kind==="private_media"&&r.author===a.id).map(r=>r.at))-Math.max(0,...s.receipts.filter(r=>r.kind==="private_media"&&r.author===b.id).map(r=>r.at)))[0];
 }
 async function tick(){
  const s=readState(),t=choose(s);if(!t)return "No due secondary generation";
  const p=s.profiles.find(x=>x.id===t.id),r={id:randomUUID(),author:t.id,kind:"private_media",anchor:t.message||"photo",auto:true,at:Date.now(),status:"pending"};s.receipts.push(r);s.revision++;save(s);
  let data;
  try{
   const prompt=t.kind==="photo"?("Fictional photograph. Use only this owner-approved scene and appearance description: "+p.privatePhotoPrompt).slice(0,2000):s.chats.find(c=>c.id===t.channel).messages.at(-1).text.replace(/\*[^*]*\*/g,"").trim();
   if(!prompt)throw Error("No spoken text");
   data=await generate({id:t.id,requestId:r.id,prompt,output:t.kind,...(t.kind==="voice"?{voiceId:p.privateVoiceId}:{})});
   if(!core.inlineVisualOk(data)||(t.kind==="photo"?core.visualFormat(data)!=="jpg":!core.audioMedia(data)))throw Error("Invalid attachment");
  }catch{data=null;}
  waitWrite();
  const latest=readState(),receipt=latest.receipts.find(x=>x.id===r.id);
  if(latest.revision!==s.revision||receipt?.status!=="pending")return "State changed; no retry";
  if(!data||!allowed(latest,t,r.id)){receipt.status="failed";latest.revision++;save(latest);return "Secondary generation failed or canceled; no retry";}
  try{
   const ref=store(data,latest);
   waitWrite();
   if(t.kind==="photo"){const actor=latest.profiles.find(x=>x.id===t.id);latest.phone.unshift({id:randomUUID(),author:t.id,kind:"gallery",privateGenerated:true,mediaOrigin:"external",image:ref,text:actor.privatePhotoPrompt.slice(0,600),share:photoShare(latest,actor),storyAudience:actor.privatePhotoStoryAudience==="close"?"close":"all",at:Date.now()});}
   else{const m=latest.chats.find(c=>c.id===t.channel).messages.at(-1);m.images=[ref];}
   receipt.status="done";
  }catch{receipt.status="failed";}
  latest.revision++;save(latest);return receipt.status==="done"?"Secondary media saved":"Secondary media save failed; no retry";
 }
 return {choose,tick};
}
module.exports={createPrivateGeneration};
