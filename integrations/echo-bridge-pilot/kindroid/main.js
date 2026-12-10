"use strict";
const {spawnSync}=require("node:child_process");
const {createHash}=require("node:crypto");
const fs=require("node:fs");
const BASE="https://echo-bridge-hyunnn-pilot.onrender.com/api/bridge-pilot";
function kin(args,input,timeout=15000){const r=spawnSync("kin",args,{input,encoding:"utf8",timeout,maxBuffer:1024*1024});if(r.error||r.status!==0)throw Error("kin_command_failed");return r.stdout.trim();}
function askKin(prompt,id,run=kin){return run(["ask",prompt,"--kin",id],undefined,65000);}
function read(path){return kin(["files","get",path]);}
function write(path,value){kin(["files","put",path],JSON.stringify(value));}
async function api(path,body){const r=await fetch(BASE+path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer {{secret:bridge}}"},body:JSON.stringify(body),signal:AbortSignal.timeout(8000),redirect:"error"});if(!r.ok)throw Error("bridge_http_"+r.status);return r.json();}
function validateWake(event, envelope){if(event.trigger!=="inbound"||event.id!=="turn"||!/^inbox\/[A-Za-z0-9._-]+\.json$/.test(event.file))throw Error("invalid_event");const b=typeof envelope.body==="string"?JSON.parse(envelope.body):envelope.body;if(!b||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(b.jobId)||!/^[a-f0-9]{64}$/.test(b.wake))throw Error("invalid_wake");return {jobId:b.jobId,wake:b.wake};}
async function processTurn(event,io){
 const req=validateWake(event,JSON.parse(io.read(event.file)));
 // Only the server can authorize a job, and the inbound body never supplies the prompt or Kin ID.
 const job=await io.api("/claim",req);
 if(job.status==="done"||job.status==="ignored"){io.remove(event.file);return "No new generation";}
 const path="result-"+createHash("sha256").update(req.jobId).digest("hex")+".json";
 if(job.status==="started"){
  // A replay may deliver a saved result but must never regenerate an ambiguous turn.
  let saved;try{saved=JSON.parse(io.read(path));}catch{await io.api("/uncertain",req);return "Previous generation unconfirmed";}
  if(saved.jobId!==req.jobId||typeof saved.answer!=="string"||!saved.answer.trim())throw Error("invalid_saved_result");
  if((await io.api("/result",{...req,...saved})).status!=="done")throw Error("result_unconfirmed");io.remove(event.file);return "Existing result delivered";
 }
 if(job.status!=="claimed"||typeof job.prompt!=="string"||job.prompt.length>7900||!job.prompt.trim()||!/^[A-Za-z0-9_-]{1,160}$/.test(job.kinId))throw Error("invalid_claim");
 const attached=io.attached();if(attached.length!==1||attached[0].id!==job.kinId){await io.api("/uncertain",req);throw Error("pilot_attachment_mismatch");}
 const started=Date.now();let answer;
 try{answer=io.ask(job.prompt,job.kinId);if(typeof answer!=="string"||!answer.trim()||answer.length>4000)throw Error("invalid_answer");}
 catch(error){await io.api("/uncertain",req);io.remove(event.file);const reason=error?.message==="invalid_answer"?"invalid_answer":error?.code==="ERR_INVALID_ARG_TYPE"?"invalid_process_arguments":"ask_failed";return "Generation unconfirmed ("+reason+"); no repeat";}
 const saved={jobId:req.jobId,answer,modelMs:Date.now()-started};io.write(path,saved);
 if((await io.api("/result",{...req,...saved})).status!=="done")throw Error("result_unconfirmed");io.remove(event.file);return "Result delivered";
}
module.exports={processTurn,validateWake,askKin};
if(require.main===module){(async()=>{try{const event=JSON.parse(fs.readFileSync(0,"utf8"));const result=await processTurn(event,{read,write,api,remove:p=>kin(["files","rm",p]),attached:()=>{const x=JSON.parse(kin(["kins","--json"]));return Array.isArray(x)?x:x.kins;},ask:askKin});kin(["end",result]);}catch{try{kin(["end","--failed","Bridge pilot did not confirm delivery"]);}catch{}process.exitCode=1;}})();}
