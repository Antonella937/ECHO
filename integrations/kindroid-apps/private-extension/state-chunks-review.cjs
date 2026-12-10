"use strict";
// Offline prototype only. Not invoked by the installed app or restore flow.
// Immutable content-addressed chunks; a verified manifest is committed last.
const {createHash}=require("node:crypto");
const hash=s=>createHash("sha256").update(s,"utf8").digest("hex");
const FORMAT="echo-chunked-state-review-v1", CHUNK_BYTES=240000, MAX_REVIEW_BYTES=24000000;
function splitText(text,limit=CHUNK_BYTES){
 if(!Number.isSafeInteger(limit)||limit<4||limit>CHUNK_BYTES)throw Error("Invalid chunk size");
 const pieces=[];let part="",size=0;
 for(const char of text){const n=Buffer.byteLength(char);if(size+n>limit){pieces.push(part);part="";size=0;}part+=char;size+=n;}
 if(part)pieces.push(part);return pieces;
}
function prepareChunks(state,limit=CHUNK_BYTES){
 if(!state||typeof state!=="object"||Array.isArray(state)||!Number.isSafeInteger(state.revision)||state.revision<0)throw Error("Invalid snapshot");
 const json=JSON.stringify(state);if(Buffer.byteLength(json)>MAX_REVIEW_BYTES)throw Error("Review size exceeded");
 const files=new Map(),parts=[];
 for(const piece of splitText(json,limit)){const sha256=hash(piece),ref="state-block-"+sha256+".txt";files.set(ref,piece);parts.push({ref,sha256,bytes:Buffer.byteLength(piece)});}
 return {manifest:{format:FORMAT,revision:state.revision,bytes:Buffer.byteLength(json),sha256:hash(json),parts},files};
}
function restoreChunks(manifest,get){
 if(!manifest||manifest.format!==FORMAT||!Number.isSafeInteger(manifest.revision)||manifest.revision<0||!Number.isSafeInteger(manifest.bytes)||manifest.bytes<2||manifest.bytes>MAX_REVIEW_BYTES||!/^[a-f0-9]{64}$/.test(manifest.sha256)||!Array.isArray(manifest.parts)||!manifest.parts.length||manifest.parts.length>12000)throw Error("Invalid chunk manifest");
 let total=0;const pieces=[];
 for(const p of manifest.parts){
  if(!p||!/^[a-f0-9]{64}$/.test(p.sha256)||p.ref!=="state-block-"+p.sha256+".txt"||!Number.isSafeInteger(p.bytes)||p.bytes<1||p.bytes>CHUNK_BYTES)throw Error("Invalid chunk reference");
  const piece=get(p.ref);
  if(typeof piece!=="string"||Buffer.byteLength(piece)!==p.bytes||hash(piece)!==p.sha256)throw Error("Missing or corrupt state block");
  total+=p.bytes;if(total>manifest.bytes)throw Error("Unexpected snapshot size");pieces.push(piece);
 }
 const json=pieces.join("");if(total!==manifest.bytes||hash(json)!==manifest.sha256)throw Error("Snapshot checksum mismatch");
 const state=JSON.parse(json);if(!state||state.revision!==manifest.revision)throw Error("Snapshot revision mismatch");return state;
}
function reviewCommit(state,{get,put,commit},limit){
 const {manifest,files}=prepareChunks(state,limit);
 for(const [ref,piece] of files){if(get(ref)!==piece)put(ref,piece);}
 const recovered=restoreChunks(manifest,get);
 if(JSON.stringify(recovered)!==JSON.stringify(state))throw Error("Snapshot read-back mismatch");
 commit(manifest);return manifest;
}
module.exports={prepareChunks,restoreChunks,reviewCommit,CHUNK_BYTES,MAX_REVIEW_BYTES};
