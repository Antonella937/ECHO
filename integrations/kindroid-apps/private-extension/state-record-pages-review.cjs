"use strict";
// Offline storage design: fixed record pages, independent collections and chats.
// No real Kindroid writes until quota, consistency and rollback checks are complete.
const {prepareChunks,restoreChunks}=require("./state-chunks-review.cjs");
const {createHash}=require("node:crypto");
const hash=x=>createHash("sha256").update(x,"utf8").digest("hex");
const PAGE=60,FORMAT="echo-record-pages-review-v1";
function pack(state){
 if(!state||!Number.isSafeInteger(state.revision)||state.revision<0||!Array.isArray(state.chats))throw Error("Invalid state");
 const files=new Map(),sections=[],seen=new Set(),header={};
 const save=(value)=>{const {manifest,files:blocks}=prepareChunks({revision:0,value});for(const [k,v] of blocks)files.set(k,v);return manifest;};
 function page(rows){const pages=[];for(let i=0;i<rows.length;i+=PAGE)pages.push(save(rows.slice(i,i+PAGE)));return {count:rows.length,pages};}
 for(const [key,value] of Object.entries(state)){
  if(key==="chats"){for(const chat of value){if(!chat||typeof chat.id!=="string"||seen.has(chat.id)||!Array.isArray(chat.messages))throw Error("Invalid chat");seen.add(chat.id);const {messages,...meta}=chat;sections.push({kind:"chat",id:chat.id,meta:save(meta),keys:Object.keys(chat),...page(messages)});}continue;}
  if(Array.isArray(value)){sections.push({kind:"collection",key,...page(value)});continue;}
  header[key]=value;
 }
 return {manifest:{format:FORMAT,header:save(header),sections,sha256:hash(JSON.stringify(state)),keys:Object.keys(state)},files};
}
function unpack(manifest,get){
 if(!manifest||manifest.format!==FORMAT||!Array.isArray(manifest.sections)||!Array.isArray(manifest.keys)||new Set(manifest.keys).size!==manifest.keys.length)throw Error("Invalid record index");
 const read=m=>restoreChunks(m,get).value;
 const header=read(manifest.header),entries=new Map(Object.entries(header)),chats=[],ids=new Set();
 if(!Number.isSafeInteger(header.revision)||header.revision<0)throw Error("Invalid header");
 function readPages(section){
  if(!Number.isSafeInteger(section.count)||section.count<0||!Array.isArray(section.pages)||section.pages.length!==Math.ceil(section.count/PAGE))throw Error("Invalid record pages");
  const rows=[];for(let i=0;i<section.pages.length;i++){const p=read(section.pages[i]);if(!Array.isArray(p)||p.length!==Math.min(PAGE,section.count-i*PAGE))throw Error("Wrong page length");rows.push(...p);}return rows;
 }
 for(const section of manifest.sections){
  if(section.kind==="chat"){const meta=read(section.meta);if(meta.id!==section.id||ids.has(meta.id))throw Error("Invalid chat index");ids.add(meta.id);const rows=readPages(section),keys=section.keys;if(!Array.isArray(keys)||new Set(keys).size!==keys.length||keys.length!==Object.keys(meta).length+1||!keys.includes("messages")||keys.some(k=>k!=="messages"&&!Object.hasOwn(meta,k)))throw Error("Invalid chat keys");chats.push(Object.fromEntries(keys.map(k=>[k,k==="messages"?rows:meta[k]])));}
  else if(section.kind==="collection"){if(typeof section.key!=="string"||section.key==="chats"||entries.has(section.key))throw Error("Invalid collection index");entries.set(section.key,readPages(section));}
  else throw Error("Unknown section");
 }
 entries.set("chats",chats);if(entries.size!==manifest.keys.length||manifest.keys.some(k=>!entries.has(k)))throw Error("Missing section");
 // Preserve object insertion order for stable checksum, including each chat's metadata.
 const state=Object.fromEntries(manifest.keys.map(key=>[key,entries.get(key)]));
 if(hash(JSON.stringify(state))!==manifest.sha256)throw Error("Record snapshot checksum mismatch");
 return state;
}
module.exports={pack,unpack,PAGE};
