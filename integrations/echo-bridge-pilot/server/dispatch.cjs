"use strict";
// Explicit dispatch/replay only. No retry loop and no user text in the webhook.
function dispatcher(webhook,store,request=fetch){
 const url=new URL(webhook);
 if(url.protocol!=="https:"||url.hostname!=="in.kinusercontent.com"||url.username||url.password||url.port||url.hash)throw Error("invalid Kindroid webhook origin");
 return async jobId=>{
  const wake=await store.wakeForQueuedJob(jobId);
  if(!wake)return {status:"already_done_or_missing"};
  const start=performance.now();
  try{const r=await request(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(wake),redirect:"error",signal:AbortSignal.timeout(8000)});
   await r.body?.cancel();return {status:r.ok?"wake_accepted_not_generated":"wake_unconfirmed",dispatchMs:Math.round(performance.now()-start)};
  }catch{return {status:"wake_unconfirmed",dispatchMs:Math.round(performance.now()-start)};}
 };
}
module.exports={dispatcher};
