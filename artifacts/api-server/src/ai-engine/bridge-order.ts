import {createHash} from "node:crypto";
import type {Message} from "@workspace/api-zod";
export function bridgeIncomingRunKey(ownerId:string,universeId:string,characterId:string,messageId:string){
 const h=createHash("sha256").update(`incoming-dm:${ownerId}:${universeId}:${characterId}:${messageId}`).digest("hex");
 return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
}
const ms=(m:Message)=>new Date(m.createdAt).getTime();
export const bridgeReplyId=(characterId:string,messageId:string)=>"bridge_reply_"+createHash("sha256").update(JSON.stringify([characterId,messageId])).digest("hex").slice(0,40);
const samePair=(m:Message,target:Message)=>m.threadId===target.threadId&&((m.senderId===target.senderId&&m.recipientId===target.recipientId)||(m.senderId===target.recipientId&&m.recipientId===target.senderId));
export function bridgeTargetAnswered(messages:Message[],target:Message){
 // Earlier generated bridge responses can arrive after a later user DM.
 // Identify them by their exact original anchor, never by a textual prefix.
 const earlier=new Set(messages.filter(m=>samePair(m,target)&&m.senderId===target.senderId&&m.id!==target.id&&(ms(m)<ms(target)||ms(m)===ms(target)&&m.id<target.id)).map(m=>bridgeReplyId(target.recipientId,m.id)));
 return messages.some(m=>samePair(m,target)&&m.senderId===target.recipientId&&!m.storyId&&
  (m.id===bridgeReplyId(target.recipientId,target.id)||(ms(m)>=ms(target)&&!earlier.has(m.id))));
}
export function nextBridgeTarget(messages:Message[],ownerCharacterId:string,characterId:string,cutoff:number,terminal:ReadonlySet<string>){
 if(!Number.isFinite(cutoff))return undefined;
 return messages.filter(m=>m.senderId===ownerCharacterId&&m.recipientId===characterId&&m.origin==="user"&&!m.historyOnly&&!m.storyId&&!m.hiddenForIds?.includes(characterId)&&
  Number.isFinite(ms(m))&&ms(m)>=cutoff&&(!!m.text.trim()||!!m.attachments?.length||!!m.musicTrackId||!!m.postId)&&
  !terminal.has(m.id)&&!bridgeTargetAnswered(messages,m)).sort((a,b)=>ms(a)-ms(b)||(a.id<b.id?-1:a.id>b.id?1:0))[0];
}
