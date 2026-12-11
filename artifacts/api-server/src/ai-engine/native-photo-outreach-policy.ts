import {createHash} from "node:crypto";
import {bridgeIncomingRunKey,bridgeTargetAnswered} from "./bridge-order";
import {bridgeScopeMatches} from "./echo-bridge-dm";
import type {SocialState} from "@workspace/api-zod";

export type NativePhotoPilot={ownerId:string;universeId:string;characterId:string;recipientId:string;photoId:string;journalId:string;expiresAt:string};
type Env=Record<string,string|undefined>;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const photoHash=(value:string)=>createHash("sha256").update(value).digest("hex");
export function nativePhotoPilot(env:Env=process.env,now=Date.now()):NativePhotoPilot|undefined{
 if(env.ECHO_BRIDGE_DM_GENERATION!=="native")return;
 try{
  const p=JSON.parse(env.ECHO_NATIVE_PHOTO_OUTREACH_JSON??"null") as NativePhotoPilot|null;
  if(!p||!bridgeScopeMatches(p,env)||p.recipientId!=="nela"||
    !uuid.test(p.photoId)||!uuid.test(p.journalId)||typeof p.expiresAt!=="string")return;
  const expiry=Date.parse(p.expiresAt);
  if(!Number.isFinite(expiry)||expiry<=now||expiry-now>24*60*60_000)return;
  return p;
 }catch{return;}
}
export const nativePhotoKey=(p:NativePhotoPilot)=>bridgeIncomingRunKey(p.ownerId,p.universeId,p.characterId,"photo-outreach:"+p.photoId+":"+p.journalId);
export function nativePhotoThread(state:SocialState,p:NativePhotoPilot){
 if(state.primaryCharacterId!==p.recipientId||
    !state.characters.some(c=>c.id===p.characterId&&!c.archived&&c.handle.toLowerCase()==="hyunnn")||
    !state.characters.some(c=>c.id===p.recipientId&&!c.archived))return;
 const pair=state.messages.filter(m=>!m.storyId&&!m.hiddenForIds?.includes(p.characterId)&&!m.hiddenForIds?.includes(p.recipientId)&&
   ((m.senderId===p.characterId&&m.recipientId===p.recipientId)||(m.senderId===p.recipientId&&m.recipientId===p.characterId)))
   .sort((a,b)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()||a.id.localeCompare(b.id));
 if(!pair.length||pair.at(-1)?.senderId!==p.characterId||
   pair.some(m=>m.senderId===p.recipientId&&m.origin==="user"&&!m.historyOnly&&!bridgeTargetAnswered(pair,m)))return;
 return photoHash(JSON.stringify(pair.map(m=>[m.id,m.senderId,m.recipientId,m.threadId,new Date(m.createdAt).getTime(),m.text,m.attachments??[]])));
}
export function nativePhotoPrompt(journal:string,note:string,scene:string){
 if(!journal.trim()||!note.trim()||!scene.trim())throw new Error("PHOTO_OUTREACH_CONTEXT_UNAVAILABLE");
 const prompt="[Private fictional continuity / character-initiated DM, not a message from Nela.]\n"+
 "Write a new private message from yourself to Nela in your usual English voice, with your natural italic first-person narration. No human message is awaiting a reply. Do not answer old topics, mention technical instructions, or predict her reaction. Tell her the new personal event naturally; be playful and a little nervous if it fits your personality. A real, creator-authorized selfie will be attached to this DM automatically. You may describe sending this exact photo. Never invent another photo.\n"+
 "Personal canon: "+journal.slice(0,1250)+"\n"+
 "Photo note: "+note.slice(0,300)+"\nVisual observations: "+scene.slice(0,450)+"\nWrite only your actual character message.";
 if(prompt.length>2800)throw new Error("PHOTO_OUTREACH_PROMPT_TOO_LONG");
 return prompt;
}
export function validNativePhotoAnswer(text:unknown):text is string{
 return typeof text==="string"&&!!text.trim()&&text.length<=5000&&!/(?:https?:\/\/|\/objects\/|sk-or-v1-|<<(?:HTTP_)?ERROR>>|\[Private fictional continuity)/i.test(text);
}
