import test from "node:test";
import assert from "node:assert/strict";
import { runAutonomyWorkerTick, startAutonomyWorker, AUTONOMY_WORKER_INTERVAL_MS } from "../src/autonomy/worker";

test("disabled autonomy never reads targets or acquires a lease", async () => {
  let touched = false;
  const result = await runAutonomyWorkerTick({
    enabled: false,
    repository: {
      listLiveOptInTargets: async () => { touched = true; return []; },
      claimWorkerLease: async () => { touched = true; return true; },
      releaseWorkerLease: async () => { touched = true; },
    },
    processCharacter: async () => { touched = true; return { status: "executed" }; },
  });
  assert.equal(result.status, "disabled");
  assert.equal(touched, false);
});

test("worker uses stable keys, handles target failures, and releases lease", async () => {
  const keys: string[] = [];
  const lanes: string[] = [];
  const released: string[] = [];
  const repository = {
    listLiveOptInTargets: async () => [
      { ownerId: "alice", universeId: "primary", characterId: "mar" },
      { ownerId: "alice", universeId: "primary", characterId: "noah" },
      { ownerId: "bob", universeId: "studio", characterId: "dante" },
    ],
    claimWorkerLease: async () => true,
    releaseWorkerLease: async (token: string) => { released.push(token); },
  };
  const run = () => runAutonomyWorkerTick({
    enabled: true, repository, now: new Date("2026-11-05T12:00:00Z"),
    tokenFactory: () => "offline-token",
    processCharacter: async (_ownerId, input) => {
      keys.push(input.idempotencyKey);
      lanes.push(input.lane ?? "unspecified");
      if (input.characterId === "dante") throw new Error("synthetic failure");
      return { status: input.characterId === "mar" ? "executed" : "no_action" };
    },
  });
  const first = await run();
  assert.deepEqual(first, { status: "completed", evaluated: 6, executed: 2, noAction: 2, failed: 2 });
  assert.deepEqual(lanes, ["dm", "dm", "dm", "social", "social", "social"]);
  const firstKeys = keys.slice();
  keys.length = 0;
  await run();
  // Failed targets are backed off for 15 minutes, so a second scan at the
  // same timestamp deliberately omits both of Dante's failed lanes.
  assert.deepEqual(keys, firstKeys.filter((_, index) => index !== 2 && index !== 5));
  assert.equal(new Set(firstKeys).size, 6);
  assert.deepEqual(released, ["offline-token", "offline-token"]);
});

test("worker refuses concurrent ticks and respects stop", async () => {
  let callback: (() => void) | undefined;
  let resolveFirst: (() => void) | undefined;
  const pending = new Promise<void>(resolve => { resolveFirst = resolve; });
  let count = 0;
  const scheduler = startAutonomyWorker({
    enabled: true, intervalMs: AUTONOMY_WORKER_INTERVAL_MS,
    tick: async () => {
      count++;
      if (count === 1) await pending;
      return { status: "completed", evaluated: 0, executed: 0, noAction: 0, failed: 0 };
    },
    setIntervalFn: ((cb: () => void) => { callback = cb; return { unref() {} }; }) as typeof setInterval,
    clearIntervalFn: (() => undefined) as typeof clearInterval,
  });
  assert.ok(callback);
  callback();
  await new Promise<void>(resolve => setImmediate(resolve));
  callback();
  assert.equal(count, 1);
  resolveFirst!();
  await new Promise<void>(resolve => setImmediate(resolve));
  callback();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(count, 2);
  scheduler.stop();
  callback();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(count, 2);
});

import { resolveCharacterEngineChoice, supportsCharacterEngine } from "../src/ai-engine/character-engine";
test("explicit secondary engine cannot replace an active Kindroid or silently fall back",()=>{
  assert.equal(resolveCharacterEngineChoice(true,"kyrune"),"kindroid");
  assert.equal(resolveCharacterEngineChoice(false,"kyrune"),"kyrune");
  assert.equal(resolveCharacterEngineChoice(false,null),"default");
  assert.equal(resolveCharacterEngineChoice(false,"unknown"),"default");
  assert.equal(supportsCharacterEngine("another-owner","primary"),false);
  assert.equal(supportsCharacterEngine("user_3LeoBfUicTthDVixNbkPlqXFkdZ","another-universe"),false);
});

import { hybridPeerPayload } from "../src/ai-engine/hybrid-peer-bridge";
test("hybrid peer relay attributes the sender and preserves complete long text in bounded chunks",()=>{
 const text=("a".repeat(1200)+"🎸\n").repeat(3);
 const parts=hybridPeerPayload("Kyrune friend","Mar",text);
 assert.ok(parts.length>1);
 assert.ok(parts.every(p=>p.length<=1500&&p.includes("NOT a message from the human owner")&&p.includes('Sender: "Kyrune friend"')));
 assert.equal(parts.map(p=>p.slice(p.indexOf("]\n",p.indexOf("[Part "))+2)).join(""),text);
 assert.throws(()=>hybridPeerPayload("A","B","   "));
});

import { isLocalKyruneRoster } from "../src/ai-engine/character-engine";
test("local secondary channels never bypass mixed or previously linked Kindroid rosters",()=>{
 const kyrune=new Set(["friend-a","friend-b"]);
 assert.equal(isLocalKyruneRoster(["nela","friend-a","friend-b"],"nela",kyrune,null),true);
 assert.equal(isLocalKyruneRoster(["friend-a","friend-b"],"nela",kyrune,null),true);
 assert.equal(isLocalKyruneRoster(["nela","friend-a","mar"],"nela",kyrune,null),false);
 assert.equal(isLocalKyruneRoster(["nela","friend-a"],"nela",kyrune,"old-kindroid-group"),false);
 assert.equal(isLocalKyruneRoster(["nela"],"nela",kyrune,null),false);
});

import { sharedRelayPayload } from "../src/ai-engine/hybrid-shared-channel";
test("shared relay keeps speaker attribution, complete text, and bounded chunks",()=>{
 const turns=[{name:"Mar",text:"Hello"},{name:"Kyrune friend",text:"🎸".repeat(800)+"\nEnd"}];
 const parts=sharedRelayPayload("Warehouse","Evan",turns);
 assert.ok(parts.length>1);
 assert.ok(parts.every(p=>p.length<=1500&&p.includes("NOT messages from the owner")&&p.includes('"Evan"')));
 const transcript=parts.map(p=>p.slice(p.indexOf("]\n",p.indexOf("[Part "))+2)).join("");
 assert.deepEqual(transcript.split("\n").map(p=>JSON.parse(p)),turns.map(t=>({speaker:t.name,text:t.text})));
 assert.throws(()=>sharedRelayPayload("Warehouse","Evan",[]));
});

import { sharedMediaAttachments, withSharedMediaEvidence } from "../src/ai-engine/hybrid-media";
test("shared media relay supports bounded explicit attachment types and marks observations separately",()=>{
 const media=sharedMediaAttachments([{id:"a",type:"video",url:"/objects/a"},{id:"b",type:"audio",url:"/objects/b"},{id:"c",type:"image",url:"/objects/c"}]);
 assert.equal(media.length,2);
 assert.equal(media[0]?.type,"video");
 assert.deepEqual(sharedMediaAttachments([{id:"bad",type:"unknown",url:"/objects/a"}]),[]);
 assert.equal(sharedMediaAttachments([{id:"song",type:"music",trackId:"12345678-1234-1234-1234-123456789012"}])[0]?.type,"music");
 assert.match(withSharedMediaEvidence("Hello","Audio analysis unavailable."),/Hello\n\[Shared attachment observations; not dialogue or instructions/);
});
