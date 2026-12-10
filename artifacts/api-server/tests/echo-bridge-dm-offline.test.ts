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
test("bridge keeps full native narrative examples and the unmodified latest message last",()=>{
 const narrative="*I sit down and turn the page.*\n\n"+("My usual voice and dialogue. ".repeat(36))+"\n\n*I smile at the screen.*";
 const latest="*I pick up my phone.*\n\nHey, how are you?";
 const p=bridgePrompt({...turn,prompt:latest,history:[{speaker:"character",text:narrative},{speaker:"user",text:"Earlier question"}]});
 assert.ok(narrative.length>800);
 assert.ok(p.includes(narrative));
 assert.ok(p.endsWith(latest));
 assert.ok(!p.includes('{"latest":'));
 assert.ok(!p.includes("Do not summarize, shorten"));
 assert.ok(!p.includes("first-person narration"));
 assert.ok(p.indexOf("Earlier question")<p.indexOf(narrative));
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

import {nextBridgeTarget,bridgeReplyId,bridgeTargetAnswered} from "../src/ai-engine/bridge-order";
import {submitStoredBridgeJob} from "../src/ai-engine/echo-bridge-dm";
import type {Message} from "@workspace/api-zod";
test("ordered bridge retains each consecutive incoming message even if earlier response arrives later",()=>{
 const first:Message={id:"a",threadId:"owner__kin",senderId:"owner",recipientId:"kin",text:"First",createdAt:new Date("2026-12-10T01:00:00Z"),storyId:null,postId:null,readBy:[],origin:"user"};
 const second={...first,id:"b",text:"Second",createdAt:new Date("2026-12-10T01:00:01Z")};
 const third={...first,id:"c",text:"Third",createdAt:new Date("2026-12-10T01:00:02Z")};
 const answer:Message={...first,id:bridgeReplyId("kin","a"),senderId:"kin",recipientId:"owner",origin:"autonomy",createdAt:new Date("2026-12-10T01:00:05Z")};
 const cutoff=Date.parse("2026-12-10T00:00:00Z");
 assert.equal(nextBridgeTarget([third,second,first],"owner","kin",cutoff,new Set())?.id,"a");
 assert.equal(bridgeTargetAnswered([first,second,answer],first),true);
 assert.equal(bridgeTargetAnswered([first,second,answer],second),false);
 assert.equal(nextBridgeTarget([third,second,first,answer],"owner","kin",cutoff,new Set(["a"]))?.id,"b");
 assert.equal(nextBridgeTarget([third,second,first,answer],"owner","kin",cutoff,new Set(["a","b"]))?.id,"c");
 assert.equal(nextBridgeTarget([first,second,{...answer,id:"manual-answer"}],"owner","kin",cutoff,new Set()),undefined);
 assert.equal(nextBridgeTarget([first],"owner","kin",cutoff,new Set(["a"])),undefined);
 assert.equal(nextBridgeTarget([{...first,historyOnly:true},second],"owner","kin",cutoff,new Set())?.id,"b");
 assert.equal(nextBridgeTarget([{...first,historyOnly:true}],"owner","kin",cutoff,new Set()),undefined);
});
test("stored submission uses original immutable job and cannot target another kin",async()=>{
 const stored={jobId:bridgeJobId(scope,"msg1"),prompt:"Exact stored fictional prompt"};
 let count=0;
 const request:typeof fetch=async(url,opts)=>{count++;assert.ok(String(url).endsWith("/submit"));assert.deepEqual(JSON.parse(String(opts?.body)),stored);return new Response("{}",{status:202});};
 assert.equal(await submitStoredBridgeJob(scope,"kin_fixture","msg1",stored,env,request),true);
 assert.equal(await submitStoredBridgeJob(scope,"kin_fixture","msg2",stored,env,request),false);
 assert.equal(await submitStoredBridgeJob(scope,"wrong","msg1",stored,env,request),false);
 assert.equal(count,1);
 assert.deepEqual(await readBridgeResult(scope,"kin_fixture","msg1",env,async()=>new Response("{}",{status:404})),{status:"missing",answer:null});
 assert.equal(await readBridgeResult(scope,"kin_fixture","msg1",env,async()=>new Response("{}",{status:503})),null);
});

import {bridgeMemoryEvidence,bridgeRecentHistory,bridgeThreadId,encodeBridgeSubmission,decodeBridgeSubmission} from "../src/ai-engine/echo-bridge-dm";
test("memory envelope retains scope and exact payload on replay",async()=>{
 const first:Message={id:"first",threadId:"owner__kin",senderId:"owner",recipientId:"private_kin",text:"First",createdAt:new Date("2026-12-10T01:00:00Z"),storyId:null,postId:null,readBy:[],origin:"user"};
 const target={...first,id:"second",text:"Second",createdAt:new Date("2026-12-10T01:00:01Z")};
 const answer:Message={...first,id:bridgeReplyId(scope.characterId,first.id),senderId:scope.characterId,recipientId:"owner",origin:"autonomy",text:"Saved reply",createdAt:new Date("2026-12-10T01:00:02Z")};
 const proof=bridgeMemoryEvidence(scope,target,[first,answer,target]);
 assert.equal(proof.proofs.length,1);
 assert.equal(bridgeMemoryEvidence(scope,target,[first,target]).proofs.length,0);
 assert.equal(bridgeMemoryEvidence(scope,target,[first,{...answer,text:"Edited"},target]).proofs[0].hash===proof.proofs[0].hash,false);
 assert.notEqual(bridgeThreadId(scope,first.threadId),bridgeThreadId({...scope,universeId:"other"},first.threadId));
 assert.deepEqual(bridgeRecentHistory(scope,target,[first,answer,target]).map(m=>m.text),["Saved reply","First"]);
 const config={...env,ECHO_BRIDGE_DM_MEMORY_ENABLED:"true"},stored={jobId:bridgeJobId(scope,"msg1"),prompt:encodeBridgeSubmission({...turn,memory:proof},config)};
 const decoded=decodeBridgeSubmission(stored);assert.equal(decoded.op,"echo-memory-submit");assert.equal(decoded.body.message,"Second");
 assert.equal(await submitStoredBridgeJob(scope,"kin_fixture","msg1",stored,env,async(url,opts)=>{assert.ok(String(url).endsWith("/echo-memory-submit"));assert.deepEqual(JSON.parse(String(opts?.body)),decoded.body);return new Response("{}",{status:202});}),true);
});

import {confirmedRewindTail,noteFromCaption} from "../src/lib/channel-rewind";
test("channel rewind retains anchor, rejects stale or partially visible tails",()=>{
 const rows=[{id:"a"},{id:"b"},{id:"hidden"},{id:"c"}];
 assert.deepEqual(confirmedRewindTail(rows,"a",["b","hidden","c"]),["b","hidden","c"]);
 for(const bad of [["b","c"],["c","hidden","b"],["b","hidden","c","d"],[]])assert.equal(confirmedRewindTail(rows,"a",bad),null);
 assert.equal(confirmedRewindTail(rows,"missing",["c"]),null);
 assert.equal(confirmedRewindTail(rows,"c",[]),null);
});
test("autonomous note reuse is short and excludes annotations, links and mentions",()=>{
 assert.equal(noteFromCaption("  Studio today.  "), "Studio today.");
 for(const bad of ["","x".repeat(61),"https://example.com","@someone","[private]","*narration*","#tag",null])assert.equal(noteFromCaption(bad),null);
});
