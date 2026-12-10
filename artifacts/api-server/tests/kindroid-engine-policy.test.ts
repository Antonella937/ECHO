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
