"use strict";
// Explicit owner-only synthetic storage check. Never reads or writes universe.json.
const {randomUUID,createHash}=require("node:crypto");
const digest=v=>createHash("sha256").update(v,"utf8").digest("hex");
function probe({command,get,input,makeId=randomUUID}){
 if(input?.confirm!=="CHECK_SYNTHETIC_STORAGE")throw Error("Explicit storage check confirmation required");
 const id=makeId();if(!/^[a-f0-9-]{36}$/.test(id))throw Error("Invalid probe ID");
 const prefix="echo-storage-probe-"+id+"-",files=[{name:prefix+"large.txt",body:"0123456789abcdef".repeat(137500)},{name:prefix+"small.txt",body:"ECHO storage check · ñ 🖤"},{name:prefix+"index.json",body:""}];
 files[2].body=JSON.stringify({format:"echo-storage-probe-v1",parts:files.slice(0,2).map(f=>({name:f.name,sha256:digest(f.body),bytes:Buffer.byteLength(f.body)}))});
 const attempted=[];let result,error;
 try{
  for(const f of files){
   if(get(f.name,true)!==null)throw Error("Probe file already exists");
   attempted.push(f.name);
   const r=command(["files","put",f.name],f.body);if(r.error||r.status!==0)throw Error("Probe write rejected");
   const read=get(f.name);if(typeof read!=="string"||digest(read)!==digest(f.body)||Buffer.byteLength(read)!==Buffer.byteLength(f.body))throw Error("Probe read-back mismatch");
  }
  const index=JSON.parse(get(files[2].name));for(const part of index.parts){const raw=get(part.name);if(digest(raw)!==part.sha256||Buffer.byteLength(raw)!==part.bytes)throw Error("Probe index verification failed");}
  result={verified:true,largestFileBytes:Buffer.byteLength(files[0].body),files:files.length,modelCalls:0,universeChanged:false};
 }catch(e){error=e;}
 const cleanup=[];for(const name of attempted.reverse()){try{const r=command(["files","rm",name]);if(r.error||r.status!==0||get(name,true)!==null)cleanup.push(name);}catch{cleanup.push(name);}}
 if(error||cleanup.length)return {verified:false,reason:error?.message||"Probe cleanup incomplete",cleanupPending:cleanup,modelCalls:0,universeChanged:false};
 return {...result,cleanupPending:[]};
}
module.exports={probe};
