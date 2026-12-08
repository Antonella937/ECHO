"use strict";
// Synthetic offline demo only. Never use real exports, API keys or credentials.
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process");
const {buildPrivate}=require("./build-private.cjs");
function once(s,a,b){if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error("Preview anchor changed");return s.replace(a,b);}
function buildPreview(destination){
 const out=path.resolve(destination);
 if(fs.existsSync(out))throw Error("Choose a new private demo directory");
 fs.mkdirSync(out,{mode:0o700});
 try{
  const app=path.join(out,"app");buildPrivate(app);
  let s=fs.readFileSync(path.join(__dirname,"echo-edition/preview.cjs"),"utf8");
  s=once(s,'key="echo-visual-demo-v2"','key="echo-private-synthetic-v1"');
  s=once(s,'{id:r,name:"Rhea Lane",handle:"rhealane",bio:"drums / art",type:"kin",avatar:p3}', '{id:r,name:"Rhea Lane",handle:"rhealane",bio:"drums / art",type:"kin",avatar:p3},{id:"demo-secondary",name:"Alex Demo",handle:"alexdemo",bio:"Fictional secondary character",type:"npc",privateTextEnabled:true,privatePersonality:"Dry humor; loves art.",privateAutoChat:false,privateSecretArchive:{folders:[{id:"demo-folder",name:"Studio ideas"}],entries:[{id:"demo-secret",folderId:"demo-folder",title:"Sketch",text:"Synthetic diary entry.",mood:"Inspired",date:"",createdAt:now,updatedAt:now,signature:"Alex"}]}}');
  s=once(s,'members:[m,j,r],context:"Band rehearsal"','members:[m,j,r,"demo-secondary"],context:"Band rehearsal"');
  const anchor='else if(q.kin==="action"&&q.name==="pause_autonomy")';
  s=once(s,anchor,'else if(q.kin==="action"&&q.name==="private_readiness")send({ok:true,summary:JSON.stringify({stateReadable:true,empty:false,autonomyEnabled:data.autonomy?.enabled===true,nativeAvailable:true,bridgeConfigured:false,bridge:null,providerCalls:0})});else if(q.kin==="action"&&["private_profile_options","private_capabilities"].includes(q.name))send({ok:true,summary:JSON.stringify(["demo-secondary","__new_private_profile__"])});else if(q.kin==="action"&&q.name==="private_chat_turn"){const c=data.chats.find(c=>c.id===q.input.channel);if(c?.members.includes(q.input.kinId)&&data.profiles.some(p=>p.id===q.input.kinId&&p.type==="npc"&&p.privateTextEnabled))send({ok:true,summary:"[DEMO · sin IA real] That sounds like a good studio session."});else send({ok:false,summary:"Demo character unavailable"});}else if(q.kin==="action"&&q.name==="private_auto_chat")send({ok:true,summary:"Simulated demo: no autonomous turn"});'+anchor);
  s=once(s,"Vista previa ECHO · datos ficticios · sin IA real","ECHO privado · simulación local · sin IA real");
  const script=path.join(app,"preview.cjs");fs.writeFileSync(script,s,{mode:0o600});
  const result=spawnSync(process.execPath,[script,path.join(out,"preview")],{encoding:"utf8",timeout:30000});
  if(result.error||result.status!==0)throw Error("Private preview build failed");
  fs.unlinkSync(script);
  return {app,preview:path.join(out,"preview/index.html")};
 }catch(e){fs.rmSync(out,{recursive:true,force:true});throw e;}
}
if(require.main===module){if(process.argv.length!==3)throw Error("Usage: node private-preview.cjs NEW_DIRECTORY");const result=buildPreview(process.argv[2]);console.log(JSON.stringify(result,null,2));}
module.exports={buildPreview};
