import {db} from '@workspace/db';
import {sql} from 'drizzle-orm';
import {getWebSettings,runPublicSearch} from '../lib/public-web-canon';
import {listLiveOptInTargets,readOwnerControls} from './repository';
import {resolveSocialPermissions} from './policy';
// Invoked only after the durable secondary slot claim. At most one request per slot.
// Candidates remain unapproved; no actual universe event is created.
export async function scanAutonomousPublicCanon(){
 if(process.env.ECHO_PUBLIC_WEB_ENABLED!=='true'||process.env.ECHO_AUTONOMOUS_PUBLIC_CANON_ENABLED!=='true'||!process.env.TAVILY_API_KEY)return;
 const date=new Date().toISOString().slice(0,10),id='auto-career:'+date;
 const targets=(await listLiveOptInTargets()).filter(t=>t.socialEnabled&&resolveSocialPermissions(t.socialPermissions).secondaryActions);
 for(const t of targets.slice(0,100)){
 const s={owner:t.ownerId,universe:t.universeId,actor:t.characterId},v=await getWebSettings(s).catch(()=>null);
 if(!v?.enabled||!v.canonEnabled||!v.autoRefresh||!v.publicName)continue;
 const prior=await db.execute(sql`SELECT 1 FROM echo_phone_web_search WHERE owner_id=${s.owner} AND universe_id=${s.universe} AND character_id=${s.actor} AND id=${id}`);
 if(prior.rows.length)continue;
 const c=await readOwnerControls(s.owner,s.universe);
 if(!c.liveExecutionEnabled||c.globalKillSwitchEngaged||!c.characters.get(s.actor)?.enabled||!resolveSocialPermissions(c.characters.get(s.actor)?.socialPermissions).secondaryActions)continue;
 await runPublicSearch(s,{kind:'career',id}).catch(()=>{});
 return;
 }
}
