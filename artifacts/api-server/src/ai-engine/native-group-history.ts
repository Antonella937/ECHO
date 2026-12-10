// Strict group-history reconciliation. Never infer speaker from display name
// or infer success from an empty history page.
export type NativeHistoryItem={id?:unknown;sender?:unknown;sender_type?:unknown;message?:unknown;timestamp?:unknown};
export function historyTime(m:NativeHistoryItem){
 const n=typeof m.timestamp==='number'||(typeof m.timestamp==='string'&&m.timestamp.trim())?Number(m.timestamp):NaN;
 return n<1e11?n*1000:n;
}
export function verifiedNativeGroupReply(items:NativeHistoryItem[],kinId:string,dispatchAt:number){
 if(!kinId||!Number.isFinite(dispatchAt))return null;
 // The generation request has its own durable timestamp, separate from
 // context writes. Accept only a single identified Kin turn in that window.
 const window=items.filter(m=>historyTime(m)>=dispatchAt-1000&&historyTime(m)<=dispatchAt+180000);
 const ai=window.filter(m=>m.sender_type==='ai'||m.sender===kinId);
 if(ai.length!==1||ai[0]?.sender!==kinId)return null;
 const m=ai[0];
 if(typeof m.id!=='string'&&typeof m.id!=='number')return null;
 if(typeof m.message!=='string'||!m.message.trim()||m.message.length>8000||/<<(?:HTTP_)?ERROR>>/.test(m.message))return null;
 // Any later human or unknown speaker in the same window makes the turn
 // attribution unsafe; do not guess which prompt a reply belongs to.
 if(window.some(other=>other!==m&&historyTime(other)>=historyTime(m)))return null;
 return m.message.trim();
}
export function verifiedNativeGroupSend(items:NativeHistoryItem[],payload:string,dispatchAt:number){
 if(!payload.trim()||!Number.isFinite(dispatchAt))return false;
 const matches=items.filter(m=>['user','human'].includes(String(m.sender_type??m.sender).toLowerCase())&&typeof m.message==='string'&&m.message.trim()===payload.trim()&&historyTime(m)>=dispatchAt-1000&&historyTime(m)<=dispatchAt+180000&&(typeof m.id==='string'||typeof m.id==='number'));
 return matches.length===1;
}
