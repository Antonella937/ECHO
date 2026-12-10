"use strict";
const {randomUUID,randomBytes,createHash,timingSafeEqual}=require("node:crypto");
const hash=s=>createHash("sha256").update(s).digest("hex");
const validId=s=>typeof s==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
const validWake=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
function auth(header,token){if(typeof header!=="string"||typeof token!=="string"||token.length<32)return false;return timingSafeEqual(Buffer.from(hash(header),"hex"),Buffer.from(hash("Bearer "+token),"hex"));}
function jobs(pool,kinId){
 if(!/^[A-Za-z0-9_-]{1,160}$/.test(kinId||""))throw Error("pilot Kin not configured");
 async function enqueue(prompt){if(typeof prompt!=="string"||!prompt.trim()||prompt.length>7900)throw Error("invalid prompt");const jobId=randomUUID(),wake=randomBytes(32).toString("hex");await pool.query("INSERT INTO echo_bridge_pilot_jobs(id,wake_hash,kin_id,prompt) VALUES($1,$2,$3,$4)",[jobId,hash(wake),kinId,prompt]);return {jobId,wake};}
 async function handle(op,input){
  if(!validId(input?.jobId)||!validWake(input?.wake))return {status:"ignored"};
  const key=[input.jobId,hash(input.wake),kinId];
  if(op==="claim"){
   let claimed;
   try{claimed=await pool.query("UPDATE echo_bridge_pilot_jobs SET status='started',claimed_at=now() WHERE id=$1 AND wake_hash=$2 AND kin_id=$3 AND status='queued' RETURNING kin_id,prompt",key);}
   catch(e){if(e.code==="23505")return {status:"busy"};throw e;}
   if(claimed.rows.length)return {status:"claimed",kinId:claimed.rows[0].kin_id,prompt:claimed.rows[0].prompt};
   const r=await pool.query("SELECT status FROM echo_bridge_pilot_jobs WHERE id=$1 AND wake_hash=$2 AND kin_id=$3",key);
   return {status:r.rows[0]?.status==="uncertain"?"started":r.rows[0]?.status||"ignored"};
  }
  if(op==="result"){
   if(typeof input.answer!=="string"||!input.answer.trim()||input.answer.length>4000||!Number.isInteger(input.modelMs)||input.modelMs<0||input.modelMs>120000)throw Error("invalid result");
   const r=await pool.query("UPDATE echo_bridge_pilot_jobs SET status='done',answer=$4,model_ms=$5,completed_at=now() WHERE id=$1 AND wake_hash=$2 AND kin_id=$3 AND status IN ('started','uncertain') RETURNING id",[...key,input.answer,input.modelMs]);
   if(r.rows.length)return {status:"done"};
   const prev=await pool.query("SELECT status,answer,model_ms FROM echo_bridge_pilot_jobs WHERE id=$1 AND wake_hash=$2 AND kin_id=$3",key);
   if(prev.rows[0]?.status==="done"&&prev.rows[0].answer===input.answer&&prev.rows[0].model_ms===input.modelMs)return {status:"done"};
   throw Error("result not accepted");
  }
  if(op==="uncertain"){await pool.query("UPDATE echo_bridge_pilot_jobs SET status='uncertain' WHERE id=$1 AND wake_hash=$2 AND kin_id=$3 AND status='started'",key);return {status:"ack"};}
  throw Error("unknown operation");
 }
 return {enqueue,handle};
}
module.exports={jobs,auth};
