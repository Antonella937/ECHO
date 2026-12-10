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

test("context is bounded, includes pinned and relevant memories, excludes inactive or irrelevant",()=>{
 const {buildContext}=require("./server/memory.cjs");
 const memories=[{fact:"The fictional rehearsal is at seven",pinned:true},{fact:"Violet umbrella was our phrase",tags:["umbrella"]},{fact:"Wrong irrelevant fact"},{fact:"Umbrella obsolete",active:false}];
 const h=Array.from({length:8},(_,i)=>({raw_message:"recent "+i+"x".repeat(900),answer:"reply "+i+"y".repeat(1100)}));
 const prompt=buildContext("What about our umbrella?",h,memories);
 assert.ok(prompt.length<=7600);assert.match(prompt,/rehearsal/);assert.match(prompt,/Violet umbrella/);assert.doesNotMatch(prompt,/irrelevant|obsolete/);assert.match(prompt,/recent 0/);
});
test("memory retrieval is scoped by Kin and thread, blocks unresolved earlier turn",async()=>{
 const {memoryStore}=require("./server/memory.cjs");const thread="bbbb1111-bbbb-bbbb-bbbb-bbbbbbbbbbbb";let blocked=true;const queries=[];
 const pool={query:async(sql,args)=>{queries.push([sql,args]);if(sql.startsWith("SELECT id,thread_id"))return {rows:[{id,thread_id:thread,raw_message:"umbrella?",created_at:new Date()}]};assert.equal(args[0],"test_kin");assert.equal(args[1],thread);if(sql.includes("AS blocked"))return {rows:[{blocked}]};if(sql.includes("SELECT raw_message"))return {rows:[{raw_message:"our phrase",answer:"violet umbrella"}]};if(sql.includes("SELECT fact"))return {rows:[{fact:"umbrella memory",tags:[],pinned:false}]};throw Error("unexpected SQL");}};
 const s=memoryStore(pool,"test_kin","w".repeat(64));
 assert.deepEqual(await s.prepare(id,"hash"),{busy:true});assert.equal(queries.length,2);
 blocked=false;const result=await s.prepare(id,"hash");assert.match(result.prompt,/violet umbrella/);assert.match(result.prompt,/umbrella memory/);
});
test("memory endpoints require operator authorization, and submit kicks queue after save",async()=>{
 const events=[];const memory={put:async()=>({status:"saved"}),submit:async()=>{events.push("saved");return {status:"queued"};}};
 const server=makeServer({store:{},dispatch:async()=>{},operatorToken:operator,bridgeToken:bridge,memory,kickQueue:()=>events.push("kick")});
 server.listen(0,"127.0.0.1");await once(server,"listening");const base="http://127.0.0.1:"+server.address().port+"/api/bridge-pilot/";
 const post=(op,token)=>fetch(base+op,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:"{}"});
 try{assert.equal((await post("memory-put",bridge)).status,401);assert.equal((await post("memory-submit",bridge)).status,401);assert.equal((await post("memory-put",operator)).status,200);assert.equal((await post("memory-submit",operator)).status,202);assert.deepEqual(events,["saved","kick"]);}
 finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test("automatic memory candidates preserve evidence and never promote model claims",()=>{
 const {extract,classify}=require("./server/candidates.cjs");
 assert.deepEqual(extract({raw_message:"Remember that rehearsal starts at seven.",answer:"I'll bring the notebook."}),[{speaker:"user",kind:"explicit_memory",quote:"Remember that rehearsal starts at seven."},{speaker:"character",kind:"possible_commitment",quote:"I'll bring the notebook."}]);
 assert.equal(classify("No te olvides de que ensayamos a las siete.","user").kind,"explicit_memory");
 assert.equal(classify("Maybe we booked the trip.","user"),null);
 assert.equal(classify("Did we book it?","user"),null);
 assert.equal(classify("We arrived yesterday.","character"),null);
 assert.equal(classify("We never agreed.","user"),null);
 assert.equal(classify("Remember that "+"x".repeat(610),"user"),null);
});
test("candidate scanner commits exact evidence and scan marker together",async()=>{
 const {candidateStore}=require("./server/candidates.cjs"),seen=[];
 const client={query:async(sql,args)=>{seen.push({sql,args});return {rows:sql.startsWith("SELECT id,thread_id")?[{id,thread_id:"bbbb1111-bbbb-bbbb-bbbb-bbbbbbbbbbbb",raw_message:"We finished the song.",answer:"Nice."}]:[]};},release:()=>seen.push({sql:"released"})};
 const s=candidateStore({connect:async()=>client},"test_kin");
 assert.equal(await s.scan(),1);assert.equal(seen[0].sql,"BEGIN");assert.match(seen[2].sql,/ON CONFLICT/);assert.equal(seen[2].args[5],"We finished the song.");assert.match(seen[3].sql,/memory_scanned_at/);assert.equal(seen[4].sql,"COMMIT");assert.equal(seen[5].sql,"released");assert.ok(!seen.some(x=>x.sql.includes("INSERT INTO echo_bridge_pilot_memories(")));
});
test("candidate approval requires explicit confirmed text and scopes the review",async()=>{
 const {candidateStore}=require("./server/candidates.cjs");const thread="bbbb1111-bbbb-bbbb-bbbb-bbbbbbbbbbbb",seen=[];
 const c={query:async(sql,args)=>{seen.push({sql,args});return {rows:sql.startsWith("SELECT status")?[{status:"pending"}]:[]};},release:()=>{}};
 const s=candidateStore({connect:async()=>c},"test_kin");
 await assert.rejects(s.review({threadId:thread,id,decision:"approve"}));
 assert.equal(seen.length,0);
 assert.equal((await s.review({threadId:thread,id,decision:"approve",fact:"Rehearsal begins at seven."})).status,"approved");
 assert.deepEqual(seen[1].args,["test_kin",thread,id]);assert.match(seen[2].sql,/INSERT INTO echo_bridge_pilot_memories/);assert.equal(seen[2].args[3],"Rehearsal begins at seven.");assert.equal(seen[4].sql,"COMMIT");
});
test("candidate review is operator-only; completed callback acknowledges before memory scan",async()=>{
 const seen=[];const server=makeServer({store:{handle:async()=>{seen.push("saved");return {status:"done"};}},dispatch:async()=>{},operatorToken:operator,bridgeToken:bridge,candidates:{list:async()=>({candidates:[]}),review:async()=>({status:"approved"})},kickMemory:()=>seen.push("scan")});
 server.listen(0,"127.0.0.1");await once(server,"listening");const base="http://127.0.0.1:"+server.address().port+"/api/bridge-pilot/";
 const post=(op,token)=>fetch(base+op,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:"{}"});
 try{assert.equal((await post("memory-candidates",bridge)).status,401);assert.equal((await post("memory-review",bridge)).status,401);assert.equal((await post("memory-candidates",operator)).status,200);assert.equal((await post("result",bridge)).status,200);assert.deepEqual(seen,["saved","scan"]);}
 finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test("OneSignal pilot targets only configured account, hides text, preserves idempotency on retries",async()=>{
 const {transport}=require("./server/push.cjs"),calls=[];
 const ownerId="user_synthetic",row={owner_id:ownerId,request_id:id};
 const send=transport({key:"synthetic_secret",ownerId,request:async(url,opts)=>{calls.push({url,body:JSON.parse(opts.body)});return calls.length===1?new Response("{}",{status:429,headers:{"Retry-After":"120"}}):new Response(JSON.stringify({id:"synthetic-provider-id"}),{status:200});}});
 assert.deepEqual(await send(row),{status:"retry",delay:120});assert.equal((await send(row)).status,"accepted");
 assert.deepEqual(calls[0].body,calls[1].body);assert.deepEqual(calls[0].body.include_aliases,{external_id:[ownerId]});assert.equal(calls[0].body.idempotency_key,id);assert.ok(!JSON.stringify(calls).includes("synthetic_secret"));
 await assert.rejects(send({...row,owner_id:"user_other"}));assert.equal(calls.length,2);
 const empty=transport({key:"test",ownerId,request:async()=>new Response(JSON.stringify({id:""}))});assert.equal((await empty(row)).status,"no_subscription");
});
test("push endpoint is operator-only, explicitly requested and disabled without config",async()=>{
 const seen=[];const make=push=>makeServer({store:{handle:async()=>({status:"done"})},dispatch:async()=>{},operatorToken:operator,bridgeToken:bridge,push,kickPush:()=>seen.push("kick")});
 for(const enabled of [false,true]){
 const server=make(enabled?{enqueue:async jobId=>{seen.push(jobId);return {status:"queued"};}}:null);server.listen(0,"127.0.0.1");await once(server,"listening");
 const base="http://127.0.0.1:"+server.address().port+"/api/bridge-pilot/";
 const post=(op,token)=>fetch(base+op,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({jobId:id})});
 try{assert.equal((await post("push-test",bridge)).status,401);assert.equal((await post("result",bridge)).status,200);assert.equal(seen.length,0);assert.equal((await post("push-test",operator)).status,enabled?202:503);if(enabled)assert.deepEqual(seen,[id,"kick"]);}
 finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
 }
});

test("ECHO memory uses authoritative context and exact unchanged source evidence",()=>{
 const {buildEchoContext,turnProof,echoContext}=require("./server/memory.cjs");
 const threadId="bbbb1111-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
 const evidence={source_job_id:id,source_status:"done",source_user:"We finished rehearsal.",source_answer:"Wonderful."};
 const envelope=echoContext({threadId,message:"rehearsal",context:"Current ECHO dialogue",proofs:[{jobId:id,hash:turnProof(evidence.source_user,evidence.source_answer)}]});
 const memories=[{...evidence,fact:"Confirmed rehearsal",pinned:true},{...evidence,source_user:"Rewound message",fact:"Stale fact",pinned:true},{fact:"Independent owner-approved fact",pinned:true},{fact:"Inactive fact",pinned:true,active:false}];
 const prompt=buildEchoContext("rehearsal",envelope,memories);
 assert.match(prompt,/Current ECHO dialogue/);assert.match(prompt,/Confirmed rehearsal/);assert.match(prompt,/Independent owner-approved fact/);
 assert.doesNotMatch(prompt,/Stale fact|Inactive fact|Wonderful\./);
 const rewound=buildEchoContext("rehearsal",{...envelope,proofs:[]},memories);
 assert.doesNotMatch(rewound,/Confirmed rehearsal|Stale fact/);
 assert.throws(()=>echoContext({threadId,message:"x",context:"ok",proofs:[{jobId:id,hash:"wrong"}]}));
 assert.ok(buildEchoContext("x",{context:"x".repeat(6000),proofs:[]},Array.from({length:8},()=>({fact:"x".repeat(600),pinned:true}))).length<=7600);
});
test("ECHO memory endpoint requires operator token, not bridge callback token",async()=>{
 const seen=[];const server=makeServer({store:{},dispatch:async()=>{},operatorToken:operator,bridgeToken:bridge,memory:{submitEcho:async input=>{seen.push(input);return {jobId:id,status:"queued"};}},kickQueue:()=>seen.push("kick")});
 server.listen(0,"127.0.0.1");await once(server,"listening");const url="http://127.0.0.1:"+server.address().port+"/api/bridge-pilot/echo-memory-submit";
 const post=token=>fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({jobId:id})});
 try{assert.equal((await post(bridge)).status,401);assert.equal(seen.length,0);assert.equal((await post(operator)).status,202);assert.deepEqual(seen,[{jobId:id},"kick"]);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
