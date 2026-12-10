"use strict";
// Only explicit /submit jobs participate. Previously submitted/manual jobs never auto-replay.
// A lease is committed BEFORE the external wake. Restarts can only replay the same ID.
// Native bridge checkpoints replies; a replay of a started job may deliver a checkpoint,
// but the bridge never asks the model again for that job.
const EXPIRE_SQL=`UPDATE echo_bridge_pilot_jobs SET status='uncertain'
 WHERE kin_id=$1 AND automatic AND next_wake_at<=now() AND (
 (status='queued' AND wake_attempts>=3) OR
 (status='started' AND recovery_attempts>=2 AND claimed_at<=now()-interval '150 seconds')
 )`;
const RESERVE_SQL=`WITH head AS (
 SELECT id FROM echo_bridge_pilot_jobs j
 WHERE j.kin_id=$1 AND j.automatic AND j.status IN ('queued','started')
 AND (
 j.status='started' OR
 NOT EXISTS (SELECT 1 FROM echo_bridge_pilot_jobs a WHERE a.status='started')
 )
 ORDER BY CASE WHEN j.status='started' THEN 0 ELSE 1 END,j.created_at,j.id LIMIT 1
 )
 UPDATE echo_bridge_pilot_jobs j SET
 wake_attempts=j.wake_attempts+CASE WHEN j.status='queued' THEN 1 ELSE 0 END,
 recovery_attempts=j.recovery_attempts+CASE WHEN j.status='started' THEN 1 ELSE 0 END,
 next_wake_at=now()+interval '45 seconds'
 FROM head WHERE j.id=head.id AND j.kin_id=$1 AND j.automatic AND j.next_wake_at<=now()
 AND ((j.status='queued' AND j.wake_attempts<3) OR
 (j.status='started' AND j.recovery_attempts<2 AND j.claimed_at<=now()-interval '150 seconds'))
 RETURNING j.id,j.status,j.wake_attempts,j.recovery_attempts`;
function queueStore(pool,kinId){
 return {
  async reserve(){await pool.query(EXPIRE_SQL,[kinId]);const r=await pool.query(RESERVE_SQL,[kinId]);return r.rows[0]||null;},
  async pending(){const r=await pool.query("SELECT EXISTS(SELECT 1 FROM echo_bridge_pilot_jobs WHERE kin_id=$1 AND automatic AND status IN ('queued','started')) AS pending",[kinId]);return r.rows[0]?.pending===true;}
 };
}
// Event-driven when idle. A bounded timer checks persisted leases only while work is outstanding.
// A restarted process resumes at startup. Free Render suspension is still a limitation.
function worker(store,dispatch,{schedule=setTimeout,cancel=clearTimeout,onError=()=>{}}={}){
 let timer=null,running=false,again=false,stopped=false;
 function kick(delay=0){
  if(stopped)return;
  if(running){again=true;return;}
  if(timer!==null)cancel(timer);
  timer=schedule(()=>{timer=null;void step();},delay);
 }
 async function step(){
  if(stopped||running)return;
  running=true;
  let pending=false;
  try{
   const job=await store.reserve();
   if(job)await dispatch(job.id);
   pending=await store.pending();
  }catch{onError();pending=true;}
  finally{
   running=false;
   if(!stopped){const immediate=again;again=false;if(immediate||pending)kick(immediate?1000:5000);}
  }
 }
 function stop(){stopped=true;if(timer!==null){cancel(timer);timer=null;}}
 return {kick,stop,step};
}
module.exports={queueStore,worker,EXPIRE_SQL,RESERVE_SQL};
