export type WorldCity='buenos-aires'|'seoul';
export type WorldLight='day'|'evening'|'night';
export type WorldPhotoReference={id:string;mediaRef:string;room:string;light:WorldLight|'any';angle:string;note:string};
export type WorldPlace={references?:WorldPhotoReference[];visualDescription?:string;familiarCharacterIds?:string[];id:string;name:string;world:WorldCity;x:number;y:number;kind?:string;lore?:string;rooms?:string[];canon?:string;resident?:string;architecture?:string};
export type WorldPosition={character:string;from:string|null;to:string;start:number;end:number;route:'streets'|'flight';sourceKey?:string;manualUntil?:number;activity?:{label:string;room:string;at:number;until:number}};
export type WorldPlan={id:string;character:string;placeId:string;title:string;start:number;end:number;kind:'event'|'flight';originId?:string;eventId?:string};
export type WorldVisit={id:string;character:string;placeId:string;arrivedAt:number;label?:string};
export type WorldState={places:WorldPlace[];positions:WorldPosition[];automation?:string[];agenda?:WorldPlan[];visits?:WorldVisit[]};
export const worldNames:Record<WorldCity,string>={'buenos-aires':'Buenos Aires',seoul:'Seoul'};
export const streetXs=[12,31,51,74,94],streetYs=[16,36,56,76,96];
export const worldZone=(w:WorldCity)=>w==='seoul'?'Asia/Seoul':'America/Argentina/Buenos_Aires';
export function worldClock(w:WorldCity,now:number){return new Intl.DateTimeFormat('en-GB',{timeZone:worldZone(w),hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(now));}
export function worldLight(w:WorldCity,now:number):WorldLight{const h=Number(worldClock(w,now).slice(0,2));return h<6||h>=20?'night':h<8||h>=17?'evening':'day';}
type XY=[number,number];
export function worldRoute(from:WorldPlace,to:WorldPlace):XY[]{if(from.world!==to.world)return [];if(from.world==='buenos-aires'){
 const a:XY=[from.x,from.y],b:XY=[to.x,to.y],side=(p:WorldPlace)=>p.y>=75?1:0;
 // Both riverbanks have a separate road network. Cross only at the bridge decks.
 if(side(from)!==side(to)||from.kind==='bridge'||to.kind==='bridge'){
  const candidates=[31,74].map(x=>{const north=68,south=82,entry=side(from)?south:north,exit=side(to)?south:north;const pts:XY[]=[a,[from.x,entry],[x,entry],[x,exit],[to.x,exit],b];if(from.kind==='bridge')pts.splice(1,2,[from.x,exit]);if(to.kind==='bridge')pts.splice(pts.length-2,1,[to.x,entry]);return pts;});
  const cost=(pts:XY[])=>pts.slice(1).reduce((n,p,i)=>n+Math.hypot(p[0]-pts[i][0],p[1]-pts[i][1]),0);
  if(from.kind==='bridge'&&to.kind==='bridge')return [a,[from.x,68],[to.x,68],b];
  if(from.kind==='bridge')return [a,[from.x,side(to)?82:68],[to.x,side(to)?82:68],b];
  if(to.kind==='bridge')return [a,[from.x,side(from)?82:68],[to.x,side(from)?82:68],b];
  return candidates.sort((x,y)=>cost(x)-cost(y))[0].filter((p,i,arr)=>!i||p[0]!==arr[i-1][0]||p[1]!==arr[i-1][1]);
 }
 const bankRows=side(from)?[82,96]:[16,36,56,68];const nearest=bankRows.reduce((a,b)=>Math.abs(a-from.y)<=Math.abs(b-from.y)?a:b);return ([a,[from.x,nearest],[to.x,nearest],b] satisfies XY[]).filter((p,i,arr)=>!i||p[0]!==arr[i-1][0]||p[1]!==arr[i-1][1]);
}const nearest=(n:number,rows:number[])=>rows.reduce((a,b)=>Math.abs(n-a)<=Math.abs(n-b)?a:b);const ax=nearest(from.x,streetXs),bx=nearest(to.x,streetXs),ay=nearest(from.y,streetYs),by=nearest(to.y,streetYs);const a:XY=[from.x,from.y],b:XY=[to.x,to.y];const candidates:XY[][]=[[a,[ax,from.y],[ax,by],[bx,by],[bx,to.y],b],[a,[from.x,ay],[bx,ay],[bx,to.y],b],[a,[ax,from.y],[ax,by],[to.x,by],b]];const length=(pts:XY[])=>pts.slice(1).reduce((n,p,i)=>n+Math.hypot(p[0]-pts[i][0],p[1]-pts[i][1]),0);return candidates.sort((a,b)=>length(a)-length(b))[0].filter((p,i,arr)=>!i||p[0]!==arr[i-1][0]||p[1]!==arr[i-1][1]);}
export function positionOf(s:WorldState,id:string,now:number){const p=s.positions.find(x=>x.character===id);if(!p)return;const to=s.places.find(x=>x.id===p.to),from=s.places.find(x=>x.id===p.from);if(!to)return;const moving=!!from&&p.end>now&&p.end>p.start;const progress=moving?Math.max(0,Math.min(1,(now-p.start)/(p.end-p.start))):1;let x=to.x,y=to.y;const world=moving&&from?from.world:to.world;if(moving&&from){x=from.x;y=from.y;const points=worldRoute(from,to);const lengths=points.slice(1).map((p,i)=>Math.hypot(p[0]-points[i][0],p[1]-points[i][1]));let remaining=lengths.reduce((a,b)=>a+b,0)*progress;for(let i=0;i<lengths.length;i++){if(remaining<=lengths[i]&&lengths[i]>0){const t=remaining/lengths[i];x=points[i][0]+(points[i+1][0]-points[i][0])*t;y=points[i][1]+(points[i+1][1]-points[i][1])*t;break;}remaining-=lengths[i];}}return {x,y,world,to,moving,progress,minutes:Math.max(0,Math.ceil((p.end-now)/60000)),activity:!moving&&p.activity&&p.activity.until>now?p.activity:undefined};}

export function worldDateTime(city:WorldCity,stamp:number){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:worldZone(city),year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(stamp).map(p=>[p.type,p.value]));return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;}
export function worldTimestamp(city:WorldCity,local:string){if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local))return NaN;const target=Date.parse(local+'Z');if(!Number.isFinite(target))return NaN;let guess=target;for(let i=0;i<3;i++){const delta=target-Date.parse(worldDateTime(city,guess)+'Z');if(delta===0)break;guess+=delta;}return worldDateTime(city,guess)===local?guess:NaN;}
