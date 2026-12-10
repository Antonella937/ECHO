import { test } from "node:test";
import assert from "node:assert/strict";
import { bridgeScopeMatches, bridgeTurnMatches, bridgeJobId, bridgePrompt, echoBridgeDmProvider, readBridgeResult, bridgeFingerprint, bridgeReceiptKey } from "../src/ai-engine/echo-bridge-dm";
const scope={ownerId:"owner",universeId:"primary",characterId:"private_kin"};
const env={ECHO_BRIDGE_DM_ENABLED:"true",ECHO_BRIDGE_DM_OWNER_ID:"owner",ECHO_BRIDGE_DM_CHARACTER_ID:"private_kin",ECHO_BRIDGE_DM_KIN_ID:"kin_fixture",ECHO_BRIDGE_DM_CUTOVER_AT:"2026-12-10T00:00:00Z",ECHO_BRIDGE_DM_OPERATOR_TOKEN:"x".repeat(64)};
const turn={...scope,kinId:"kin_fixture",messageId:"msg1",createdAt:"2026-12-10T01:00:00Z",prompt:"Latest fictional message",history:[{speaker:"character",text:"Earlier reply"}]};
const input={system:"",context:"",outputSchema:{}};
test("bridge scope is off by default and excludes other owners, universes, characters and old messages",()=>{
 assert.equal(bridgeScopeMatches(scope,{}),false);
 assert.equal(bridgeTurnMatches(scope,turn.createdAt,env),true);
 for(const other of [{...scope,ownerId:"other"},{...scope,universeId:"apartment"},{...scope,characterId:"public_kin"}])assert.equal(bridgeTurnMatches(other,turn.createdAt,env),false);
 assert.equal(bridgeTurnMatches(scope,"2026-12-09",env),false);
 assert.equal(bridgeTurnMatches(scope,turn.createdAt,{...env,ECHO_BRIDGE_DM_CUTOVER_AT:"invalid"}),false);
 assert.notEqual(bridgeJobId(scope,"msg1"),bridgeJobId(scope,"msg2"));
 assert.notEqual(bridgeJobId(scope,"msg1"),bridgeJobId({...scope,universeId:"other"},"msg1"));
});
test("bridge prompt retains latest turn and bounds history",()=>{
 const p=bridgePrompt({...turn,history:Array.from({length:30},()=>({speaker:"character",text:"x".repeat(1200)}))});
 assert.match(p,/Latest fictional message/);assert.ok(p.length<=7600);
 assert.throws(()=>bridgePrompt({...turn,prompt:"x".repeat(8000)}),/BRIDGE_CONTEXT_TOO_LONG/);
});
test("one submission and same-ID status recovery after a lost acknowledgement",async()=>{
 const calls:Array<{op:string;body:{jobId:string}}>=[];
 const request:typeof fetch=async(url,opts)=>{
  const op=String(url).split("/").at(-1)!;const body=JSON.parse(String(opts?.body));calls.push({op,body});
  assert.equal(body.jobId,bridgeJobId(scope,"msg1"));
  if(op==="submit")throw Error("lost ack");
  return new Response(JSON.stringify({id:body.jobId,status:"done",answer:"Fictional reply"}));
 };
 const result=await echoBridgeDmProvider(turn,{env,request,sleep:async()=>{},maxPolls:2}).complete(input);
 assert.equal(JSON.parse(result.text).text,"Fictional reply");assert.deepEqual(calls.map(c=>c.op),["submit","status"]);
});
test("scope mismatch, conflicting receipt and uncertain result never invoke fallback",async()=>{
 let count=0;
 const request:typeof fetch=async(url)=>{count++;return new Response(JSON.stringify({status:String(url).endsWith("/submit")?"queued":"uncertain"}));};
 await assert.rejects(echoBridgeDmProvider({...turn,kinId:"other"},{env,request}).complete(input),/BRIDGE_SCOPE_OR_CONFIG_INVALID/);
 await assert.rejects(echoBridgeDmProvider({...turn,beforeSubmit:async()=>{throw Error("BRIDGE_DM_ALREADY_RESERVED");}},{env,request}).complete(input),/BRIDGE_DM_ALREADY_RESERVED/);
 assert.equal(count,0);
 await assert.rejects(echoBridgeDmProvider(turn,{env,request,sleep:async()=>{},maxPolls:2}).complete(input),/BRIDGE_DELIVERY_UNCONFIRMED/);
 assert.equal(count,2);
});

test("read-only recovery accepts only exact saved job, never submits or falls back",async()=>{
 let calls=0;
 const read:typeof fetch=async(url,opts)=>{calls++;assert.ok(String(url).endsWith("/status"));assert.deepEqual(JSON.parse(String(opts?.body)),{jobId:bridgeJobId(scope,"msg1")});return new Response(JSON.stringify({id:bridgeJobId(scope,"msg1"),status:"done",answer:"Saved response"}));};
 assert.deepEqual(await readBridgeResult(scope,"kin_fixture","msg1",env,read),{status:"done",answer:"Saved response"});
 assert.equal(await readBridgeResult(scope,"wrong","msg1",env,read),null);
 assert.equal(calls,1);
 assert.equal(await readBridgeResult(scope,"kin_fixture","msg1",env,async()=>new Response(JSON.stringify({id:"wrong",status:"done",answer:"other"}))),null);
 assert.equal(bridgeFingerprint("before")===bridgeFingerprint("after"),false);
 assert.match(bridgeReceiptKey(scope.characterId,"msg1"),/^kindroid-dm-payload:[a-f0-9]{64}$/);
});
