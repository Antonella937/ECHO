import {db} from '@workspace/db';
import {sql} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import {readUniverse} from '../lib/universeRepository';
import {wellnessState} from '../routes/character-phone';
import {listLiveOptInTargets,readOwnerControls} from './repository';
import {resolveSocialPermissions} from './policy';
import {affectionPair,type AffectionTurn} from './phone-affection-policy';
// No external provider, no intimate inference, no public or model context.
export async function scanAutonomousAffection(){
 if(process.env.ECHO_AUTONOMOUS_AFFECTION_ENABLED!=='true')return;
 const targets=(await listLiveOptInTargets()).filter(t=>t.dmEnabled&&t.socialEnabled&&resolveSocialPermissions(t.socialPermissions).secondaryActions);
 for(const t of targets.slice(0,100)){
 const {ownerId,universeId,characterId}=t;
 const row=(await db.execute(sql`SELECT revision,state FROM echo_phone_wellness WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId}`)).rows[0];
 const parsed=wellnessState.safeParse(row?.state);if(!parsed.success)continue;
 const state=parsed.data,q=state.intimacy,a=q.auto;if(!q.enabled||!a?.enabled||!a.peers.length||q.entries.length>=500||a.seen.length>=1998)continue;
 const controls=await readOwnerControls(ownerId,universeId);if(!controls.liveExecutionEnabled||controls.globalKillSwitchEngaged||!controls.characters.get(characterId)?.enabled||!controls.characters.get(characterId)?.dmEnabled||!resolveSocialPermissions(controls.characters.get(characterId)?.socialPermissions).secondaryActions)continue;
 const u=await readUniverse(ownerId,universeId),w=u.state as {primaryCharacterId?:string;characters?:{id:string;name:string;archived?:boolean;configuration?:{routine?:{timezone?:string}}}[];messages?:AffectionTurn[]}|null;
 const actor=w?.characters?.find(c=>c.id===characterId&&!c.archived);if(!actor||actor.id===w?.primaryCharacterId)continue;
 const permissions=(await db.execute(sql`SELECT character_id,enabled,allowed_peer_ids FROM echo_character_dm_permissions WHERE owner_id=${ownerId} AND universe_id=${universeId}`)).rows;
 const permits=(x:string,y:string)=>permissions.some(r=>r.character_id===x&&r.enabled===true&&Array.isArray(r.allowed_peer_ids)&&r.allowed_peer_ids.includes(y));
 for(const peer of a.peers){
 const other=w?.characters?.find(c=>c.id===peer&&!c.archived);if(!other||peer===characterId)continue;
 if(peer!==w?.primaryCharacterId&&(!permits(characterId,peer)||!permits(peer,characterId)))continue;
 const block=await db.execute(sql`SELECT 1 FROM echo_character_blocks WHERE blocker_owner_id=${ownerId} AND blocked_owner_id=${ownerId} AND blocker_universe_id=${universeId} AND blocked_universe_id=${universeId} AND ((blocker_character_id=${characterId} AND blocked_character_id=${peer}) OR (blocker_character_id=${peer} AND blocked_character_id=${characterId})) LIMIT 1`);if(block.rows.length)continue;
 const hit=affectionPair(w?.messages??[],characterId,peer,Date.parse(a.since),a.seen,Date.now());if(!hit)continue;
 let parts:Intl.DateTimeFormatPart[];try{parts=new Intl.DateTimeFormat('en-CA',{timeZone:actor.configuration?.routine?.timezone||'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(hit.at);}catch{continue;}
 const day=['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');
 const duplicate=q.entries.some(e=>e.kind===hit.kind&&e.partner===other.name.slice(0,100)&&e.day===day);
 const next=wellnessState.parse({...state,intimacy:{...q,auto:{...a,seen:[...a.seen,...hit.evidence]},entries:duplicate?q.entries:[...q.entries,{id:randomUUID(),day,kind:hit.kind,partner:other.name.slice(0,100),title:hit.kind==='kiss'?'Shared kiss':'Shared hug',connection:'',note:'',archived:false,adults:true,source:'auto',evidence:hit.evidence}]}});
 await db.execute(sql`UPDATE echo_phone_wellness SET state=${JSON.stringify(next)}::jsonb,revision=revision+1,updated_at=now() WHERE owner_id=${ownerId} AND universe_id=${universeId} AND character_id=${characterId} AND revision=${Number(row.revision)} RETURNING revision`);
 return;
 }
 }
}
