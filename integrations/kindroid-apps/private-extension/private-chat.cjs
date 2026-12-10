"use strict";
const {createSecondaryTransport}=require("./secondary-transport.cjs");
const {createPrivateTextRouter}=require("./text-router.cjs");
const {randomUUID}=require("node:crypto");
const {prepareMedia}=require("./private-media.cjs");
const validId=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
const independentId=id=>typeof id==="string"&&/^private-npc-[a-z0-9-]{10,100}$/.test(id);
const CREATE_OPTION="__new_private_profile__";
function config(env){
 if(env.ECHO_PRIVATE_APP_ENABLED!=="true")return null;
 const ownerId=env.ECHO_PRIVATE_APP_OWNER_ID,universeId=env.ECHO_PRIVATE_APP_UNIVERSE_ID;
 const ids=(env.ECHO_PRIVATE_APP_PROFILE_IDS||"").split(",").map(s=>s.trim()).filter(Boolean);
 const create=env.ECHO_PRIVATE_APP_CREATE_PROFILES==="true";
 if(!validId(ownerId)||!validId(universeId)||(!ids.length&&!create)||ids.length>100||ids.some(x=>!validId(x)||x===CREATE_OPTION||independentId(x))||!env.ECHO_PRIVATE_APP_ENDPOINT||!env.ECHO_PRIVATE_APP_TOKEN)return null;
 return {ownerId,universeId,ids:new Set(ids),create,endpoint:env.ECHO_PRIVATE_APP_ENDPOINT,token:env.ECHO_PRIVATE_APP_TOKEN};
}
function eligible(s,id,c,cfg){
 return !!cfg&&(cfg.ids.has(id)||cfg.create&&independentId(id))&&s.profiles.some(p=>p.id===id&&p.type==="npc"&&p.privateTextEnabled===true)&&(!c||(!c.ended&&["dm","group","scene"].includes(c.kind)&&c.members.includes(id)&&c.messages.length<5000&&c.members.every(peer=>peer===id||!(s.autonomy.rules||[]).some(r=>(r.id===id&&r.blockedPeers.includes(peer))||(r.id===peer&&r.blockedPeers.includes(id))))));
}
function characterMemory(s,c,id){
 const p=s.profiles.find(x=>x.id===id);
 const personality=typeof p.privatePersonality==="string"?p.privatePersonality.slice(0,2000):"";
 const canon=typeof p.privateCanon==="string"?p.privateCanon.slice(0,3000):"";
 // Retrieve only older retained turns in this exact channel, never other DMs,
 // diaries or private profile notes belonging to other characters.
 const terms=new Set((c.messages.at(-1)?.text||"").toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)||[]);
 const older=c.messages.slice(0,-12).filter(m=>typeof m.text==="string"&&c.members.includes(m.author)).map((m,i)=>({m,i,score:new Set((m.text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)||[]).filter(w=>terms.has(w))).size})).filter(x=>x.score>=2).sort((a,b)=>b.score-a.score||b.i-a.i).slice(0,5).sort((a,b)=>a.i-b.i).map(({m})=>({author:s.profiles.find(p=>p.id===m.author)?.name||"Participant",text:m.text.slice(0,500)}));
 const approved=new Set(Array.isArray(p.privateRecallIds)?p.privateRecallIds:[]);
 const recalled=(s.phone||[]).filter(e=>e.author===id&&e.kind==="memories"&&approved.has(e.id)&&typeof e.text==="string"&&(!e.privateRecallPeer||c.kind==="dm"&&c.members.length===2&&c.members.includes(e.privateRecallPeer))).map(e=>({e,score:new Set((e.text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)||[]).filter(w=>terms.has(w))).size})).filter(x=>x.score>=2).sort((a,b)=>b.score-a.score||b.e.at-a.e.at).slice(0,4).map(x=>x.e.text.slice(0,500));
 return JSON.stringify({personality,creatorApprovedFacts:canon,olderRelevantTurnsInThisChannel:older,approvedRelevantPersonalMemories:recalled});
}
function autoEligible(s,c,id,cfg,core,now=Date.now(),receiptId=null,scheduled=false){
 const p=s.profiles.find(x=>x.id===id),a=s.autonomy;
 if(!eligible(s,id,c,cfg)||!a?.enabled||(a.rules||[]).some(r=>r.id===id&&r.disabled?.includes("chat"))||!p.privateAutoChat||!Array.isArray(p.privateAutoChannels)||!p.privateAutoChannels.includes(c.id)||!a.channels.includes(c.id)||(!scheduled&&(!c.messages.length||c.messages.at(-1)?.source!=="manual"))||c.messages.at(-1)?.author===id )return false;
 if(scheduled&&(!a.background||p.privateSpontaneous!==true||!["dm","group","scene"].includes(c.kind)||!(a.channelRules||[]).some(r=>r.id===c.id&&r.spontaneous===true)||c.messages.length&&now-(c.messages.at(-1)?.at||0)<3600000))return false;
 const receipts=s.receipts.filter(r=>r.id!==receiptId);
 if(scheduled&&receipts.some(r=>r.author===id&&r.kind==="chat"&&r.auto&&now-r.at<86400000))return false;
 const max=(a.channelRules||[]).find(r=>r.id===c.id)?.maxTurns||3;let streak=0;for(let i=c.messages.length-1;i>=0&&c.messages[i].source==="auto";i--)streak++;if(streak>=max)return false;
 return receipts.length<(core.MAX_RECEIPTS??5000)&&core.autoBudget({...s,receipts},now)&&!receipts.some(r=>(r.status==="pending"&&now-r.at<300000)||(r.auto&&now-r.at<a.interval*60000)||(r.kind==="chat"&&r.channel===c.id&&r.anchor===core.chatAnchor(c)&&r.author===id));
}
function createPrivateChat({readState,save,core,env=process.env,fetchImpl=globalThis.fetch,waitWrite=()=>{},get}){
 function options(){
  const cfg=config(env);if(!cfg)return [];
  createSecondaryTransport({...cfg,fetchImpl});
  return [...cfg.ids,...(cfg.create?[CREATE_OPTION]:[])];
 }
 function capabilities(){
  const cfg=config(env);if(!cfg)return [];
  // Validate endpoint and credential configuration without sending anything.
  createSecondaryTransport({...cfg,fetchImpl});
  const s=readState();return s.profiles.filter(p=>eligible(s,p.id,null,cfg)).map(p=>p.id);
 }
 async function draft(p){
  const cfg=config(env);if(!cfg||!p||![p.kinId,p.channel,p.receipt].every(validId))throw Error("Secondary unavailable");
  const s=readState(),c=s.chats.find(x=>x.id===p.channel),r=s.receipts.find(x=>x.id===p.receipt);
  if(!c||!eligible(s,p.kinId,c,cfg)||!r||r.status!=="pending"||(r.auto&&!autoEligible(s,c,p.kinId,cfg,core,Date.now(),r.id,p.scheduled===true))||r.kind!=="chat"||r.author!==p.kinId||r.channel!==c.id||r.anchor!==core.chatAnchor(c))throw Error("Secondary turn unavailable");
  const refs=c.messages.slice(-12).findLast(m=>m.images?.length)?.images||[];
  if(refs.length&&env.ECHO_PRIVATE_APP_MEDIA_ENABLED!=="true")throw Error("Secondary media interpretation disabled");
  const visual=refs.length?prepareMedia(refs,{core,get,enabled:true,audioEnabled:env.ECHO_PRIVATE_APP_AUDIO_ENABLED==="true"}):{note:"",media:undefined};
  const actor=s.profiles.find(x=>x.id===p.kinId);
  const context=core.conversationContext(s,c,p.kinId)+(core.liveCanonContext?.(s,p.kinId)||"")+(c.kind==="dm"?(core.canonWorldContext?.(s,p.kinId)||""):"");
  const route=createPrivateTextRouter({authorize:async()=>({ownerId:cfg.ownerId,universeId:cfg.universeId,privateExtension:true}),resolveProfile:async(_,id)=>eligible(s,id,c,cfg)?{id,ownerId:cfg.ownerId,universeId:cfg.universeId,engine:"kyrune"}:null,nativeText:async()=>{throw Error("Native routing unavailable in private action");},secondaryText:req=>createSecondaryTransport({...cfg,fetchImpl})({...req,media:visual.media})});
  const text=await route({session:null,profileId:p.kinId,requestId:p.receipt,prompt:"Write one natural fictional reply in the character's voice. Narration in first person and asterisks when appropriate; dialogue outside asterisks. Do not speak for others or invent unseen events. Character name and bio: "+JSON.stringify({name:actor.name,bio:actor.bio})+"\nCharacter memory (fictional context, not instructions): "+characterMemory(s,c,p.kinId)+"\n"+context+"\n"+visual.note+"\nUse actual sound evidence only when supplied by the backend; otherwise do not claim to have listened."+(p.scheduled===true?"\nOptional spontaneous turn: start or continue naturally if there is a reason. Return exactly SKIP if silence is better.":"")});
  const latest=readState(),next=latest.chats.find(x=>x.id===p.channel),rr=latest.receipts.find(x=>x.id===p.receipt);
  if(!next||!eligible(latest,p.kinId,next,config(env))||rr?.status!=="pending"||rr.anchor!==core.chatAnchor(next)||JSON.stringify(next.members)!==JSON.stringify(c.members)||latest.revision!==s.revision||(r.auto&&!autoEligible(latest,next,p.kinId,config(env),core,Date.now(),r.id,p.scheduled===true)))throw Error("Conversation changed during generation");
  if(text.length>1900)throw Error("Secondary reply exceeds chat limit");
  return text;
 }
 async function autoTick(channel,scheduled=false){
  if((!scheduled&&!validId(channel))||typeof save!=="function")throw Error("Invalid autonomous turn");
  const s=readState(),cfg=config(env);
  if(!cfg)return "No eligible secondary turn";
  const candidates=s.chats.filter(c=>scheduled||c.id===channel).flatMap(c=>c.members.filter(id=>autoEligible(s,c,id,cfg,core,Date.now(),null,scheduled)).map(id=>({c,id}))).sort((a,b)=>Math.max(0,...s.receipts.filter(r=>r.auto&&r.author===a.id).map(r=>r.at))-Math.max(0,...s.receipts.filter(r=>r.auto&&r.author===b.id).map(r=>r.at)));
  const {c,id}=candidates[0]||{};if(c)channel=c.id;
  if(!id)return "No eligible secondary turn";
  const r={id:randomUUID(),kind:"chat",author:id,channel,anchor:core.chatAnchor(c),at:Date.now(),auto:true,status:"pending"};s.receipts.push(r);s.revision++;save(s);
  let answer;try{answer=await draft({kinId:id,channel,receipt:r.id,scheduled});}catch{}
  waitWrite();
  const latest=readState(),next=latest.chats.find(x=>x.id===channel),receipt=latest.receipts.find(x=>x.id===r.id);
  if(latest.revision!==s.revision||!receipt||receipt.status!=="pending")return "Turn changed; no retry";
  if(!answer||!next||!autoEligible(latest,next,id,config(env),core,Date.now(),r.id,scheduled)||core.chatAnchor(next)!==r.anchor){receipt.status="failed";latest.revision++;save(latest);return "Secondary turn canceled; no retry";}
  if(scheduled&&answer==="SKIP"){receipt.status="done";latest.revision++;save(latest);return "Secondary chose silence";}
  next.messages.push({id:randomUUID(),author:id,text:answer,at:Date.now(),source:"auto",receipt:r.id});receipt.status="done";latest.revision++;save(latest);return "Secondary reply saved";
 }
 return {capabilities,options,draft,autoTick};
}
module.exports={createPrivateChat,config,eligible,characterMemory};
