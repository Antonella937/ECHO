import {randomUUID} from 'node:crypto';
import {db,echoMediaTable} from '@workspace/db';
import {configuredR2,signR2Request} from '../lib/cloudflareR2';
import {getVoiceOwnerControls,narrateSceneTurn} from './voice-adapter';
import {sql} from 'drizzle-orm';
import {readUniverse} from '../lib/universeRepository';
import {commState,textKinRoute,draftIsolatedText} from '../routes/character-phone';
import {listLiveOptInTargets,readOwnerControls} from './repository';
import {z} from 'zod';
const routes=z.array(z.object({ownerId:z.string().min(1).max(120),universeId:z.string().min(1).max(120),actor:z.string().min(1).max(120),peer:z.string().min(1).max(120),start:z.boolean(),reply:z.boolean(),voice:z.boolean().optional(),group:z.boolean().optional()}).strict()).max(100);
import {canText,textPair as pair,textAnchor,phoneTextOpportunity,groupTextOpportunity,groupTextAllowed,TEXT_DAY as DAY} from './phone-text-policy';
type State=z.infer<typeof commState>;
type Route=z.infer<typeof routes>[number];
async function read(r:Route){const row=(await db.execute(sql`SELECT revision,state FROM echo_phone_comms WHERE owner_id=${r.ownerId} AND universe_id=${r.universeId}`)).rows[0];if(!row)return;return {revision:Number(row.revision),state:commState.parse(row.state)};}
async function write(r:Route,revision:number,state:State){const v=JSON.stringify(state);const row=(await db.execute(sql`UPDATE echo_phone_comms SET state=${v}::jsonb,revision=revision+1,updated_at=now() WHERE owner_id=${r.ownerId} AND universe_id=${r.universeId} AND revision=${revision} RETURNING revision`)).rows[0];return !!row;}
async function eligible(r:Route){
 const controls=await readOwnerControls(r.ownerId,r.universeId);
 if(!controls.liveExecutionEnabled||controls.globalKillSwitchEngaged||!controls.characters.get(r.actor)?.enabled)return false;
 const u=await readUniverse(r.ownerId,r.universeId);const w=u.state as {primaryCharacterId?:string;characters?:{id:string;archived?:boolean}[]}|null;
 return !!w&&w.primaryCharacterId!==r.actor&&w.characters?.some(c=>c.id===r.actor&&!c.archived)&&(r.group||w.characters?.some(c=>c.id===r.peer&&!c.archived));
}

async function voiceAllowed(r:Route,s:State){if(!r.group)return canText(s,r.actor,r.peer);const g=s.textGroups?.find(x=>x.id===r.peer);return !!g&&g.members.includes(r.actor)&&groupTextAllowed(s,g,await activeMembers(r));}
function latestVoiceMessage(r:Route,s:State){return r.group?(s.groupMessages??[]).filter(m=>m.groupId===r.peer).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).at(-1):pair(s,r.actor,r.peer).at(-1);}
async function attachVoice(r:Route,id:string,text:string){
 if(!r.voice||process.env.ECHO_AUTONOMOUS_TEXTS_VOICE_ENABLED!=='true'||!await eligible(r))return;
 const ctrl=await getVoiceOwnerControls(r.ownerId);
 if(!ctrl?.ownerEnabled||ctrl.preference==='off'||ctrl.voiceMessagesToday>=ctrl.maxVoiceMessagesPerDay||ctrl.remainingCharacters<text.length)return;
 const storage=configuredR2();if(!storage)return;
 const u=await readUniverse(r.ownerId,r.universeId);
 const world=u.state as {characters?:{id:string;archived?:boolean;configuration?:{voice?:{basicVoiceId?:string}}}[]}|null;
 const actor=world?.characters?.find(c=>c.id===r.actor&&!c.archived);if(!actor)return;
 const before=await read(r);if(!before||!await voiceAllowed(r,before.state))return;
 const message=latestVoiceMessage(r,before.state);
 if(message?.id!==id||message.text!==text||message.audioRef||message.hiddenFor?.length)return;
 const audio=await narrateSceneTurn({ownerId:r.ownerId,universeId:r.universeId,characterId:r.actor,basicVoiceId:actor.configuration?.voice?.basicVoiceId,text});
 if(!audio)return;
 if(!await eligible(r))return;
 const objectPath='/objects/r2/'+randomUUID();
 const upload=await fetch(signR2Request(storage,'PUT',objectPath.slice('/objects/'.length)),{method:'PUT',headers:{'Content-Type':audio.mimeType},body:new Uint8Array(audio.bytes),redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!upload.ok)throw Error('TEXTS_VOICE_UPLOAD_FAILED');
 await db.insert(echoMediaTable).values({ownerId:r.ownerId,objectPath});
 for(let n=0;n<4;n++){const latest=await read(r);if(!latest||!await voiceAllowed(r,latest.state)||!await eligible(r))return;
 const m=latestVoiceMessage(r,latest.state);
 if(m?.id!==id||m.text!==text||m.audioRef||m.hiddenFor?.length)return;
 const next=r.group?{...latest.state,groupMessages:(latest.state.groupMessages??[]).map(x=>x.id===id?{...x,audioRef:objectPath}:x)}:{...latest.state,messages:latest.state.messages.map(x=>x.id===id?{...x,audioRef:objectPath}:x)};
 if(await write(r,latest.revision,next))return;
 }
}


async function activeMembers(r:Route){const u=await readUniverse(r.ownerId,r.universeId);const w=u.state as {characters?:{id:string;archived?:boolean}[]}|null;return new Set((w?.characters??[]).filter(c=>!c.archived).map(c=>c.id));}
async function groupOpportunity(r:Route,s:State,now:number){return groupTextOpportunity(s,r,await activeMembers(r),now);}
async function commitGroup(r:Route,id:string,text:string,choice:NonNullable<Awaited<ReturnType<typeof groupOpportunity>>>){
 for(let n=0;n<4;n++){
 const fresh=await read(r);if(!fresh||!await eligible(r))return;
 const g=fresh.state.textGroups?.find(g=>g.id===r.peer);
 if(!g||!g.members.includes(r.actor)||[...g.members].sort().join('|')!==choice.members||!groupTextAllowed(fresh.state,g,await activeMembers(r)))return;
 const rows=fresh.state.groupMessages??[];const last=rows.filter(m=>m.groupId===g.id).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).at(-1);
 if(rows.length>=3000||rows.some(m=>m.id===id)||last?.id!==choice.anchor||textAnchor(last?{...last,to:g.id}:undefined)!==choice.fingerprint||!fresh.state.textAutoAttempts?.some(a=>a.id===id))return;
 if(await write(r,fresh.revision,{...fresh.state,groupMessages:[{id,groupId:g.id,from:r.actor,text,date:new Date().toISOString(),readBy:[r.actor]},...rows]})){await attachVoice(r,id,text).catch(()=>{});return;}
 }
}

// Called only in the existing globally claimed secondary slot. Persist the
// attempt before provider dispatch; ambiguous or failed calls are never retried.
export async function scanAutonomousTexts(){
 if(process.env.ECHO_AUTONOMOUS_TEXTS_ENABLED!=='true')return;
 const config=routes.parse(JSON.parse(process.env.ECHO_AUTONOMOUS_TEXTS_ROUTES_JSON??'[]'));
 const opted=await listLiveOptInTargets();
 for(const r of config){
 if(!opted.some(t=>t.ownerId===r.ownerId&&t.universeId===r.universeId&&t.characterId===r.actor&&t.socialEnabled)||!textKinRoute(r.ownerId,r.universeId,r.actor,r.peer)||!await eligible(r))continue;
 const snap=await read(r);if(!snap)continue;const now=Date.now();const groupChoice=r.group?await groupOpportunity(r,snap.state,now):undefined;
 const choice=r.group?groupChoice:phoneTextOpportunity(snap.state,r,now);if(!choice)continue;
 const id=randomUUID();const at=new Date(now).toISOString();
 const attempts=(snap.state.textAutoAttempts??[]).filter(a=>now-Date.parse(a.at)<7*DAY);
 if(attempts.length>=2000||!await write(r,snap.revision,{...snap.state,textAutoAttempts:[...attempts,{id,actor:r.actor,peer:r.peer,at,anchor:choice.anchor}]}))continue;
 // One model call at most globally per slot, even if it fails.
 const text=await draftIsolatedText(r.ownerId,r.universeId,r.actor,r.peer,choice.history,choice.direction,true,r.group===true);
 if(text.toUpperCase()==='SKIP'||!await eligible(r))return;
 if(r.group){if(groupChoice)await commitGroup(r,id,text,groupChoice);return;}
 for(let n=0;n<4;n++){const fresh=await read(r);if(!fresh||!canText(fresh.state,r.actor,r.peer)||fresh.state.messages.length>=3000)return;
 const last=pair(fresh.state,r.actor,r.peer).at(-1);if(last?.id!==choice.anchor||textAnchor(last)!==choice.fingerprint||last?.hiddenFor?.includes(r.actor)||!fresh.state.textAutoAttempts?.some(a=>a.id===id))return;
 if(fresh.state.messages.some(m=>m.id===id))return;
 if(await write(r,fresh.revision,{...fresh.state,messages:[{id,from:r.actor,to:r.peer,text,date:new Date().toISOString()},...fresh.state.messages]})){await attachVoice(r,id,text).catch(()=>{});return;}
 }
 return;
 }
}
