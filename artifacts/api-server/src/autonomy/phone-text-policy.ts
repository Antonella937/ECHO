export type TextPermissionState={prefs:Record<string,{hidden?:string[];details?:Record<string,unknown>;aliases:Record<string,string>;favorites:string[]}>;textBlocks?:Record<string,string[]>};
export type TextPolicyMessage={id:string;from:string;to:string;text:string;date:string;audioRef?:string;hiddenFor?:string[];editedAt?:string};
export type TextPolicyState=TextPermissionState&{messages:TextPolicyMessage[];textAutoAttempts?:{actor:string;at:string}[]};
export type TextPolicyRoute={actor:string;peer:string;start:boolean;reply:boolean};
export const TEXT_DAY=86400000;
export function canText(s:TextPermissionState,a:string,b:string){
 const saved=(x:string,y:string)=>{const p=s.prefs[x];return !!p&&!p.hidden?.includes(y)&&!s.textBlocks?.[x]?.includes(y)&&!!(p.details?.[y]||p.aliases[y]||p.favorites.includes(y));};
 return a!==b&&saved(a,b)&&saved(b,a);
}
export const textPair=(s:TextPolicyState,a:string,b:string)=>s.messages.filter(m=>m.from===a&&m.to===b||m.from===b&&m.to===a).sort((x,y)=>x.date.localeCompare(y.date)||x.id.localeCompare(y.id));
export function textAnchor(m?:TextPolicyMessage){return m?JSON.stringify([m.id,m.from,m.to,m.text,m.audioRef??null,m.editedAt??null,[...(m.hiddenFor??[])].sort()]):'empty';}
export function phoneTextOpportunity(s:TextPolicyState,r:TextPolicyRoute,now:number){
 if(r.actor===r.peer||!canText(s,r.actor,r.peer)||s.messages.length>=3000)return undefined;
 if((s.textAutoAttempts??[]).some(a=>a.actor===r.actor&&now-Date.parse(a.at)<TEXT_DAY))return undefined;
 const rows=textPair(s,r.actor,r.peer);const last=rows.at(-1);
 if(last?.hiddenFor?.includes(r.actor))return undefined;
 const age=last?now-Date.parse(last.date):Infinity;
 const base={anchor:last?.id,fingerprint:textAnchor(last),history:rows.filter(m=>!m.hiddenFor?.includes(r.actor))};
 if(r.reply&&last&&last.from===r.peer&&age>=60000&&age<TEXT_DAY&&!last.audioRef)return {...base,direction:'Respond naturally to the latest Texts message if appropriate.'};
 if(r.start&&age>=3*TEXT_DAY)return {...base,direction:'If there is a natural reason to reach out, initiate a brief Texts conversation. Otherwise SKIP.'};
 return undefined;
}

export function groupTextAllowed(s:TextPermissionState,g:{members:string[]},active:Set<string>){return g.members.length>=3&&g.members.length<=8&&new Set(g.members).size===g.members.length&&g.members.every(a=>active.has(a)&&g.members.every(b=>a===b||canText(s,a,b)));}
