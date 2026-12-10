// Deliberately narrow: only reciprocal, completed fictional non-explicit affection.
export function confirmedAffection(text:string):"kiss"|"affection"|null{
 const v=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/^[*]+|[*]+$/g,"").replace(/[.!]+$/g,"");
 if(/[\r\n?]/.test(v))return null;
 if(/^(?:we (?:finally )?kissed|i kissed you(?: back)?|i returned your kiss|nos besamos|te bese|te devolvi el beso)$/.test(v))return "kiss";
 if(/^(?:we hugged|i hugged you(?: back)?|i returned your hug|nos abrazamos|te abrace|te devolvi el abrazo)$/.test(v))return "affection";
 return null;
}
export type AffectionTurn={id:string;senderId:string;recipientId:string;text:string;createdAt:string;hiddenForIds?:string[];storyId?:string|null;threadId?:string};
export function affectionPair(rows:AffectionTurn[],actor:string,peer:string,since:number,seen:string[],now:number){
 const recent=rows.filter(m=>((m.senderId===actor&&m.recipientId===peer)||(m.senderId===peer&&m.recipientId===actor))&&!m.storyId&&!m.hiddenForIds?.includes(actor)&&!m.hiddenForIds?.includes(peer)).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)).slice(-10);
 for(let i=recent.length-1;i>0;i--){const a=recent[i-1],b=recent[i],t=Date.parse(a.createdAt),u=Date.parse(b.createdAt);if(!Number.isFinite(t)||!Number.isFinite(u)||a.senderId===b.senderId||a.threadId!==b.threadId||t<since||u>now||now-u>3*86400000||u-t>1800000||seen.includes(a.id)||seen.includes(b.id))continue;const kind=confirmedAffection(a.text??"");if(kind&&kind===confirmedAffection(b.text??""))return {kind,at:u,evidence:[a.id,b.id]};}
 return null;
}
