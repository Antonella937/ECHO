import {test} from "node:test";import assert from "node:assert/strict";import {pushEventKey} from "../src/lib/onesignal-push";
test("push event key is deterministic, UUID-shaped, owner and category scoped",()=>{const k=pushEventKey("owner","n-1","messages");assert.match(k,/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);assert.equal(k,pushEventKey("owner","n-1","messages"));assert.notEqual(k,pushEventKey("owner","n-2","messages"));assert.notEqual(k,pushEventKey("other","n-1","messages"));});
import {privateMessageCopy,groupMessageCopy,pushDestination,batchLikes,pushText} from "../src/lib/push-copy";
test("lock screen preview is opt-in, bounded, and uses sender name",()=>{
 assert.deepEqual(privateMessageCopy("h.","Goodnight, love.",false),{title:"h.",body:"Te envió un mensaje"});
 assert.deepEqual(privateMessageCopy("h.","Goodnight, love.",true),{title:"h.",body:"Goodnight, love."});
 assert.equal(privateMessageCopy("h.",undefined,true).body,"Te envió un mensaje");
 assert.equal(Array.from(pushText("😀".repeat(200))).length,160);
 assert.equal(pushText("hi\nthere"),"hi there");
 assert.deepEqual(groupMessageCopy("Public Damage","Noah","rehearsal at 7",true),{title:"Public Damage",body:"Noah: rehearsal at 7"});
 assert.doesNotMatch(groupMessageCopy("Public Damage","Noah","secret",false).body,/secret/);
});
test("deep links stay on ECHO and include intended universe",()=>{
 const url=new URL(pushDestination("/messages/"+encodeURIComponent("h."),"pretty-violence"));
 assert.equal(url.origin,"https://echo-3o2.pages.dev");assert.equal(url.pathname,"/messages/h.");assert.equal(url.searchParams.get("pushUniverse"),"pretty-violence");
 assert.throws(()=>pushDestination("https://example.com/messages"));
});
test("likes coalesce only within same post in same delivery batch",()=>{
 const a={id:"a",kind:"like",postId:"p",actorId:"one"},b={id:"b",kind:"message",actorId:"two"},c={id:"c",kind:"like",postId:"p",actorId:"three"},d={id:"d",kind:"like",postId:"other",actorId:"one"};
 assert.deepEqual(batchLikes([a,b,c,d]),[[a,c],[b],[d]]);
});
