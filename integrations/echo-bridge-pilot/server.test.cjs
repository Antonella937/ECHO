"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {once}=require("node:events");
const {jobs}=require("./server/jobs.cjs"),{makeServer}=require("./server/standalone.cjs");
const {dispatcher}=require("./server/dispatch.cjs");
const id="aaaa1111-aaaa-aaaa-aaaa-aaaaaaaaaaaa",operator="o".repeat(64),bridge="b".repeat(64);
test("same message ID is accepted twice without a second row; changed payload rejected",async()=>{
 const rows=new Map(),pool={query:async(sql,args)=>{
  if(sql.startsWith("INSERT")){if(rows.has(args[0]))return {rows:[]};rows.set(args[0],{wake_hash:args[1],kin_id:args[2],prompt:args[3]});return {rows:[{id:args[0]}]};}
  if(sql.startsWith("SELECT prompt")){const r=rows.get(args[0]);return {rows:r?.kin_id===args[1]?[r]:[]};}
  throw Error("unexpected SQL");
 }};
 const s=jobs(pool,"test_kin","w".repeat(64));
 assert.deepEqual(await s.enqueue("hello",id),{jobId:id,status:"queued"});
 assert.deepEqual(await s.enqueue("hello",id),{jobId:id,status:"existing"});
 await assert.rejects(s.enqueue("changed",id));assert.equal(rows.size,1);
});
test("operator and callback are separately authenticated; enqueue never waits for generation",async()=>{
 let dispatches=0;
 const store={enqueue:async(prompt,jobId)=>({jobId,status:"queued"}),status:async()=>({id,status:"done",answer:"synthetic"}),handle:async()=>({status:"done"})};
 const server=makeServer({store,dispatch:async()=>{dispatches++;return {status:"wake_accepted_not_generated"};},operatorToken:operator,bridgeToken:bridge});
 server.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/api/bridge-pilot/";
 const post=(op,token,body={jobId:id,prompt:"hello"})=>fetch(base+op,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
 try{
  assert.equal((await post("enqueue",bridge)).status,401);
  assert.equal((await post("result",operator)).status,401);
  assert.equal((await post("enqueue",operator,{prompt:"hello"})).status,400);
  const accepted=await post("enqueue",operator);assert.equal(accepted.status,202);assert.equal((await accepted.json()).status,"queued");assert.equal(dispatches,0);
  assert.equal((await post("dispatch",operator)).status,200);assert.equal(dispatches,1);
  assert.equal((await post("status",operator)).status,200);
  assert.equal((await post("result",bridge)).status,200);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test("dispatch carries only wake and ID, and failed network is unconfirmed",async()=>{
 const wake="a".repeat(64),store={wakeForQueuedJob:async()=>({jobId:id,wake})};
 const d=dispatcher("https://in.kinusercontent.com/example",store,async(_url,opts)=>{assert.deepEqual(JSON.parse(opts.body),{jobId:id,wake});throw Error("network");});
 assert.equal((await d(id)).status,"wake_unconfirmed");
 assert.throws(()=>dispatcher("https://example.com/test",store));
});

test("followup retrieves only the confirmed previous job in the selected Kin scope",async()=>{
 const previous="bbbb1111-bbbb-bbbb-bbbb-bbbbbbbbbbbb",rows=new Map();
 const pool={query:async(sql,args)=>{
  if(sql.startsWith("SELECT prompt,answer")){assert.deepEqual(args,[previous,"test_kin"]);return {rows:[{prompt:"Our test phrase is violet umbrella 1234",answer:"Got it."}]};}
  if(sql.startsWith("INSERT")){if(rows.has(args[0]))return {rows:[]};rows.set(args[0],{wake_hash:args[1],prompt:args[3]});return {rows:[{id:args[0]}]};}
  if(sql.startsWith("SELECT prompt,wake_hash"))return {rows:[rows.get(args[0])]};
  throw Error("unexpected SQL");
 }};
 const s=jobs(pool,"test_kin","w".repeat(64));
 assert.equal((await s.enqueueFollowup(id,previous,"What was our phrase?")).status,"queued");
 const prompt=rows.get(id).prompt;assert.ok(prompt.includes("violet umbrella 1234"));assert.ok(prompt.includes("Got it."));assert.ok(prompt.includes("What was our phrase?"));
 assert.equal((await s.enqueueFollowup(id,previous,"What was our phrase?")).status,"existing");
 await assert.rejects(s.enqueueFollowup(id,previous,"changed"));
 await assert.rejects(s.enqueueFollowup(id,id,"same job"));
 const missing=jobs({query:async()=>({rows:[]})},"test_kin","w".repeat(64));
 await assert.rejects(missing.enqueueFollowup(id,previous,"hello"));
});
test("mobile page contains no secrets; followup remains operator-only",async()=>{
 const server=makeServer({store:{enqueueFollowup:async(jobId,previousJobId,message)=>({jobId,status:"queued"})},dispatch:async()=>({}),operatorToken:operator,bridgeToken:bridge});
 server.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port;
 try{
  const page=await fetch(base+"/pilot");assert.equal(page.status,200);assert.match(page.headers.get("content-security-policy"),/frame-ancestors 'none'/);const html=await page.text();assert.ok(!html.includes(operator));assert.ok(!html.includes(bridge));
  const script=await fetch(base+"/pilot.js");assert.equal(script.status,200);assert.ok(!(await script.text()).includes(operator));
  const post=token=>fetch(base+"/api/bridge-pilot/followup",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({jobId:id,previousJobId:"bbbb1111-bbbb-bbbb-bbbb-bbbbbbbbbbbb",message:"test"})});
  assert.equal((await post(bridge)).status,401);assert.equal((await post(operator)).status,202);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test("automatic submit saves first, kicks worker, and cannot be called by bridge token",async()=>{
 const events=[];const store={enqueue:async(prompt,jobId,automatic)=>{events.push(["saved",jobId,automatic]);return {jobId,status:"queued"};}};
 const server=makeServer({store,dispatch:async()=>{throw Error("submit cannot dispatch inline");},operatorToken:operator,bridgeToken:bridge,kickQueue:()=>events.push(["kick"])});
 server.listen(0,"127.0.0.1");await once(server,"listening");
 const url="http://127.0.0.1:"+server.address().port+"/api/bridge-pilot/submit";
 const post=token=>fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({jobId:id,prompt:"test"})});
 try{assert.equal((await post(bridge)).status,401);assert.equal(events.length,0);assert.equal((await post(operator)).status,202);assert.deepEqual(events,[["saved",id,true],["kick"]]);}
 finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test("worker dispatches only a reserved ID and stops polling when empty",async()=>{
 const {worker}=require("./server/queue.cjs");const seen=[],scheduled=[];let job={id,status:"queued"};
 const q=worker({reserve:async()=>{const v=job;job=null;return v;},pending:async()=>!!job},async id=>seen.push(id),{schedule:(fn,delay)=>{scheduled.push({fn,delay});return scheduled.length;},cancel:()=>{}});
 await q.step();assert.deepEqual(seen,[id]);assert.equal(scheduled.length,0);q.stop();
});
test("worker checks persisted queue after an interrupted wake without regenerating locally",async()=>{
 const {worker}=require("./server/queue.cjs");const seen=[],scheduled=[];let tries=0;
 const q=worker({reserve:async()=>++tries===1?{id,status:"started"}:null,pending:async()=>true},async id=>{seen.push(id);throw Error("network");},{schedule:(fn,delay)=>{scheduled.push(delay);return scheduled.length;},cancel:()=>{}});
 await q.step();assert.deepEqual(seen,[id]);assert.deepEqual(scheduled,[5000]);q.stop();
});
test("queue reservation expires exhausted jobs and uses only persisted same-ID leases",async()=>{
 const {queueStore,EXPIRE_SQL,RESERVE_SQL}=require("./server/queue.cjs");const seen=[];
 const q=queueStore({query:async(sql,args)=>{seen.push(sql);assert.deepEqual(args,["test_kin"]);return {rows:sql===RESERVE_SQL?[{id,status:"started"}]:[]};}},"test_kin");
 assert.equal((await q.reserve()).id,id);assert.deepEqual(seen,[EXPIRE_SQL,RESERVE_SQL]);assert.match(RESERVE_SQL,/150 seconds/);assert.match(RESERVE_SQL,/45 seconds/);assert.match(EXPIRE_SQL,/recovery_attempts>=2/);
});
