"use strict";
const {createSecondaryTransport}=require("./secondary-transport.cjs");
const {createPrivateTextRouter}=require("./text-router.cjs");
const validId=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
function config(env){
 if(env.ECHO_PRIVATE_APP_ENABLED!=="true")return null;
 const ownerId=env.ECHO_PRIVATE_APP_OWNER_ID,universeId=env.ECHO_PRIVATE_APP_UNIVERSE_ID;
 const ids=(env.ECHO_PRIVATE_APP_PROFILE_IDS||"").split(",").map(s=>s.trim()).filter(Boolean);
 if(!validId(ownerId)||!validId(universeId)||!ids.length||ids.length>100||ids.some(x=>!validId(x))||!env.ECHO_PRIVATE_APP_ENDPOINT||!env.ECHO_PRIVATE_APP_TOKEN)return null;
 return {ownerId,universeId,ids:new Set(ids),endpoint:env.ECHO_PRIVATE_APP_ENDPOINT,token:env.ECHO_PRIVATE_APP_TOKEN};
}
function eligible(s,id,c,cfg){
 return !!cfg&&cfg.ids.has(id)&&s.profiles.some(p=>p.id===id&&p.type==="npc"&&p.privateTextEnabled===true)&&(!c||(!c.ended&&["dm","group","scene"].includes(c.kind)&&c.members.includes(id)&&c.messages.length<300&&c.members.every(peer=>peer===id||!(s.autonomy.rules||[]).some(r=>(r.id===id&&r.blockedPeers.includes(peer))||(r.id===peer&&r.blockedPeers.includes(id))))));
}
function createPrivateChat({readState,core,env=process.env,fetchImpl=globalThis.fetch}){
 function options(){
  const cfg=config(env);if(!cfg)return [];
  createSecondaryTransport({...cfg,fetchImpl});
  return [...cfg.ids];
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
  if(!c||!eligible(s,p.kinId,c,cfg)||!r||r.status!=="pending"||r.auto||r.kind!=="chat"||r.author!==p.kinId||r.channel!==c.id||r.anchor!==core.chatAnchor(c))throw Error("Secondary turn unavailable");
  if(c.messages.slice(-12).some(m=>m.images?.length||m.music))throw Error("Secondary media interpretation not yet supported");
  const actor=s.profiles.find(x=>x.id===p.kinId);
  const context=core.conversationContext(s,c,p.kinId);
  const route=createPrivateTextRouter({authorize:async()=>({ownerId:cfg.ownerId,universeId:cfg.universeId,privateExtension:true}),resolveProfile:async(_,id)=>eligible(s,id,c,cfg)?{id,ownerId:cfg.ownerId,universeId:cfg.universeId,engine:"kyrune"}:null,nativeText:async()=>{throw Error("Native routing unavailable in private action");},secondaryText:createSecondaryTransport({...cfg,fetchImpl})});
  const text=await route({session:null,profileId:p.kinId,requestId:p.receipt,prompt:"Write one natural fictional reply in the character's voice. Narration in first person and asterisks when appropriate; dialogue outside asterisks. Do not speak for others or invent unseen events. Character bio: "+JSON.stringify(actor.bio)+"\n"+context});
  const latest=readState(),next=latest.chats.find(x=>x.id===p.channel),rr=latest.receipts.find(x=>x.id===p.receipt);
  if(!next||!eligible(latest,p.kinId,next,config(env))||rr?.status!=="pending"||rr.anchor!==core.chatAnchor(next)||JSON.stringify(next.members)!==JSON.stringify(c.members)||latest.revision!==s.revision)throw Error("Conversation changed during generation");
  if(text.length>1900)throw Error("Secondary reply exceeds chat limit");
  return text;
 }
 return {capabilities,options,draft};
}
module.exports={createPrivateChat};
