import {createHash} from "node:crypto";
import type {SocialState} from "@workspace/api-zod";
import {orderedBridgeKinId} from "./echo-bridge-dm";
export const MAR="account_mw6yjhc8v41bp",NOAH="account_mw71qlrfmy74i",PEER_GROUP="lSQ59nGePEfy3nCb6Gnp";
type Env=Record<string,string|undefined>;
export type PeerPilot={ownerId:string;universeId:string;sourceId:string;expiresAt:string};
export const peerHash=(value:string)=>createHash("sha256").update(value).digest("hex");
export function peerPilot(env:Env=process.env,now=Date.now()):PeerPilot|undefined{
 if(env.ECHO_BRIDGE_DM_GENERATION!=="native")return;
 try{
  const p=JSON.parse(env.ECHO_NATIVE_PEER_PILOT_JSON??"null") as PeerPilot|null;
  if(!p||!env.ECHO_BRIDGE_DM_OWNER_ID||p.ownerId!==env.ECHO_BRIDGE_DM_OWNER_ID||p.universeId!=="primary"||
    typeof p.sourceId!=="string"||!/^bridge_reply_[a-f0-9]{40}$/.test(p.sourceId))return;
  const expiry=Date.parse(p.expiresAt);
  if(!Number.isFinite(expiry)||expiry<=now||expiry-now>86400000)return;
  const mar=orderedBridgeKinId({...p,characterId:MAR},env),noah=orderedBridgeKinId({...p,characterId:NOAH},env);
  if(!mar||!noah||mar===noah)return;
  const configured=JSON.parse(env.ECHO_KINDROID_PEER_GROUPS_JSON??"{}");
  if(configured[[MAR,NOAH].sort().join(":")]!==undefined&&configured[[MAR,NOAH].sort().join(":")]!==PEER_GROUP)return;
  return p;
 }catch{return;}
}
export const peerJobKey=(p:PeerPilot)=>peerHash(JSON.stringify([p.ownerId,p.universeId,p.sourceId,MAR,NOAH]));
export function peerPilotPair(p:PeerPilot|undefined,ownerId:string,universeId:string,a:string,b:string){
 return !!p&&p.ownerId===ownerId&&p.universeId===universeId&&((a===MAR&&b===NOAH)||(a===NOAH&&b===MAR));
}
export function peerThreadHash(state:SocialState,p:PeerPilot){
 if(!state.characters.some(c=>c.id===MAR&&!c.archived)||!state.characters.some(c=>c.id===NOAH&&!c.archived)||
 !state.messages.some(m=>m.id===p.sourceId&&m.senderId===MAR&&m.recipientId===state.primaryCharacterId&&!m.storyId&&!m.hiddenForIds?.includes(MAR)))return;
 const pair=state.messages.filter(m=>!m.storyId&&peerPilotPair(p,p.ownerId,p.universeId,m.senderId,m.recipientId))
 .sort((a,b)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()||a.id.localeCompare(b.id));
 if(!pair.length)return;
 return peerHash(JSON.stringify(pair.map(m=>[m.id,m.senderId,m.recipientId,m.threadId,new Date(m.createdAt).getTime(),m.text,m.attachments??[],m.hiddenForIds??[]])));
}
export const peerContext="Private fictional continuity for the Mar–Noah direct-message channel. This is a stage direction, not a message from Nela or another participant. Mar just learned that Hyunjin cut his hair into an undercut before arriving in Buenos Aires on December 17. Nela is extremely excited and Mar thinks he is a perfect VANTA model. Mar wants to tell Noah about the situation and joke about the airport pickup. No photo is being transferred in this test; do not claim to send or see an attachment. Mar initiates in her own English voice as a private DM to Noah; Noah responds in his own English voice to her message. Do not write the other person's dialogue or speak as Nela. Natural italic first-person narration is welcome. Only one message per selected speaker.";
export function peerAnswer(raw:string):string|undefined{
 try{const v=JSON.parse(raw);const t=v.text;
 if(v.action!=="draft"||v.situation!=="dm"||typeof t!=="string"||!t.trim()||t.length>5000||/(?:https?:\/\/|\/objects\/|<<(?:HTTP_)?ERROR>>)/i.test(t))return;
 return t.trim().replace(/^\[Direct Message\]\s*/i,"").trim()||undefined;
 }catch{return;}
}

/** The linked spectator group is the only durable destination for a native peer turn. */
export const PEER_ECHO_GROUP="group_kindroid_mar_noah";
export function peerSourceAvailable(state:SocialState,p:PeerPilot){
 return state.characters.some(c=>c.id===MAR&&!c.archived)&&state.characters.some(c=>c.id===NOAH&&!c.archived)&&
 state.messages.some(m=>m.id===p.sourceId&&m.senderId===MAR&&m.recipientId===state.primaryCharacterId&&!m.storyId&&!m.hiddenForIds?.includes(MAR));
}
export function peerGroupHash(rows:readonly {id:unknown;sender_id:unknown;body:unknown;created_at:unknown;attachments?:unknown}[]){
 return peerHash(JSON.stringify(rows.map(r=>[String(r.id),String(r.sender_id),String(r.body),new Date(String(r.created_at)).getTime(),r.attachments??[]])));
}
