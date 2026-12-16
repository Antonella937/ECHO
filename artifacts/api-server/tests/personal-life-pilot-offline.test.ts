import test from "node:test";
import assert from "node:assert/strict";
import { resolvePhoneIdentity, selectLifeSources, validateLifeCandidates, lifeCandidateStillCurrent, analyzePhoneLife } from "../src/ai-engine/personal-life-pilot";

const now=new Date("2026-12-15T12:00:00Z");
const identity=resolvePhoneIdentity("alternate",["main","alternate","other","user"],[{canonicalId:"main",profileIds:["main","alternate"]}]);
const scope={ownerId:"owner",universeId:"universe",characterId:"main"};
const message=(id:string,senderId:string,recipientId:string,text="A plan for next week")=>({id,senderId,recipientId,text,createdAt:"2026-12-15T10:00:00Z"});
const messages=[message("a","main","user"),message("b","user","alternate"),message("c","other","user"),{...message("d","alternate","user"),hiddenForIds:["alternate"]}, {...message("e","user","main"),createdAt:"2026-12-16T10:00:00Z"}];
const sources=selectLifeSources(identity,messages,now);
const proposal={app:"notes",title:"A plan",text:"Prepare for next week",status:"plan",sourceIds:["a","b"]};
test("explicit aliases resolve to the same phone; unrelated identities stay separate",()=>{
 assert.equal(identity.canonicalId,"main");
 assert.equal(resolvePhoneIdentity("other",["other","main","alternate"],[identity]).canonicalId,"other");
 assert.throws(()=>resolvePhoneIdentity("alternate",["main","alternate"],[identity,{canonicalId:"alternate",profileIds:["alternate"]}]));
});
test("private, unrelated and future messages excluded, both profiles included",()=>{
 assert.deepEqual(sources.map(x=>x.id).sort(),["a","b"]);
});
test("candidates require real scoped sources and canonical identity",()=>{
 const [item]=validateLifeCandidates(scope,identity,sources,{items:[proposal,proposal]});
 assert.equal(item.reviewRequired,true);
 assert.equal(validateLifeCandidates(scope,identity,sources,{items:[proposal,proposal]}).length,1);
 assert.throws(()=>validateLifeCandidates(scope,identity,sources,{items:[{...proposal,sourceIds:["c"]}]}));
 assert.throws(()=>validateLifeCandidates(scope,identity,sources,{items:[{...proposal,app:"keepsakes"}]}));
 assert.throws(()=>validateLifeCandidates({...scope,characterId:"alternate"},identity,sources,{items:[proposal]}));
});
test("editing, deleting or hiding evidence invalidates suggestions",()=>{
 const [item]=validateLifeCandidates(scope,identity,sources,{items:[proposal]});
 assert.ok(lifeCandidateStillCurrent(item,sources));
 assert.equal(lifeCandidateStillCurrent(item,selectLifeSources(identity,messages.map(m=>m.id==="a"?{...m,text:"Edited"}:m),now)),false);
 assert.equal(lifeCandidateStillCurrent(item,selectLifeSources(identity,messages.filter(m=>m.id!=="a"),now)),false);
 assert.equal(lifeCandidateStillCurrent(item,selectLifeSources(identity,messages.map(m=>m.id==="a"?{...m,hiddenForIds:["main"]}:m),now)),false);
});
test("disabled pilot makes no inference call; enabled pilot uses one scoped inference call",async()=>{
 let calls=0;
 const input={scope,identity,messages,now,enabled:false,personality:"creative",infer:async(_system:string,context:string)=>{calls++;assert.deepEqual(JSON.parse(context).messages.map((x:{id:string})=>x.id).sort(),["a","b"]);return {items:[proposal]};}};
 assert.deepEqual(await analyzePhoneLife(input),[]);
 assert.equal(calls,0);
 assert.equal((await analyzePhoneLife({...input,enabled:true})).length,1);
 assert.equal(calls,1);
});
