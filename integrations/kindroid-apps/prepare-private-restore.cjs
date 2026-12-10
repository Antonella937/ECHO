"use strict";
// Offline only. Input must already be converted to the private destination schema.
// Never write a personal export to a Git checkout or upload it to GitHub.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {buildPrivate}=require("./build-private.cjs");
const {prepareState,checkFiles}=require("./private-extension/private-restore.cjs");
function safeRead(file,limit){
 const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size>limit)throw Error("Invalid source file");
 return fs.readFileSync(file,"utf8");
}
function prepareBundle(snapshot,mediaDir,destination){
 const out=path.resolve(destination),repo=path.resolve(__dirname,"../..");
 // Reject both source checkout and existing output.
 if(out===repo||out.startsWith(repo+path.sep)||fs.existsSync(out))throw Error("Use a new private directory outside the repository");
 const parent=fs.realpathSync(path.dirname(out));if(parent===repo||parent.startsWith(repo+path.sep))throw Error("Private output cannot be inside repository");
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"echo-restore-schema-"));
 let created=false;
 try{
  const app=path.join(tmp,"app");buildPrivate(app);const core=require(path.join(app,"core.js"));
  const raw=safeRead(snapshot,2000000),candidate=prepareState(JSON.parse(raw),core);
  const refs=core.mediaRefs(candidate.s);
  const read=ref=>safeRead(path.join(mediaDir,ref),4000100);
  checkFiles(candidate.s,core,read);
  fs.mkdirSync(out,{mode:0o700});created=true;
  const files=path.join(out,"files");fs.mkdirSync(files,{mode:0o700});
  const stage="restore-"+candidate.sha256+".json";
  fs.writeFileSync(path.join(files,stage),candidate.json,{mode:0o600,flag:"wx"});
  for(const ref of refs){const body=read(ref);checkFiles({},{mediaRefs:()=>[ref],inlineVisualOk:core.inlineVisualOk,mediaLength:core.mediaLength,mediaKey:core.mediaKey},()=>body);fs.writeFileSync(path.join(files,ref),body,{mode:0o600,flag:"wx"});}
  const report={format:"echo-private-restore-v1",sha256:candidate.sha256,counts:candidate.counts,autonomyEnabled:false,action:{name:"private_restore",input:{stage,confirm:"RESTORE_EMPTY_PRIVATE_INSTANCE"}},note:"Stage all files in the same empty private installation. No install, upload or provider request was performed."};
  fs.writeFileSync(path.join(out,"report.json"),JSON.stringify(report,null,2)+"\n",{mode:0o600,flag:"wx"});return report;
 }catch(e){if(created)fs.rmSync(out,{recursive:true,force:true});throw e;}finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
if(require.main===module){if(process.argv.length!==5)throw Error("Usage: node prepare-private-restore.cjs NORMALIZED_STATE_JSON MEDIA_DIRECTORY NEW_PRIVATE_DIRECTORY");const r=prepareBundle(...process.argv.slice(2));console.log(JSON.stringify({format:r.format,counts:r.counts,autonomyEnabled:false},null,2));}
module.exports={prepareBundle};
