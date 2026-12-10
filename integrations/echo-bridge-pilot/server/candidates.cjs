"use strict";
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
// Conservative, bilingual literal evidence only. No extra model request.
// All candidates require review; a promise, question, or model-generated claim is never canon.
function classify(value,speaker){
 if(typeof value!=="string"||!value.trim()||value.length>600)return null;
 const quote=value.trim();
 const evidence=quote.replace(/^no te olvides de que\s+/iu,"");
 if(/[?¿]/u.test(quote)||/\b(?:if|maybe|perhaps|imagine|suppose|pretend|might|could|would|not|never|no|si|quiz[aá]s|tal vez|imagina|supongamos|podr[ií]a|nunca)\b/iu.test(evidence))return null;
 let kind=null;
 if(speaker==="user"&&/\b(?:remember that|keep in mind that|record[aá] que|acordate de que|acordate que|no te olvides de que|anot[aá] que)\b/iu.test(quote))kind="explicit_memory";
 else if(/\b(?:i promise|we agreed|i will|i'll|we will|we'll|te prometo|prometimos|acordamos|confirmamos|me comprometo)\b/iu.test(quote))kind="possible_commitment";
 else if(/\b(?:we are officially|we're officially|we broke up|we got together|somos pareja|nos separamos|estamos juntos|nos pusimos de novios)\b/iu.test(quote))kind="possible_relationship";
 else if(speaker==="user"&&/\b(?:we met|we finished|we booked|we arrived|we released|nos conocimos|terminamos|reservamos|llegamos|publicamos|lanzamos)\b/iu.test(quote))kind="possible_event";
 return kind?{speaker,kind,quote}:null;
}
function extract(row){return [classify(row.raw_message,"user"),classify(row.answer,"character")].filter(Boolean);}
function candidateStore(pool,kinId){
 async function scan(){
  const c=await pool.connect();
  try{
   await c.query("BEGIN");
   const r=await c.query("SELECT id,thread_id,raw_message,answer FROM echo_bridge_pilot_jobs WHERE kin_id=$1 AND status='done' AND thread_id IS NOT NULL AND raw_message IS NOT NULL AND memory_scanned_at IS NULL ORDER BY completed_at,id LIMIT 8 FOR UPDATE SKIP LOCKED",[kinId]);
   for(const row of r.rows){
    for(const v of extract(row))await c.query("INSERT INTO echo_bridge_pilot_memory_candidates(kin_id,thread_id,source_job_id,speaker,kind,quote) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(source_job_id,speaker) DO NOTHING",[kinId,row.thread_id,row.id,v.speaker,v.kind,v.quote]);
    await c.query("UPDATE echo_bridge_pilot_jobs SET memory_scanned_at=now() WHERE id=$1 AND kin_id=$2",[row.id,kinId]);
   }
   await c.query("COMMIT");return r.rows.length;
  }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
 }
 async function list(input){
  if(!uuid(input.threadId))throw Error("invalid thread");
  const r=await pool.query("SELECT id,source_job_id,speaker,kind,quote,status,created_at FROM echo_bridge_pilot_memory_candidates WHERE kin_id=$1 AND thread_id=$2 AND status='pending' ORDER BY created_at DESC,id LIMIT 50",[kinId,input.threadId]);return {candidates:r.rows};
 }
 async function review(input){
  const {threadId,id,decision,fact,tags=[],pinned=false}=input;
  if(!uuid(threadId)||!uuid(id)||!["approve","reject"].includes(decision))throw Error("invalid review");
  if(decision==="approve"&&(typeof fact!=="string"||!fact.trim()||fact.length>600||!Array.isArray(tags)||tags.length>8||tags.some(t=>typeof t!=="string"||t.length>40)||typeof pinned!=="boolean"))throw Error("explicit confirmed fact required");
  const c=await pool.connect();
  try{
   await c.query("BEGIN");
   const r=await c.query("SELECT status FROM echo_bridge_pilot_memory_candidates WHERE kin_id=$1 AND thread_id=$2 AND id=$3 FOR UPDATE",[kinId,threadId,id]);
   if(!r.rows.length)throw Error("candidate not found");
   const target=decision==="approve"?"approved":"rejected";
   if(r.rows[0].status!=="pending"){if(r.rows[0].status!==target)throw Error("already reviewed");await c.query("COMMIT");return {status:target,id};}
   if(decision==="approve")await c.query("INSERT INTO echo_bridge_pilot_memories(kin_id,thread_id,id,fact,tags,pinned) VALUES($1,$2,$3,$4,$5,$6)",[kinId,threadId,id,fact,tags,pinned]);
   await c.query("UPDATE echo_bridge_pilot_memory_candidates SET status=$4 WHERE kin_id=$1 AND thread_id=$2 AND id=$3",[kinId,threadId,id,target]);
   await c.query("COMMIT");return {status:target,id};
  }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
 }
 return {scan,list,review};
}
function scanner(store,{schedule=setTimeout,cancel=clearTimeout,onError=()=>{}}={}){
 let running=false,again=false,timer=null,stopped=false,failures=0;
 function kick(delay=250){if(stopped)return;if(running){again=true;return;}if(timer!==null)return;timer=schedule(()=>{timer=null;void step();},delay);}
 async function step(){if(stopped||running)return;running=true;let count=0;try{count=await store.scan();failures=0;}catch{failures++;onError();}finally{running=false;const more=again||count===8;again=false;if(failures>0&&failures<=3)kick(1000*failures);else if(more)kick();}}
 function stop(){stopped=true;if(timer!==null)cancel(timer);timer=null;}
 return {kick,step,stop};
}
module.exports={extract,classify,candidateStore,scanner};
