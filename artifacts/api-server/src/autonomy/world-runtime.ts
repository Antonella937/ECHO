import {db} from '@workspace/db';
import {sql} from 'drizzle-orm';
import {readUniverse} from '../lib/universeRepository';
import {commState} from '../routes/character-phone';
import {listLiveOptInTargets,readOwnerControls} from './repository';
import {worldDecision,completedVisit,type Actor} from './world-policy';
import {resolveSocialPermissions} from './policy';
// Same durable secondary claim as other phone automation. No model calls.
export async function scanAutonomousWorld(){
 if(process.env.ECHO_AUTONOMOUS_WORLD_ENABLED!=='true')return;
 const targets=(await listLiveOptInTargets()).filter(t=>t.socialEnabled&&resolveSocialPermissions(t.socialPermissions).secondaryActions);
 const groups=new Map<string,typeof targets>();
 for(const t of targets){const k=JSON.stringify([t.ownerId,t.universeId]);groups.set(k,[...(groups.get(k)??[]),t]);}
 for(const ts of [...groups.values()].slice(0,20)){
 const {ownerId,universeId}=ts[0];const now=Date.now();
 for(let retry=0;retry<3;retry++){
 const row=(await db.execute(sql`SELECT revision,state FROM echo_phone_comms WHERE owner_id=${ownerId} AND universe_id=${universeId}`)).rows[0];if(!row)break;
 const s=commState.parse(row.state),world=s.world;if(!world?.automation?.length)break;
 const controls=await readOwnerControls(ownerId,universeId);
 if(!controls.liveExecutionEnabled||controls.globalKillSwitchEngaged)break;
 const u=await readUniverse(ownerId,universeId);const data=u.state as {primaryCharacterId?:string;characters?:Actor[]}|null;
 let next={...world,positions:[...world.positions],visits:[...(world.visits??[])]};let changed=false;
 for(const t of ts){
 const actor=data?.characters?.find(c=>c.id===t.characterId&&!c.archived);
 if(!actor||actor.id===data?.primaryCharacterId||!world.automation.includes(actor.id)||!controls.characters.get(actor.id)?.enabled||!resolveSocialPermissions(controls.characters.get(actor.id)?.socialPermissions).secondaryActions)continue;
 const visit=completedVisit(next,actor.id,now);if(visit){next.visits=[...next.visits,visit].slice(-1000);changed=true;}
 const choice=worldDecision(next,actor,now);if(choice){next.positions=next.positions.map(p=>p.character===actor.id?choice:p);changed=true;}
 }
 if(!changed)break;
 const result=await db.execute(sql`UPDATE echo_phone_comms SET state=${JSON.stringify({...s,world:next})}::jsonb,revision=revision+1,updated_at=now() WHERE owner_id=${ownerId} AND universe_id=${universeId} AND revision=${Number(row.revision)} RETURNING revision`);
 if(result.rows[0])break;
 }
 }
}
