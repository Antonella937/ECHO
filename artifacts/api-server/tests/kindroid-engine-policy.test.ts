import { test } from "node:test";
import assert from "node:assert/strict";
import { kindroidEnginePolicy, KINDROID_NATIVE_CONTEXTS, KINDROID_ASK_CONTEXTS } from "../src/ai-engine/kindroid-engine-policy";
import {decodeBridgeSubmission} from "../src/ai-engine/echo-bridge-dm";

test("native checkpoint envelopes cannot be submitted to Ask",()=>{
 assert.throws(()=>decodeBridgeSubmission({jobId:"native",prompt:"ECHO_NATIVE_V1\n*An ordinary narrative turn.*"}),/NATIVE_JOB_MUST_NOT_USE_ASK/);
 assert.equal(decodeBridgeSubmission({jobId:"old",prompt:"Old Ask prompt"}).op,"submit");
});
test("all interpersonal conversations use native Kindroid without imposed style guidance",()=>{
 for (const context of KINDROID_NATIVE_CONTEXTS) assert.deepEqual(kindroidEnginePolicy(context), {engine:"native", guidance:null});
 for (const context of ["direct_reply","spontaneous_dm","peer_dm","group_chat","scene","roleplay","narrative_text","story_reply"] as const) assert.equal(kindroidEnginePolicy(context).engine,"native");
});
test("social and auxiliary phone contexts use Ask with context-specific guidance",()=>{
 for (const context of KINDROID_ASK_CONTEXTS) {
  const policy=kindroidEnginePolicy(context);
  assert.equal(policy.engine,"ask");
  assert.ok(policy.guidance?.length);
 }
 const diary=kindroidEnginePolicy("private_diary");
 assert.match(diary.guidance!,/intimate, reflective, potentially poetic/);
 assert.match(diary.guidance!,/without roleplay stage directions/);
 assert.notEqual(diary.guidance,kindroidEnginePolicy("inner_thoughts").guidance);
 assert.notEqual(diary.guidance,kindroidEnginePolicy("post_caption").guidance);
});

import {verifiedNativeGroupReply,verifiedNativeGroupSend} from "../src/ai-engine/native-group-history";
test("native group recovery preserves paragraphs and refuses ambiguous speaker attribution",()=>{
 const at=Date.parse("2026-12-10T21:30:00Z");
 const reply={id:"reply",sender:"kin-1",sender_type:"ai",timestamp:(at+20000)/1000,message:"*I look up.*\n\nHey."};
 assert.equal(verifiedNativeGroupReply([reply],"kin-1",at),reply.message);
 assert.equal(verifiedNativeGroupReply([reply,{...reply,id:"other"}],"kin-1",at),null);
 assert.equal(verifiedNativeGroupReply([{...reply,sender:"kin-2"}],"kin-1",at),null);
 assert.equal(verifiedNativeGroupReply([{...reply,id:undefined}],"kin-1",at),null);
 assert.equal(verifiedNativeGroupReply([{...reply,timestamp:(at-30000)/1000}],"kin-1",at),null);
 assert.equal(verifiedNativeGroupReply([reply,{id:"human",sender_type:"user",timestamp:(at+22000)/1000,message:"new"}],"kin-1",at),null);
});
test("native scene send recovery requires one exact human message",()=>{
 const at=Date.parse("2026-12-10T21:30:00Z");
 const item={id:"one",sender_type:"user",timestamp:(at+1000)/1000,message:"*I smile.*\n\nHello."};
 assert.equal(verifiedNativeGroupSend([item],item.message,at),true);
 assert.equal(verifiedNativeGroupSend([item,{...item,id:"two"}],item.message,at),false);
 assert.equal(verifiedNativeGroupSend([item],"Hello.",at),false);
 assert.equal(verifiedNativeGroupSend([{...item,sender_type:"ai"}],item.message,at),false);
});
