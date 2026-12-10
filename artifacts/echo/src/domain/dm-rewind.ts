import type {SocialState} from "./types";
export function rewindTail(state:SocialState,actorId:string,peerId:string,anchorId:string){
 const anchor=state.messages.find(m=>m.id===anchorId);
 if(!anchor||actorId===peerId||!([anchor.senderId,anchor.recipientId].includes(actorId)&&[anchor.senderId,anchor.recipientId].includes(peerId)))throw Error("Mensaje no disponible.");
 const thread=state.messages.filter(m=>m.threadId===anchor.threadId&&((m.senderId===actorId&&m.recipientId===peerId)||(m.senderId===peerId&&m.recipientId===actorId))).sort((a,b)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime());
 return thread.slice(thread.findIndex(m=>m.id===anchorId)+1).map(m=>m.id);
}
export function rewindDm(state:SocialState,actorId:string,peerId:string,anchorId:string,expectedIds:string[]):SocialState{
 if(state.currentCharacterId!==actorId)throw Error("La cuenta activa cambió.");
 const actual=rewindTail(state,actorId,peerId,anchorId);
 if(!actual.length||JSON.stringify(actual)!==JSON.stringify(expectedIds))throw Error("La conversación cambió. Volvé a confirmar Rewind.");
 const removed=new Set(actual);
 return {...state,messages:state.messages.filter(m=>!removed.has(m.id)).map(m=>m.quoteMessageId&&removed.has(m.quoteMessageId)?{...m,quoteMessageId:undefined}:m)};
}
