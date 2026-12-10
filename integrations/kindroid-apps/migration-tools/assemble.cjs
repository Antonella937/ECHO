"use strict";
// Owner-only offline audit. Never package real data in the application or repository.
const fs=require("node:fs"),path=require("node:path"),core=require("../echo-edition/core.js"),restore=require("../private-extension/private-restore.cjs");
function assemble({candidate,report,sourceArchive,blobRoot,review}){
 if(!candidate||!report||!sourceArchive)throw Error("Candidate, source archive and report required");
 const original=JSON.stringify(sourceArchive),reportText=JSON.stringify(report),candidateText=JSON.stringify(candidate);
 const fingerprint=restore.digest(JSON.stringify([restore.digest(original),restore.digest(reportText),restore.digest(candidateText)]));
 const unresolved=Array.isArray(report.issues)?report.issues.length:0,deferred=Array.isArray(report.deferred)?report.deferred:[];
 const audit={fingerprint,counts:report.counts||{},unresolved,deferred,ready:false,reason:"Review outstanding items before producing a restore package"};
 if(!review)return {audit};
 // Acknowledgement is bound to the exact three inputs, never a generic yes or inferred approval.
 if(review.confirm!=="ACCEPT_REVIEWED_PARTIAL_SNAPSHOT"||review.fingerprint!==fingerprint||typeof review.notes!=="string"||!review.notes.trim())throw Error("Explicit snapshot-specific review required");
 if(candidate.world!=="Pretty Violence"||sourceArchive.version!==1||!sourceArchive.state?.characters?.some(c=>c.handle==="prettyviolence"))throw Error("Wrong migration universe");
 const normalized=restore.prepareState(candidate,core),files=new Map(),root=fs.realpathSync(blobRoot);
 function get(ref){
  if(!/^(?:media|clip-(?:gif|mp4|wav|mp3)|long-mp4|video-part)-[a-f0-9]{64}-[1-9][0-9]{0,7}\.txt$/.test(ref))throw Error("Invalid migration filename");
  const file=path.join(root,ref);if(fs.realpathSync(file)!==file||!fs.lstatSync(file).isFile()||fs.statSync(file).size>4000100)throw Error("Unsafe or oversized migration blob");
  const body=fs.readFileSync(file,"utf8");files.set(ref,body);return body;
 }
 // Every referenced media file must be present and pass full hash checks.
 restore.checkFiles(normalized.s,core,get);
 const stage="restore-"+normalized.sha256+".json";
 let raw=normalized.json;
 if(core.stateBytes(raw)>core.STATE_INLINE_BYTES){
  const names=[];for(const part of core.stateBlockParts(raw)){const name=core.stateBlockName(part,restore.digest(part));files.set(name,part);names.push(name);}
  raw=core.stateBlockManifest(raw,names,normalized.sha256);
 }
 files.set(stage,raw);
 if(restore.readSnapshot(core,k=>files.get(k),raw)!==normalized.json)throw Error("Restore staging readback mismatch");
 return {audit:{...audit,ready:true,reason:"Reviewed partial snapshot; host validation still required",destinationMustBeEmpty:true,autonomyEnabled:false,stage,sha256:normalized.sha256,files:files.size,counts:normalized.counts},files};
}
function run(args){
 const [dir,blobRoot,out,reviewPath]=args;if(!dir||!blobRoot||!out)throw Error("Usage: assemble.cjs private-candidate-dir private-blobs-dir NEW-output-dir [review.json]");
 const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),"utf8")),review=reviewPath?JSON.parse(fs.readFileSync(reviewPath,"utf8")):undefined;
 const result=assemble({candidate:read("candidate.json"),report:read("report.json"),sourceArchive:read("source-archive.json"),blobRoot,review});
 fs.mkdirSync(out,{mode:0o700});fs.writeFileSync(path.join(out,"audit.json"),JSON.stringify(result.audit,null,2),{mode:0o600,flag:"wx"});
 if(result.files){const staged=path.join(out,"private-stage");fs.mkdirSync(staged,{mode:0o700});for(const [name,body] of result.files)fs.writeFileSync(path.join(staged,name),body,{mode:0o600,flag:"wx"});}
 console.log(JSON.stringify({ready:result.audit.ready,unresolved:result.audit.unresolved,fingerprint:result.audit.fingerprint}));
}
module.exports={assemble};
if(require.main===module)run(process.argv.slice(2));
