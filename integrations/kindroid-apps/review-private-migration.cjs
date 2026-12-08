"use strict";
// Private, offline review only. Never upload data or restore automatically.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {buildPrivate}=require("./build-private.cjs");
const {convertLegacy}=require("./private-extension/legacy-converter.cjs");
const {prepareBundle}=require("./prepare-private-restore.cjs");
function planSelection(envelope){
 if(envelope?.format!=="echo-legacy-review-v1"||!Array.isArray(envelope.source?.characters)||!Array.isArray(envelope.bindings))throw Error("Expected authenticated legacy export");
 const source=envelope.source,primary=source.primaryCharacterId;
 if(!primary||!source.characters.some(c=>c.id===primary&&!c.archived))throw Error("Primary local persona missing");
 const byId=new Map(source.characters.map(c=>[c.id,c]));if(byId.size!==source.characters.length)throw Error("Duplicate character");
 const seen=new Set(),selection=[{sourceId:primary,type:"user"}],bindings=new Map();
 for(const b of envelope.bindings){
  if(!byId.has(b.sourceId)||seen.has(b.sourceId)||typeof b.nativeKinId!=="string"||!b.nativeKinId)throw Error("Invalid or duplicate source binding");
  seen.add(b.sourceId);
  if(b.sourceId===primary)throw Error("Primary persona has a native binding; manual identity review required");
  if(byId.get(b.sourceId).archived)throw Error("Archived binding requires review");
  selection.push({sourceId:b.sourceId,type:"kin",nativeKinId:b.nativeKinId});
  bindings.set(b.nativeKinId,(bindings.get(b.nativeKinId)||0)+1);
 }
 if(selection.length===1)throw Error("No linked Kins in export");
 return {selection,linked:selection.length-1,sharedNativeBindings:[...bindings.values()].filter(n=>n>1).length,excluded:source.characters.length-selection.length};
}
function read(file,max){const s=fs.lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw Error("Invalid private input");return JSON.parse(fs.readFileSync(file,"utf8"));}
function review(exportFile,mediaFile,output){
 const out=path.resolve(output),repo=fs.realpathSync(path.join(__dirname,"../..")),parent=fs.realpathSync(path.dirname(out));
 if(out===repo||parent===repo||parent.startsWith(repo+path.sep)||fs.existsSync(out))throw Error("Use a new private directory outside the repository");
 const envelope=read(exportFile,30_000_000),media=read(mediaFile,1_000_000_000),plan=planSelection(envelope);
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"echo-migration-review-"));let created=false;
 try{
  const app=path.join(tmp,"app");buildPrivate(app);const core=require(path.join(app,"core.js"));
  const result=convertLegacy({source:envelope.source,selection:plan.selection,media},core);
  const report={format:"echo-migration-review-v1",sourceRevision:envelope.revision,linkedProfiles:plan.linked,primaryPersona:1,sharedNativeBindings:plan.sharedNativeBindings,excludedExportProfiles:plan.excluded,sourceCounts:envelope.sourceCounts,privacyReview:envelope.privacyReview||[],counts:result.report.counts,normalizedStateBytes:result.report.normalizedStateBytes,storageLimitBytes:result.report.storageLimitBytes,issues:result.report.issues,validationError:result.report.validationError,converterReady:result.report.ready,requiresOwnerReview:true,restorePerformed:false,autonomyEnabled:false};
  fs.mkdirSync(out,{mode:0o700});created=true;fs.writeFileSync(path.join(out,"review.json"),JSON.stringify(report,null,2)+"\n",{mode:0o600,flag:"wx"});
  // No restorable bundle is emitted for an incomplete or invalid conversion.
  if(result.report.ready){
   const snapshot=path.join(tmp,"state.json"),files=path.join(tmp,"media");fs.mkdirSync(files,{mode:0o700});
   fs.writeFileSync(snapshot,JSON.stringify(result.state),{mode:0o600});
   for(const [ref,body] of result.files){if(!/^(?:media|clip-(?:gif|mp4|wav|mp3))-[a-f0-9]{64}-[0-9]{1,7}\.txt$/.test(ref))throw Error("Invalid media reference");fs.writeFileSync(path.join(files,ref),body,{mode:0o600,flag:"wx"});}
   prepareBundle(snapshot,files,path.join(out,"restore-candidate"));
  }
  return {linkedProfiles:plan.linked,primaryPersona:1,sharedNativeBindings:plan.sharedNativeBindings,counts:report.counts,issues:report.issues.length,converterReady:report.converterReady,restorePerformed:false};
 }catch(e){if(created)fs.rmSync(out,{recursive:true,force:true});throw e;}finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
if(require.main===module){if(process.argv.length!==5)throw Error("Usage: node review-private-migration.cjs OWNER_EXPORT_JSON LOCAL_MEDIA_JSON NEW_PRIVATE_DIRECTORY");console.log(JSON.stringify(review(...process.argv.slice(2)),null,2));}
module.exports={planSelection,review};
