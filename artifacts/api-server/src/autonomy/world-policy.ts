// Deterministic fictional movement. No provider calls or inferred locations.
export type Place={id:string;name:string;world:'buenos-aires'|'seoul';x:number;y:number;kind?:string;rooms?:string[];visualDescription?:string;familiarCharacterIds?:string[];references?:{room?:string;note?:string;angle?:string;light?:string}[]};
export type Position={character:string;from:string|null;to:string;start:number;end:number;route:'streets'|'flight';activity?:{label:string;room:string;at:number;until:number};sourceKey?:string;manualUntil?:number};
export type Plan={id:string;character:string;placeId:string;title:string;start:number;end:number;kind:'event'|'flight';originId?:string;eventId?:string};
export type Visit={id:string;character:string;placeId:string;arrivedAt:number;label?:string};
export type World={places:Place[];positions:Position[];automation?:string[];agenda?:Plan[];visits?:Visit[]};
type Routine={id?:string;title?:string;activity?:string;weekdays?:number[];start?:string;end?:string;location?:string;recurrence?:string;date?:string|null};
export type Actor={id:string;archived?:boolean;configuration?:{routine?:{timezone?:string;entries?:Routine[]}}};
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const zone=(city:Place['world'])=>city==='seoul'?'Asia/Seoul':'America/Argentina/Buenos_Aires';
const minute=(v?:string)=>v&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v)?Number(v.slice(0,2))*60+Number(v.slice(3)):NaN;
function local(now:number,tz:string){const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));const date=p.year+'-'+p.month+'-'+p.day;return {date,minute:Number(p.hour)*60+Number(p.minute),weekday:new Date(date+'T12:00:00Z').getUTCDay()||7};}
export function worldDecision(w:World,actor:Actor,now:number):Position|undefined{
 if(actor.archived||!w.automation?.includes(actor.id))return;
 const p=w.positions.find(x=>x.character===actor.id);
 if(!p||p.end>now||(p.manualUntil??0)>now||(p.activity?.until??0)>now)return;
 const origin=w.places.find(x=>x.id===p.to);if(!origin)return;
 // Explicit overlapping plans are ambiguous; do not choose one silently.
 const due=(w.agenda??[]).filter(a=>a.character===actor.id&&a.start<=now&&a.end>now);
 if(due.length>1)return;
 const plan=due[0];if(plan&&plan.id===p.sourceKey)return;
 let dest:Place|undefined,label='',key='',until=0,flight=false;
 if(plan){dest=w.places.find(x=>x.id===plan.placeId);if(!dest)return;
  flight=plan.kind==='flight';
  // Existing secondary worker runs in 30-minute slots; bounded 35-minute grace.
  if(flight){if(plan.originId!==origin.id||origin.kind!=='airport'||dest.kind!=='airport'||origin.world===dest.world||now-plan.start>35*60000)return;return {character:actor.id,from:origin.id,to:dest.id,start:now,end:plan.end,route:'flight',sourceKey:plan.id};}
  if(dest.world!==origin.world)return;
  label=plan.title;key=plan.id;until=plan.end;
 }else{
  const routine=actor.configuration?.routine;let tz=zone(origin.world);
  try{if(routine?.timezone&&new Intl.DateTimeFormat('en',{timeZone:routine.timezone}).resolvedOptions().timeZone!==new Intl.DateTimeFormat('en',{timeZone:tz}).resolvedOptions().timeZone)return;}catch{return;}
  const clock=local(now,tz);
  const candidates=(routine?.entries??[]).filter(r=>r.id&&r.title&&r.location&&(r.recurrence==='once'?r.date===clock.date:r.weekdays?.includes(clock.weekday))&&minute(r.start)<=clock.minute&&minute(r.end)>clock.minute);
  if(candidates.length!==1)return;
  const r=candidates[0];const matches=w.places.filter(x=>x.world===origin.world&&normalize(x.name)===normalize(r.location!));if(matches.length!==1)return;
  dest=matches[0];label=(r.activity||r.title||'').trim().slice(0,120);key='routine:'+r.id+':'+clock.date;until=now+(minute(r.end)-clock.minute)*60000;
 }
 if(!dest||!label||p.sourceKey===key||key.length>240)return;
 const travel=dest.id===origin.id?0:Math.max(5,Math.min(45,Math.ceil(Math.hypot(dest.x-origin.x,dest.y-origin.y)/2)));
 const end=now+travel*60000;if(end>=until)return;
 return {character:actor.id,from:origin.id,to:dest.id,start:now,end,route:'streets',sourceKey:key,activity:{label:label.slice(0,120),room:'',at:end,until}};
}
export function completedVisit(w:World,actor:string,now:number):Visit|undefined{
 const p=w.positions.find(x=>x.character===actor);if(!p||p.end>now||!p.from||p.from===p.to||!w.places.some(x=>x.id===p.to))return;
 const id=actor+':'+p.end+':'+p.to;if(id.length>300||w.visits?.some(v=>v.id===id))return;
 return {id,character:actor,placeId:p.to,arrivedAt:p.end,...(p.activity?{label:p.activity.label}:{})};
}

export function ownWorldContext(w:World,actor:string,now:number){
 const p=w.positions.find(x=>x.character===actor);if(!p)return;
 const to=w.places.find(x=>x.id===p.to),from=w.places.find(x=>x.id===p.from);if(!to)return;
 const travelling=!!from&&p.end>now;
 const current=travelling?from!:to;
 return {city:current.world,place:current.name.slice(0,80),...(travelling?{destination:to.name.slice(0,80),transport:p.route,arrival:new Date(p.end).toISOString()}:p.activity&&p.activity.at<=now&&p.activity.until>now?{activity:p.activity.label.slice(0,120),room:p.activity.room.slice(0,80)}:{}),date:local(now,zone(current.world)).date};
}

/** Actor-specific perception. Never use other characters' positions, visits or private knowledge. */
export function ownPlacePerception(w:World,actor:string,now:number){
 const p=w.positions.find(x=>x.character===actor);
 if(!p||p.start>now||p.end>now)return undefined;
 const place=w.places.find(x=>x.id===p.to);if(!place)return undefined;
 const room=p.activity&&p.activity.at<=now&&p.activity.until>now?p.activity.room:'';
 const previous=(w.visits??[]).some(v=>v.character===actor&&v.placeId===place.id&&v.arrivedAt<p.end&&v.arrivedAt<=now);
 const familiarity=place.familiarCharacterIds?.includes(actor)||previous?'familiar':'no_prior_visit_recorded';
 // Only explicitly authored visual descriptions, not secret lore or other rooms.
 const description=(place.visualDescription??'').trim().slice(0,900);
 const observations=[...new Set((place.references??[]).filter(r=>room?r.room===room:!r.room).map(r=>(r.note??'').trim()).filter(Boolean))].slice(0,3).join('; ').slice(0,500);
 return {placeId:place.id,place:place.name,room:room||undefined,familiarity,description,observations};
}
export function perceptionText(p:ReturnType<typeof ownPlacePerception>,includeFamiliarity=true){
 if(!p)return '';
 const setting=[p.place,p.room,p.description,p.observations].filter(Boolean).join(' — ');
 return 'Current observed fictional setting (reference facts, not dialogue or actions): '+setting.slice(0,1400)+(includeFamiliarity?(p.familiarity==='familiar'?'. This place is familiar to you.':'. No previous visit is recorded; do not invent memories or assert this must be the first visit.'):'')+'. Use only currently visible details, naturally and when relevant. Never imply this describes another person’s location or private knowledge.';
}
