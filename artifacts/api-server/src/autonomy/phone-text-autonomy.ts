import {randomUUID} from 'node:crypto';
import {db} from '@workspace/db';
import {sql} from 'drizzle-orm';
import {readUniverse} from '../lib/universeRepository';
import {commState,canText,textKinRoute,draftIsolatedText} from '../routes/character-phone';
import {listLiveOptInTargets,readOwnerControls} from './repository';
import {z} from 'zod';
const routes=z.array(z.object({ownerId:z.string().min(1).max(120),universeId:z.string().min(1).max(120),actor:z.string().min(1).max(120),peer:z.string().min(1).max(120),start:z.boolean(),reply:z.boolean()}).strict()).max(100);
const DAY=86400000;
type State=z.infer<typeof commState>;
type Route=z.infer<typeof routes>[number];
const pair=(s:State,a:string,b:string)=>s.messages.filter(m=>m.from===a&&m.to===b||m.from===b&&m.to===a).sort((x,y)=>x.date.localeCompare(y.date)||x.id.localeCompare(y.id));
export function phoneTextOpportunity(s:State,r:Route,now:number){
 if(r.actor===r.peer||!canText(s,r.actor,r.peer)||s.messages.length>=3000)return;
 if((s.textAutoAttempts??[]).some(a=>a.actor===r.actor&&now-Date.parse(a.at)<DAY))return;
 const rows=pair(s,r.actor,r.peer);const last=rows.at(-1);
 if(last&&last.hiddenFor?.includes(r.actor))return;
 const age=last?now-Date.parse(last.date):Infinity;
 if(r.reply&&last&&last.from===r.peer&&age>=60000&&age<DAY&&!last.audioRef)return {anchor:last.id,history:rows.filter(m=>!m.hiddenFor?.includes(r.actor)),direction:'Respond naturally to the latest Texts message if appropriate.',fingerprint:JSON.stringify(last)};
 if(r.start&&age>=3*DAY)return {anchor:last?.id,history:rows.filter(m=>!m.hiddenFor?.includes(r.actor)),direction:'If there is a natural reason to reach out, initiate a brief Texts conversation. Otherwise SKIP.',fingerprint:JSON.stringify(last??null)};
 return undefined;
}
async function read(r:Route){const row=(await db.execute(sql`SELECT revision,state FROM echo_phone_comms WHERE owner_id=${r.ownerId} AND universe_id=${r.universeId}`)).rows[0];if(!row)return;return {revision:Number(row.revision),state:commState.parse(row.state)};}
async function write(r:Route,revision:number,state:State){const v=JSON.stringify(state);const row=(await db.execute(sql`UPDATE echo_phone_comms SET state=${v}::jsonb,revision=revision+1,updated_at=now() WHERE owner_id=${r.ownerId} AND universe_id=${r.universeId} AND revision=${revision} RETURNING revision`)).rows[0];return !!row;}
async function eligible(r:Route){
 const controls=await readOwnerControls(r.ownerId,r.universeId);
 if(!controls.liveExecutionEnabled||controls.globalKillSwitchEngaged||!controls.characters.get(r.actor)?.enabled)return false;
 const u=await readUniverse(r.ownerId,r.universeId);const w=u.state as {primaryCharacterId?:string;characters?:{id:string;archived?:boolean}[]}|null;
 return !!w&&w.primaryCharacterId!==r.actor&&w.characters?.some(c=>c.id===r.actor&&!c.archived)&&w.characters?.some(c=>c.id===r.peer&&!c.archived);
}
// Called only in the existing globally claimed secondary slot. Persist the
// attempt before provider dispatch; ambiguous or failed calls are never retried.
export async function scanAutonomousTexts(){
 if(process.env.ECHO_AUTONOMOUS_TEXTS_ENABLED!=='true')return;
 const config=routes.parse(JSON.parse(process.env.ECHO_AUTONOMOUS_TEXTS_ROUTES_JSON??'[]'));
 const opted=await listLiveOptInTargets();
 for(const r of config){
 if(!opted.some(t=>t.ownerId===r.ownerId&&t.universeId===r.universeId&&t.characterId===r.actor&&t.socialEnabled)||!textKinRoute(r.ownerId,r.universeId,r.actor,r.peer)||!await eligible(r))continue;
 const snap=await read(r);if(!snap)continue;const now=Date.now();const choice=phoneTextOpportunity(snap.state,r,now);if(!choice)continue;
 const id=randomUUID();const at=new Date(now).toISOString();
 const attempts=(snap.state.textAutoAttempts??[]).filter(a=>now-Date.parse(a.at)<7*DAY);
 if(attempts.length>=2000||!await write(r,snap.revision,{...snap.state,textAutoAttempts:[...attempts,{id,actor:r.actor,peer:r.peer,at,anchor:choice.anchor}]}))continue;
 // One model call at most globally per slot, even if it fails.
 const text=await draftIsolatedText(r.ownerId,r.universeId,r.actor,r.peer,choice.history,choice.direction,true);
 if(text.toUpperCase()==='SKIP'||!await eligible(r))return;
 for(let n=0;n<4;n++){const fresh=await read(r);if(!fresh||!canText(fresh.state,r.actor,r.peer)||fresh.state.messages.length>=3000)return;
 const last=pair(fresh.state,r.actor,r.peer).at(-1);if(last?.id!==choice.anchor||JSON.stringify(last??null)!==choice.fingerprint||last?.hiddenFor?.includes(r.actor)||!fresh.state.textAutoAttempts?.some(a=>a.id===id))return;
 if(fresh.state.messages.some(m=>m.id===id))return;
 if(await write(r,fresh.revision,{...fresh.state,messages:[{id,from:r.actor,to:r.peer,text,date:new Date().toISOString()},...fresh.state.messages]}))return;
 }
 return;
 }
}
