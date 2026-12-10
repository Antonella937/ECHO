"use strict";
const http=require("node:http");
const {auth,jobs}=require("./jobs.cjs");
const {dispatcher}=require("./dispatch.cjs");
const {queueStore,worker}=require("./queue.cjs");
const {memoryStore}=require("./memory.cjs");
const {candidateStore,scanner}=require("./candidates.cjs");
const {transport,pushStore}=require("./push.cjs");
const {createRequire}=require("node:module");
const path=require("node:path");
const {readFileSync}=require("node:fs");
function makeServer({store,dispatch,operatorToken,bridgeToken,kickQueue=()=>{},memory=null,candidates=null,kickMemory=()=>{},push=null,kickPush=()=>{}}){
 if(!operatorToken||operatorToken.length<32||!bridgeToken||bridgeToken.length<32||operatorToken===bridgeToken)throw Error("separate pilot tokens required");
 const callback=new Set(["claim","result","uncertain"]);
 const operator=new Set(["enqueue","followup","submit","submit-followup","dispatch","status","memory-put","memory-submit","echo-memory-submit","memory-candidates","memory-review","push-test","push-status"]);
 return http.createServer(async(req,res)=>{
  const send=(code,body)=>{res.writeHead(code,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(body));};
  if(req.method==="GET"&&req.url==="/healthz")return send(200,{status:"ok",mode:"isolated-pilot"});
  if(req.method==="GET"&&(req.url==="/pilot"||req.url==="/pilot.js")){
   const js=req.url==="/pilot.js";
   res.writeHead(200,{"Content-Type":js?"text/javascript; charset=utf-8":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"});
   return res.end(readFileSync(path.join(__dirname,js?"pilot.js":"pilot.html")));
  }
  const m=/^\/api\/bridge-pilot\/([a-z-]+)$/.exec(req.url||"");
  const op=m?.[1];
  if(req.method!=="POST"||(!callback.has(op)&&!operator.has(op)))return send(404,{error:"not_found"});
  if(!auth(req.headers.authorization,callback.has(op)?bridgeToken:operatorToken))return send(401,{error:"unauthorized"});
  if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]||""))return send(415,{error:"json_required"});
  try{
   let size=0;const chunks=[];
   for await(const chunk of req){size+=chunk.length;if(size>32768){send(413,{error:"too_large"});return;}chunks.push(chunk);}
   const input=JSON.parse(Buffer.concat(chunks).toString("utf8"));
   if(!input||typeof input!=="object"||Array.isArray(input))return send(400,{error:"invalid_input"});
   if(op==="enqueue"){
    if(typeof input.jobId!=="string")return send(400,{error:"job_id_required"});
    const row=await store.enqueue(input.prompt,input.jobId);return send(202,row);
   }
   if(op==="followup"){if(typeof input.jobId!=="string")return send(400,{error:"job_id_required"});return send(202,await store.enqueueFollowup(input.jobId,input.previousJobId,input.message));}
   if(op==="submit"||op==="submit-followup"){
    if(typeof input.jobId!=="string")return send(400,{error:"job_id_required"});
    const row=op==="submit"?await store.enqueue(input.prompt,input.jobId,true):await store.enqueueFollowup(input.jobId,input.previousJobId,input.message,true);
    send(202,row);kickQueue();return;
   }
   if(op==="memory-put"||op==="memory-submit"||op==="echo-memory-submit"){
    if(!memory)return send(503,{error:"memory_disabled"});
    if(op==="memory-put")return send(200,await memory.put(input));
    const row=op==="echo-memory-submit"?await memory.submitEcho(input):await memory.submit(input);send(202,row);kickQueue();return;
   }
   if(op==="memory-candidates"||op==="memory-review"){
    if(!candidates)return send(503,{error:"memory_disabled"});
    return send(200,op==="memory-candidates"?await candidates.list(input):await candidates.review(input));
   }
   if(op==="push-test"||op==="push-status"){
    if(!push)return send(503,{error:"pilot_push_disabled"});
    if(op==="push-status"){const row=await push.status(input.jobId);return send(row?200:404,row||{error:"not_found"});}
    const row=await push.enqueue(input.jobId);send(202,row);kickPush();return;
   }
   if(op==="status"){const row=await store.status(input.jobId);return send(row?200:404,row||{error:"not_found"});}
   if(op==="dispatch")return send(200,await dispatch(input.jobId));
   const result=await store.handle(op,input);send(result.status==="busy"?409:200,result);if(op==="result"||op==="uncertain")kickQueue(1000);if(op==="result"&&result.status==="done")kickMemory();return;
  }catch{if(!res.headersSent)send(409,{error:"operation_unconfirmed"});}
 });
}
async function start(){
 // The free deployment may be provisioned before Kindroid approval. In this
 // mode no database is opened, no secrets are read and every job route is closed.
 if(["setup","setup-db"].includes(process.env.ECHO_BRIDGE_PILOT)){
  const verifyDb=process.env.ECHO_BRIDGE_PILOT==="setup-db";
  if(verifyDb){
   if(!process.env.PILOT_DATABASE_URL)throw Error("pilot database missing");
   const req=createRequire(path.resolve(__dirname,"../../../lib/db/package.json"));
   const {Pool}=req("pg");
   const pool=new Pool({connectionString:process.env.PILOT_DATABASE_URL,connectionTimeoutMillis:5000,statement_timeout:5000,max:1});
   try{
    const check=await pool.query("SELECT current_database() AS db,current_user AS role,to_regclass('public.echo_bridge_pilot_jobs') IS NOT NULL AS ready");
    const row=check.rows[0];
    if(row.db!=="echo_bridge_pilot"||row.role!=="echo_bridge_pilot_worker"||row.ready!==true)throw Error("pilot database isolation check failed");
    console.log("Pilot database isolation verified");
   }finally{await pool.end();}
  }
  const server=http.createServer((req,res)=>{
   const health=req.method==="GET"&&req.url==="/healthz";
   res.writeHead(health?200:503,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
   res.end(JSON.stringify(health?{status:"ok",mode:verifyDb?"setup-db":"setup",databaseVerifiedAtStartup:verifyDb,generationEnabled:false}:{error:"pilot_disabled"}));
  });
  server.listen(Number(process.env.PORT||10000),"0.0.0.0");
  process.on("SIGTERM",()=>server.close());
  return;
 }
 if(process.env.ECHO_BRIDGE_PILOT!=="isolated")throw Error("pilot disabled");
 if(!process.env.PILOT_DATABASE_URL||!process.env.PILOT_KINDROID_WEBHOOK)throw Error("pilot database and webhook required");
 // Resolve the existing pinned workspace PostgreSQL dependency; never load production DB config.
 const req=createRequire(path.resolve(__dirname,"../../../lib/db/package.json"));
 const {Pool}=req("pg");
 const pool=new Pool({connectionString:process.env.PILOT_DATABASE_URL,connectionTimeoutMillis:5000,statement_timeout:5000,max:4});
 pool.on("error",()=>console.error("Pilot database idle connection error"));
 await pool.query("SELECT id,automatic,wake_attempts,recovery_attempts,next_wake_at FROM echo_bridge_pilot_jobs LIMIT 0");
 const memory=memoryStore(pool,process.env.PILOT_KIN_ID,process.env.PILOT_WAKE_KEY);
 const store=jobs(pool,process.env.PILOT_KIN_ID,process.env.PILOT_WAKE_KEY,memory);
 const dispatch=dispatcher(process.env.PILOT_KINDROID_WEBHOOK,store);
 const queue=worker(queueStore(pool,process.env.PILOT_KIN_ID),dispatch,{onError:()=>console.warn("Pilot queue operation unconfirmed")});
 const candidates=candidateStore(pool,process.env.PILOT_KIN_ID);
 const memoryWorker=scanner(candidates,{onError:()=>console.warn("Pilot memory scan unconfirmed")});
 const push=process.env.PILOT_PUSH_ENABLED==="true"?pushStore(pool,process.env.PILOT_KIN_ID,process.env.PILOT_PUSH_OWNER_ID):null;
 const sendPush=push?transport({key:process.env.ECHO_ONESIGNAL_REST_API_KEY,ownerId:process.env.PILOT_PUSH_OWNER_ID}):null;
 let pushTimer=null,pushRunning=false,pushStopped=false,pushAgain=false;
 function kickPush(delay=0){if(!push||pushStopped)return;if(pushRunning){pushAgain=true;return;}if(pushTimer!==null)return;pushTimer=setTimeout(()=>{pushTimer=null;void drainPush();},delay);}
 async function drainPush(){if(pushStopped||pushRunning)return;pushRunning=true;let pending=false;try{const row=await push.reserve();if(row)await push.finish(row,await sendPush(row));pending=await push.pending();}catch{pending=true;console.warn("Pilot push operation unconfirmed");}finally{pushRunning=false;const again=pushAgain;pushAgain=false;if(again||pending)kickPush(again?0:5000);}}
 const server=makeServer({store,dispatch,operatorToken:process.env.PILOT_OPERATOR_TOKEN,bridgeToken:process.env.PILOT_BRIDGE_TOKEN,kickQueue:queue.kick,memory,candidates,kickMemory:memoryWorker.kick,push,kickPush});
 server.listen(Number(process.env.PORT||10000),"0.0.0.0");
 queue.kick();memoryWorker.kick();kickPush();
 process.on("SIGTERM",()=>{queue.stop();memoryWorker.stop();pushStopped=true;if(pushTimer!==null)clearTimeout(pushTimer);server.close(()=>pool.end());});
}
module.exports={makeServer};
if(require.main===module)start().catch(()=>{console.error("Pilot startup refused; check isolated configuration");process.exitCode=1;});
