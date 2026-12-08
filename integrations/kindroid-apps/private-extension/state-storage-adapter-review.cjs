"use strict";
// Review adapter only. The host must supply atomic compare-and-swap semantics.
// Never substitute a plain files.put for compareAndSwap without verification.
const {pack,unpack}=require("./state-record-pages-review.cjs");
const {createHash}=require("node:crypto");
const digest=x=>createHash("sha256").update(x,"utf8").digest("hex");
const INDEX="state-index-review.json",MAX_FILE=2000000;
function encode(x){const text=JSON.stringify(x);if(Buffer.byteLength(text)>MAX_FILE)throw Error("Index exceeds per-file safety limit");return text;}
function loadPointer(raw){const p=JSON.parse(raw);if(p.format!=="echo-index-pointer-review-v1"||!Number.isSafeInteger(p.revision)||p.revision<0||!/^state-manifest-[a-f0-9]{64}\.json$/.test(p.manifest))throw Error("Invalid state pointer");return p;}
function readSnapshot(storage,raw=storage.get(INDEX)){
 if(raw===null||raw===undefined)return null;
 const p=loadPointer(raw),body=storage.get(p.manifest);
 if(typeof body!=="string"||p.manifest!=="state-manifest-"+digest(body)+".json")throw Error("Missing or corrupt manifest");
 const state=unpack(JSON.parse(body),ref=>storage.get(ref));
 if(state.revision!==p.revision)throw Error("Revision mismatch");
 return state;
}
function saveSnapshot(storage,state,expected,validate){
 if(typeof storage.compareAndSwap!=="function")throw Error("Atomic index update not available");
 if(typeof validate!=="function")throw Error("State validator required");
 const old=storage.get(INDEX)??null,before=readSnapshot(storage,old);
 if((before?.revision??0)!==expected||state.revision!==expected+1)throw Error("Revision conflict");
 validate(structuredClone(state));
 const {manifest,files}=pack(state),body=encode(manifest),ref="state-manifest-"+digest(body)+".json";
 files.set(ref,body);
 let written=0,bytes=0;
 for(const [name,contents] of files){
  if(storage.get(name)===contents)continue;
  if(storage.get(name)!=null)throw Error("Content-addressed file conflict");
  storage.put(name,contents);
  if(storage.get(name)!==contents)throw Error("File read-back mismatch");
  written++;bytes+=Buffer.byteLength(contents);
 }
 const next=encode({format:"echo-index-pointer-review-v1",revision:state.revision,manifest:ref,previous:old?loadPointer(old).manifest:null});
 const recovered=readSnapshot(storage,next);
 if(JSON.stringify(recovered)!==JSON.stringify(state))throw Error("State read-back mismatch");
 if(!storage.compareAndSwap(INDEX,old,next))throw Error("Revision conflict");
 if(storage.get(INDEX)!==next)throw Error("Index read-back mismatch; inspect before retry");
 return {revision:state.revision,written,bytes,manifestBytes:Buffer.byteLength(body)};
}
module.exports={INDEX,readSnapshot,saveSnapshot};
