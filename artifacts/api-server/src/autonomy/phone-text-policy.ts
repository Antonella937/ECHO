export type TextPermissionState={prefs:Record<string,{hidden?:string[];details?:Record<string,unknown>;aliases:Record<string,string>;favorites:string[]}>;textBlocks?:Record<string,string[]>};
export type TextPolicyMessage={id:string;from:string;to:string;text:string;date:string;audioRef?:string;imageRef?:string;hiddenFor?:string[];editedAt?:string};
export type TextPolicyState=TextPermissionState&{messages:TextPolicyMessage[];textAutoAttempts?:{id?:string;actor:string;at:string}[]};
export type TextPolicyRoute={actor:string;peer:string;start:boolean;reply:boolean};
export const TEXT_DAY=86400000;
export function canText(s:TextPermissionState,a:string,b:string){
 const saved=(x:string,y:string)=>{const p=s.prefs[x];return !!p&&!p.hidden?.includes(y)&&!s.textBlocks?.[x]?.includes(y)&&!!(p.details?.[y]||p.aliases[y]||p.favorites.includes(y));};
 return a!==b&&saved(a,b)&&saved(b,a);
}
export const textPair=(s:TextPolicyState,a:string,b:string)=>s.messages.filter(m=>m.from===a&&m.to===b||m.from===b&&m.to===a).sort((x,y)=>x.date.localeCompare(y.date)||x.id.localeCompare(y.id));
export function textAnchor(m?:TextPolicyMessage){return m?JSON.stringify([m.id,m.from,m.to,m.text,m.audioRef??null,m.imageRef??null,m.editedAt??null,[...(m.hiddenFor??[])].sort()]):'empty';}
export function phoneTextOpportunity(s:TextPolicyState,r:TextPolicyRoute,now:number){
 if(r.actor===r.peer||!canText(s,r.actor,r.peer)||s.messages.length>=3000)return undefined;
 if((s.textAutoAttempts??[]).some(a=>a.actor===r.actor&&now-Date.parse(a.at)<TEXT_DAY))return undefined;
 const rows=textPair(s,r.actor,r.peer);const last=rows.at(-1);
 if(last?.hiddenFor?.includes(r.actor))return undefined;
 const age=last?now-Date.parse(last.date):Infinity;
 const base={anchor:last?.id,fingerprint:textAnchor(last),history:rows.filter(m=>!m.hiddenFor?.includes(r.actor))};
 if(r.reply&&last&&last.from===r.peer&&age>=60000&&age<TEXT_DAY&&!last.audioRef&&!last.imageRef)return {...base,direction:'Respond naturally to the latest Texts message if appropriate.'};
 if(r.start&&age>=3*TEXT_DAY)return {...base,direction:'If there is a natural reason to reach out, initiate a brief Texts conversation. Otherwise SKIP.'};
 return undefined;
}

export function groupTextAllowed(s:TextPermissionState,g:{members:string[]},active:Set<string>){return g.members.length>=3&&g.members.length<=8&&new Set(g.members).size===g.members.length&&g.members.every(a=>active.has(a)&&g.members.every(b=>a===b||canText(s,a,b)));}

export type GroupTextMessage=Omit<TextPolicyMessage,'to'>&{groupId:string};
export type GroupTextState=TextPolicyState&{groupMessages?:GroupTextMessage[];textGroups?:{id:string;members:string[]}[];textAutoAttempts?:{id?:string;actor:string;at:string}[]};
export function groupTextOpportunity(s:GroupTextState,r:TextPolicyRoute,active:Set<string>,now:number){
 const g=s.textGroups?.find(x=>x.id===r.peer);if(!g||!g.members.includes(r.actor)||!groupTextAllowed(s,g,active)||(s.groupMessages??[]).length>=3000)return undefined;
 if((s.textAutoAttempts??[]).some(a=>a.actor===r.actor&&now-Date.parse(a.at)<TEXT_DAY))return undefined;
 const rows=(s.groupMessages??[]).filter(m=>m.groupId===g.id).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 const last=rows.at(-1);if(last?.hiddenFor?.includes(r.actor))return undefined;
 const age=last?now-Date.parse(last.date):Infinity;
 const base={anchor:last?.id,fingerprint:textAnchor(last?{...last,to:g.id}:undefined),members:[...g.members].sort().join('|'),history:rows.filter(m=>!m.hiddenFor?.includes(r.actor))};
 // Do not trigger a chain of autonomous replies to other autonomous messages.
 if(r.reply&&last&&last.from!==r.actor&&!last.audioRef&&!last.imageRef&&age>=300000&&age<TEXT_DAY&&!(s.textAutoAttempts??[]).some(a=>a.id===last.id))return {...base,direction:'Reply briefly to the latest group message, only if appropriate. Otherwise SKIP.'};
 if(r.start&&age>=3*TEXT_DAY)return {...base,direction:'Start a natural group conversation only if there is a reason. Otherwise SKIP.'};
 return undefined;
}
