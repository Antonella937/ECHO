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


import {createSeedState} from "../../echo/src/store/seed";
import {defaultCharacterConfig} from "../../echo/src/domain/character-core";
import {SaveUniverseBody} from "@workspace/api-zod";
import {buildCharacterContext} from "../src/ai-engine/context";
import {previewDecision} from "../src/ai-engine/engine";
import type {TextProvider} from "../src/ai-engine/contracts";
test("native DM keeps the original prompt when the generic character context exceeds its budget",async()=>{
 const seed=createSeedState(), actor=seed.characters.find(c=>c.id==="mar")!;
 actor.configuration=defaultCharacterConfig(actor);
 const state=SaveUniverseBody.parse({state:seed,expectedRevision:1}).state;
 state.primaryCharacterId="nela";
 const mar=state.characters.find(c=>c.id==="mar")!,owner=state.primaryCharacterId;
 assert.ok(owner);
 const now=new Date("2026-12-10T01:00:00Z");
 mar.configuration!.memory.permanent=Array.from({length:30},(_,i)=>({id:"huge-"+i,text:"x".repeat(5900),targetId:null,kind:"manual" as const,createdAt:now.toISOString(),updatedAt:now.toISOString(),sourceId:null,promotedTo:null}));
 state.messages.push({id:"native-target",threadId:owner+"__mar",senderId:owner,recipientId:"mar",text:"Hola Mar!",createdAt:now,storyId:null,postId:null,readBy:[owner],origin:"user"});
 const target={characterId:"mar",situation:"dm" as const,recipientId:owner,messageId:"native-target"};
 const original=structuredClone(state);
 assert.throws(()=>buildCharacterContext(state,target),/CONTEXT_BUDGET_EXCEEDED/);
 let calls=0;
 const provider:TextProvider={name:"kindroid",nativeDmPrompt:"Hola Mar!",async complete(r){
  calls++;assert.equal(r.context,"Hola Mar!");
  return {text:JSON.stringify({action:"draft",situation:"dm",text:"Hola!",reason:"Native reply",suggestedDelayMinutes:0,galleryPhotoId:null,reaction:null,contextSections:[]}),model:"kindroid"};
 }};
 const result=await previewDecision(provider,state,target,1,now,"persisted_owner_universe",undefined,[],"live_dm_reply");
 assert.equal(calls,1);assert.equal(result.decision.text,"Hola!");assert.deepEqual(state,original);
 state.messages.find(m=>m.id==="native-target")!.hiddenForIds=["mar"];
 assert.throws(()=>buildCharacterContext(state,target,now,undefined,[],false,"Hola Mar!"),/INVALID_NATIVE_DM_CONTEXT/);
});


import {nativePhotoPilot,nativePhotoKey,nativePhotoThread,nativePhotoPrompt,validNativePhotoAnswer} from "../src/ai-engine/native-photo-outreach-policy";
test("private native photo outreach requires exact expiring pilot scope and stable photo identity",()=>{
 const p={ownerId:scope.ownerId,universeId:"primary",characterId:scope.characterId,recipientId:"nela",photoId:"12345678-1234-4234-8234-123456789abc",journalId:"22345678-1234-4234-8234-123456789abc",expiresAt:"2026-12-10T02:00:00Z"};
 const now=Date.parse("2026-12-10T01:00:00Z");
 const e={...env,ECHO_BRIDGE_DM_GENERATION:"native",ECHO_NATIVE_PHOTO_OUTREACH_JSON:JSON.stringify(p)};
 assert.deepEqual(nativePhotoPilot(e,now),p);
 assert.equal(nativePhotoPilot({...e,ECHO_NATIVE_PHOTO_OUTREACH_JSON:undefined},now),undefined);
 assert.equal(nativePhotoPilot(e,now+3600000),undefined);
 for(const bad of [{...p,recipientId:"other"},{...p,characterId:"public"},{...p,ownerId:"other"},{...p,universeId:"other"},{...p,photoId:"invalid"}])assert.equal(nativePhotoPilot({...e,ECHO_NATIVE_PHOTO_OUTREACH_JSON:JSON.stringify(bad)},now),undefined);
 assert.equal(nativePhotoKey(p),nativePhotoKey({...p,expiresAt:"2026-12-10T03:00:00Z"}));
 assert.notEqual(nativePhotoKey(p),nativePhotoKey({...p,photoId:p.journalId}));
 const prompt=nativePhotoPrompt("New haircut before Buenos Aires","Authorized mirror selfie","Black tank top; short sides");
 assert.match(prompt,/not a message from Nela/);assert.match(prompt,/New haircut before Buenos Aires/);assert.match(prompt,/Black tank top/);
 assert.ok(prompt.length<=2800);
 assert.throws(()=>nativePhotoPrompt("canon","note",""),/PHOTO_OUTREACH_CONTEXT_UNAVAILABLE/);
 assert.equal(validNativePhotoAnswer("*I smile at my phone.* Baby..."),true);
 assert.equal(validNativePhotoAnswer("https://example.com/photo"),false);
});

test("private photo outreach never overtakes an unanswered human turn or another account",()=>{
 const seed=createSeedState();
 const state=SaveUniverseBody.parse({state:seed,expectedRevision:1}).state;
 state.primaryCharacterId="nela";
 const actor=state.characters.find(c=>c.id==="mar")!;
 actor.handle="hyunnn";
 const p={ownerId:"owner",universeId:"primary",characterId:actor.id,recipientId:"nela",photoId:"12345678-1234-4234-8234-123456789abc",journalId:"22345678-1234-4234-8234-123456789abc",expiresAt:"2026-12-10T02:00:00Z"};
 const first:Message={id:"photo-incoming",threadId:"private",senderId:"nela",recipientId:actor.id,text:"Hello",createdAt:new Date("2026-12-10T01:00:00Z"),storyId:null,postId:null,readBy:["nela"],origin:"user"};
 const reply:Message={...first,id:"photo-reply",senderId:actor.id,recipientId:"nela",text:"Hi!",createdAt:new Date("2026-12-10T01:00:01Z"),origin:"autonomy"};
 state.messages=[first,reply];
 const hash=nativePhotoThread(state,p);
 assert.ok(hash);
 assert.equal(nativePhotoThread(state,{...p,recipientId:"noah"}),undefined);
 state.messages.push({...first,id:"new-human",createdAt:new Date("2026-12-10T01:00:02Z")});
 assert.equal(nativePhotoThread(state,p),undefined);
 state.messages.pop();
 state.messages[1]!.text="Edited";
 assert.notEqual(nativePhotoThread(state,p),hash);
});


import {MAR,NOAH,PEER_GROUP,peerPilot,peerJobKey,peerPilotPair,peerThreadHash,peerAnswer,peerContext,peerGroupHash,peerSourceAvailable,PEER_ECHO_GROUP} from "../src/ai-engine/native-peer-pilot-policy";
test("native peer pilot is exact owner, pair, group, source and expiry scoped",()=>{
 const p={ownerId:scope.ownerId,universeId:"primary",sourceId:"bridge_reply_"+"a".repeat(40),expiresAt:"2026-12-10T02:00:00Z"};
 const now=Date.parse("2026-12-10T01:00:00Z");
 const e={...env,ECHO_BRIDGE_DM_GENERATION:"native",ECHO_NATIVE_DM_LINKS_JSON:JSON.stringify({[MAR]:{kinId:"mar-kin-123",cutoverAt:p.expiresAt},[NOAH]:{kinId:"noah-kin-123",cutoverAt:p.expiresAt}}),ECHO_NATIVE_PEER_PILOT_JSON:JSON.stringify(p)};
 assert.deepEqual(peerPilot(e,now),p);
 assert.equal(peerPilot(e,now+3600000),undefined);
 assert.equal(peerPilot({...e,ECHO_NATIVE_PEER_PILOT_JSON:undefined},now),undefined);
 assert.equal(peerPilot({...e,ECHO_KINDROID_PEER_GROUPS_JSON:JSON.stringify({[[MAR,NOAH].sort().join(":")]:"another-group"})},now),undefined);
 assert.equal(peerPilotPair(p,p.ownerId,p.universeId,MAR,NOAH),true);
 assert.equal(peerPilotPair(p,p.ownerId,p.universeId,NOAH,MAR),true);
 assert.equal(peerPilotPair(p,p.ownerId,p.universeId,MAR,"nela"),false);
 assert.equal(peerPilotPair(p,"other",p.universeId,MAR,NOAH),false);
 assert.equal(peerJobKey(p),peerJobKey({...p,expiresAt:"2026-12-10T03:00:00Z"}));
 assert.ok(peerContext.length<=1500);
 assert.match(peerContext,/No photo is being transferred/);
 assert.equal(peerAnswer(JSON.stringify({action:"draft",situation:"dm",text:"[Direct Message] Hi!"})),"Hi!");
 assert.equal(peerAnswer(JSON.stringify({action:"draft",situation:"dm",text:"https://example.com"})),undefined);
});
test("peer anchor excludes unrelated messages and rejects missing source",()=>{
 const state=SaveUniverseBody.parse({state:createSeedState(),expectedRevision:1}).state;
 state.primaryCharacterId="nela";
 state.characters.find(c=>c.id==="mar")!.id=MAR;
 state.characters.find(c=>c.id==="noah")!.id=NOAH;
 const p={ownerId:"owner",universeId:"primary",sourceId:"bridge_reply_"+"a".repeat(40),expiresAt:"2026-12-10T02:00:00Z"};
 const row:Message={id:p.sourceId,threadId:"owner",senderId:MAR,recipientId:"nela",text:"I will tell Noah",createdAt:new Date("2026-12-10T01:00:00Z"),storyId:null,postId:null,readBy:[MAR],origin:"autonomy"};
 const pair={...row,id:"peer-msg",threadId:"peer",recipientId:NOAH};
 state.messages=[row,pair];
 const hash=peerThreadHash(state,p);assert.ok(hash);
 state.messages.push({...row,id:"other",senderId:NOAH});assert.equal(peerThreadHash(state,p),hash);
 pair.text="edited";assert.notEqual(peerThreadHash(state,p),hash);
 state.messages.shift();assert.equal(peerThreadHash(state,p),undefined);
});

test("native peer spectator history is independent of individual DM storage",()=>{
 const state=SaveUniverseBody.parse({state:createSeedState(),expectedRevision:1}).state;
 state.primaryCharacterId="nela";
 state.characters.find(c=>c.id==="mar")!.id=MAR;
 state.characters.find(c=>c.id==="noah")!.id=NOAH;
 const p={ownerId:"owner",universeId:"primary",sourceId:"bridge_reply_"+"a".repeat(40),expiresAt:"2026-12-10T02:00:00Z"};
 state.messages=[{id:p.sourceId,threadId:"owner",senderId:MAR,recipientId:"nela",text:"I will tell Noah",createdAt:new Date("2026-12-10T01:00:00Z"),storyId:null,postId:null,readBy:[MAR],origin:"autonomy"}];
 assert.equal(PEER_ECHO_GROUP,"group_kindroid_mar_noah");
 assert.equal(peerSourceAvailable(state,p),true);
 assert.equal(peerThreadHash(state,p),undefined);
 const rows=[{id:"group-turn",sender_id:MAR,body:"Hi",created_at:"2026-12-10T01:01:00Z",attachments:[]}];
 const hash=peerGroupHash(rows);
 assert.notEqual(peerGroupHash([...rows,{...rows[0],id:"reply",sender_id:NOAH}]),hash);
 assert.notEqual(peerGroupHash([{...rows[0],body:"Edited"}]),hash);
 state.messages=[];
 assert.equal(peerSourceAvailable(state,p),false);
});


import {narratedCameraShot,cameraScene} from "../src/autonomy/dm-camera-policy";
test("narrated native selfie is detected with immediate visual context but not a promise or forwarded media",()=>{
 const reply="*I lean back in the practice room hallway.*\n\nOkay.\n\n*I run my hand over the shaved line.*\n\n*I add a quick selfie of me winking, feeling infinitely more confident now.*\n\nChairman approves.";
 assert.match(narratedCameraShot(reply)??"",/selfie of me winking/);
 assert.match(cameraScene(reply)??"",/practice room hallway/);
 assert.match(cameraScene(reply)??"",/shaved line/);
 for(const s of ["I will send a selfie tomorrow.","I might take a selfie.","I wish I took a selfie.","I forward a mirror selfie.","I send an old selfie.","I send a selfie from my gallery.","*I add a quick gif of a puppy.*","You take a selfie.","I send a photo.","Should I take a selfie?","I took a selfie yesterday."])assert.equal(narratedCameraShot(s),null,s);
 assert.ok(narratedCameraShot("*I snap a quick mirror selfie.*"));
 assert.ok(narratedCameraShot("*Me saco una selfie.*"));
});


import {existingPhotoIntent,selectExistingChatPhoto,defaultCameraPermissions} from "../src/autonomy/dm-gallery-selection";
test("existing photo selection never guesses or substitutes a new capture",()=>{
 const old="*I send a saved mirror selfie from my gallery.*";
 assert.ok(existingPhotoIntent(old));
 assert.equal(existingPhotoIntent("*I add a quick selfie of me winking.*"),null);
 assert.equal(existingPhotoIntent("*I forward an old mirror selfie.*"),null);
 const base={id:"a",path:"/objects/r2/example",kind:"chat_gallery" as const,note:"Mirror selfie",scene:"A person takes a selfie in a mirror",setting:"",activities:[]};
 assert.equal(selectExistingChatPhoto(old,[base])?.id,"a");
 assert.equal(selectExistingChatPhoto(old,[base,{...base,id:"b"}]),null);
 assert.equal(selectExistingChatPhoto(old,[{...base,kind:"published_memory"}]),null);
 assert.equal(selectExistingChatPhoto(old,[{...base,note:"coffee",scene:"coffee"}]),null);
 assert.deepEqual(defaultCameraPermissions,{galleryEnabled:false,generationEnabled:false});
});
