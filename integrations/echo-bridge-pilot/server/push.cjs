"use strict";
const APP_ID="96bd4106-2422-40f1-a5dd-238b511758d8";
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
function transport({key,ownerId,request=fetch}){
 if(!key||!/^user_[A-Za-z0-9]+$/.test(ownerId||""))throw Error("missing explicit pilot push configuration");
 return async row=>{
  if(row.owner_id!==ownerId||!uuid(row.request_id))throw Error("push scope mismatch");
  try{
   const r=await request("https://api.onesignal.com/notifications",{method:"POST",headers:{Authorization:"Key "+key,"Content-Type":"application/json"},body:JSON.stringify({app_id:APP_ID,target_channel:"push",include_aliases:{external_id:[ownerId]},headings:{en:"ECHO · Prueba de conexión",es:"ECHO · Prueba de conexión"},contents:{en:"Una respuesta de prueba quedó guardada.",es:"Una respuesta de prueba quedó guardada."},url:"https://echo-3o2.pages.dev/messages",idempotency_key:row.request_id,data:{category:"bridge_pilot_test"}}),signal:AbortSignal.timeout(15000),redirect:"error"});
   if(r.status===429||r.status>=500){const raw=r.headers.get("retry-after");const seconds=raw&&/^\d+$/.test(raw)?Number(raw):raw?Math.ceil((Date.parse(raw)-Date.now())/1000):0;return {status:"retry",delay:Math.max(60,Number.isFinite(seconds)?seconds:0)};}
   if(!r.ok)return {status:"failed"};
   const v=await r.json();
   return typeof v.id==="string"&&v.id?{status:"accepted",providerId:v.id}:{status:"no_subscription"};
  }catch{return {status:"retry",delay:60};}
 };
}
function pushStore(pool,kinId,ownerId){
 async function enqueue(jobId){
  if(!uuid(jobId))throw Error("invalid job");
  const r=await pool.query("INSERT INTO echo_bridge_pilot_push(job_id,owner_id) SELECT id,$3 FROM echo_bridge_pilot_jobs WHERE id=$1 AND kin_id=$2 AND status='done' ON CONFLICT(job_id) DO NOTHING RETURNING job_id",[jobId,kinId,ownerId]);
  if(!r.rows.length){const old=await status(jobId);if(!old)throw Error("confirmed job required");}
  return {jobId,status:r.rows.length?"queued":"existing"};
 }
 async function status(jobId){
  if(!uuid(jobId))throw Error("invalid job");
  const r=await pool.query("SELECT p.job_id,p.status,p.attempts FROM echo_bridge_pilot_push p JOIN echo_bridge_pilot_jobs j ON j.id=p.job_id WHERE p.job_id=$1 AND j.kin_id=$2 AND p.owner_id=$3",[jobId,kinId,ownerId]);return r.rows[0]||null;
 }
 async function reserve(){
  await pool.query("UPDATE echo_bridge_pilot_push SET status='failed' WHERE owner_id=$1 AND status='queued' AND (created_at<now()-interval '1 day' OR (attempts>=3 AND next_attempt_at<=now()))",[ownerId]);
  const r=await pool.query("WITH head AS (SELECT p.job_id FROM echo_bridge_pilot_push p JOIN echo_bridge_pilot_jobs j ON j.id=p.job_id WHERE p.owner_id=$1 AND j.kin_id=$2 AND p.status='queued' AND p.attempts<3 AND p.next_attempt_at<=now() ORDER BY p.created_at,p.job_id LIMIT 1 FOR UPDATE OF p SKIP LOCKED) UPDATE echo_bridge_pilot_push p SET attempts=p.attempts+1,next_attempt_at=now()+interval '60 seconds' FROM head WHERE p.job_id=head.job_id RETURNING p.*",[ownerId,kinId]);return r.rows[0]||null;
 }
 async function finish(row,result){
  const status=result.status==="retry"?(row.attempts>=3?"failed":"queued"):result.status;
  await pool.query("UPDATE echo_bridge_pilot_push SET status=$4,provider_id=$5,next_attempt_at=now()+($6::double precision * interval '1 second') WHERE job_id=$1 AND owner_id=$2 AND attempts=$3 AND status='queued'",[row.job_id,ownerId,row.attempts,status,result.providerId??null,result.delay??60]);
 }
 async function pending(){const r=await pool.query("SELECT EXISTS(SELECT 1 FROM echo_bridge_pilot_push p JOIN echo_bridge_pilot_jobs j ON j.id=p.job_id WHERE p.owner_id=$1 AND j.kin_id=$2 AND p.status='queued') AS pending",[ownerId,kinId]);return r.rows[0]?.pending===true;}
 return {enqueue,status,reserve,finish,pending};
}
module.exports={transport,pushStore};
