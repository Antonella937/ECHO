"use strict";
// Produces a private candidate from the same allowlisted public code. Never
// upload this candidate to the library. Host network/secret grants must be
// supplied using the verified Kindroid guide; no invented grant names here.
const fs=require("node:fs"),path=require("node:path");
const {buildPublic}=require("./build-public.cjs");
function replaceOnce(s,old,next){if(s.indexOf(old)<0||s.indexOf(old)!==s.lastIndexOf(old))throw Error("Private overlay anchor changed: "+old.slice(0,70));return s.replace(old,next);}
function overlayMain(s){
 s=replaceOnce(s,'if(require.main===module){try{const event=JSON.parse(fs.readFileSync(0,"utf8"));','if(require.main===module){void (async()=>{try{const event=JSON.parse(fs.readFileSync(0,"utf8"));');
 s=replaceOnce(s,' if(event.trigger==="schedule"||event.trigger==="wake"){finish(true,background());}',' if(event.trigger==="schedule"||event.trigger==="wake"){const result=background();if(result!=="No due activity"){finish(true,result);}else{const {config,eligible}=require("./private-chat.cjs"),cfg=config(process.env),{createSecondaryTransport}=require("./secondary-transport.cjs");const social=require("./private-social.cjs").createPrivateSocial({readState,save,core,apply,waitWrite,get,mediaEnabled:process.env.ECHO_PRIVATE_APP_MEDIA_ENABLED==="true",authorized:(s,id)=>eligible(s,id,null,config(process.env)),generate:async(s,id,requestId,prompt,media)=>{if(!cfg||!eligible(s,id,null,cfg))throw Error("Secondary unavailable");return createSecondaryTransport(cfg)({ownerId:cfg.ownerId,universeId:cfg.universeId,profileId:id,requestId,prompt,media});}});const activity=await social.tick();if(activity!=="No due secondary activity"){finish(true,activity);}else{const bridge=require("./private-chat.cjs").createPrivateChat({readState,save,core,waitWrite,get});finish(true,await bridge.autoTick(null,true));}}}');
 s=replaceOnce(s,' else if(event.trigger==="action"&&event.action==="conversation_draft"){finish(true,conversationDraft(event.input));}',` else if(event.trigger==="action"&&event.action==="private_capabilities"){const bridge=require("./private-chat.cjs").createPrivateChat({readState,core,get});finish(true,JSON.stringify(bridge.capabilities()));}
 else if(event.trigger==="action"&&event.action==="private_profile_options"){const bridge=require("./private-chat.cjs").createPrivateChat({readState,core,get});finish(true,JSON.stringify(bridge.options()));}
 else if(event.trigger==="action"&&event.action==="private_auto_chat"){const bridge=require("./private-chat.cjs").createPrivateChat({readState,save,core,waitWrite,get});finish(true,await bridge.autoTick(event.input?.channel));}
 else if(event.trigger==="action"&&event.action==="private_chat_turn"){const bridge=require("./private-chat.cjs").createPrivateChat({readState,core,get});finish(true,await bridge.draft(event.input));}
 else if(event.trigger==="action"&&event.action==="conversation_draft"){finish(true,conversationDraft(event.input));}`);
 return replaceOnce(s,'}catch{finish(false,"Operation failed. Refresh before retrying; no automatic retry.");}}','}catch{finish(false,"Operation failed. Refresh before retrying; no automatic retry.");}})();}');
}
function overlayScreen(s){
 const editorAnchor=' const verified=profileEditorToggle(body,t("Verified badge"),p?.verified===true)';
 const editor=` const engineBox=el("section",undefined,"profile-edit-disclosure");let privateEngine=null,privateBinding=null,privatePersonality=null,privateCanon=null,privateAuto=null,privateSpontaneous=null;const privateChannels=new Set(p?.privateAutoChannels||[]),privateSocial=new Set(p?.privateSocialKinds||[]);
 if(!p||p.type==="npc"){
  engineBox.append(el("h3","Motor de texto"),el("p","Solo para tu copia privada. Los Kins vinculados mantienen su motor original.","muted"));
  privateEngine=pick(engineBox,"Motor",[{id:"manual",name:"Manual"},{id:"kyrune",name:"Kyrune Mini"}]);privateEngine.value=p?.privateTextEnabled?"kyrune":"manual";privateEngine.disabled=true;
  privateBinding=pick(engineBox,"Personaje autorizado",[]);privateBinding.disabled=true;const bindingRow=privateBinding.parentElement;bindingRow.hidden=true;
  const characterDetails=el("details",undefined,"profile-edit-disclosure");characterDetails.append(disclosureTitle("Personalidad y memoria","sparkles"));privatePersonality=profileEditorField(characterDetails,"Personalidad y voz",p?.privatePersonality||"",2000,true,true);privateCanon=profileEditorField(characterDetails,"Hechos establecidos que puede conocer en cualquier chat",p?.privateCanon||"",3000,true,true,"No incluyas datos secretos de otros personajes.");privateAuto=profileEditorToggle(characterDetails,"Responder automáticamente a mensajes de texto",p?.privateAutoChat===true);privateSpontaneous=profileEditorToggle(characterDetails,"Iniciar conversaciones espontáneas",p?.privateSpontaneous===true);for(const c of state.chats.filter(c=>p&&c.members.includes(p.id))){const check=profileEditorToggle(characterDetails,c.title,privateChannels.has(c.id));check.onchange=()=>check.checked?privateChannels.add(c.id):privateChannels.delete(c.id);}characterDetails.append(el("h3","Actividad social autónoma"),el("p","Requiere activar también cada acción en los ajustes generales. La interpretación de fotos, GIFs, videos y audio requiere habilitar las opciones privadas correspondientes.","muted"));for(const [kind,label] of [["pulse","Pulse"],["like","Likes"],["comment","Comentarios"],["story_view","Ver historias"],["story_like","Likes de historias"],["story_reply","Responder historias por DM"],["gallery_post","Publicar fotos de galería"],["gallery_story","Historias de galería"]]){const check=profileEditorToggle(characterDetails,label,privateSocial.has(kind));check.onchange=()=>check.checked?privateSocial.add(kind):privateSocial.delete(kind);}engineBox.append(characterDetails);
  const notice=el("small","Comprobando autorización privada…","muted");engineBox.append(notice);body.append(engineBox);
  const refreshEngine=()=>{engineBox.hidden=!!type&&type.value!=="npc";bindingRow.hidden=!!p||privateEngine.value!=="kyrune";characterDetails.hidden=privateEngine.value!=="kyrune";};
  type?.addEventListener("change",refreshEngine);privateEngine.addEventListener("change",refreshEngine);refreshEngine();
  host("action",{name:"private_profile_options",input:{}},20000).then(r=>{
   const ids=JSON.parse(r.summary);if(!Array.isArray(ids)||!ids.every(id=>typeof id==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(id)))throw Error("Invalid profile options");
   const create=ids.includes("__new_private_profile__"),independent=id=>/^private-npc-[a-z0-9-]{10,100}$/.test(id);
   const available=p?(ids.includes(p.id)||create&&independent(p.id)?[p.id]:[]):ids.filter(id=>id!=="__new_private_profile__"&&!state.profiles.some(x=>x.id===id));
   if(!p&&create)available.unshift("__new_private_profile__");
   for(const id of available){const o=el("option",id==="__new_private_profile__"?"Crear personaje nuevo":id);o.value=id;privateBinding.append(o);}
   privateEngine.disabled=false;privateBinding.disabled=false;privateEngine.querySelector('option[value="kyrune"]').disabled=!available.length;
   if(!available.length)notice.textContent="No hay una identidad secundaria autorizada para este perfil.";else notice.textContent="Kyrune no utiliza un slot de Kindroid.";
   refreshEngine();
  }).catch(()=>{notice.textContent="Conexión privada no configurada; se conserva el motor actual.";});
 }
 `;
 s=replaceOnce(s,editorAnchor,editor+editorAnchor);
 s=replaceOnce(s,'const id=p?.id||"local-"+uid();const ok=await change(s=>','const secondarySelected=!!privateEngine&&(!type||type.value==="npc")&&privateEngine.value==="kyrune";if(!p&&secondarySelected&&(privateEngine.disabled||!privateBinding.value)){hint.textContent="Seleccioná una identidad secundaria autorizada.";return;}const binding=privateBinding?.value;const id=p?.id||(secondarySelected?(binding==="__new_private_profile__"?"private-npc-"+uid().toLowerCase():binding):"local-"+uid());const ok=await change(s=>');
 s=replaceOnce(s,'if(!x){if(s.profiles.length>=100)throw Error("Profile limit reached.");x={id,type:type.value};s.profiles.push(x);}Object.assign(x,','if(!p&&x)throw Error("Profile ID already used.");if(!x){if(s.profiles.length>=100)throw Error("Profile limit reached.");x={id,type:type.value};s.profiles.push(x);}if(privateEngine&&!privateEngine.disabled&&x.type==="npc"){if(secondarySelected){if(!privateBinding.value||(privateBinding.value!==id&&!( !p&&privateBinding.value==="__new_private_profile__"&&/^private-npc-[a-z0-9-]{10,100}$/.test(id))))throw Error("Secondary identity unavailable");x.privateTextEnabled=true;x.privatePersonality=privatePersonality.value.trim();x.privateCanon=privateCanon.value.trim();x.privateAutoChat=privateAuto.checked;x.privateSpontaneous=privateSpontaneous.checked;x.privateSocialKinds=[...privateSocial];x.privateAutoChannels=[...privateChannels].filter(id=>s.chats.some(c=>c.id===id&&c.members.includes(x.id)));}else{delete x.privateTextEnabled;x.privateAutoChat=false;x.privateSpontaneous=false;x.privateSocialKinds=[];}}Object.assign(x,');

 s=replaceOnce(s,'async function generateTurn(channel,id,automatic=false,kind="chat"){','async function generateTurn(channel,id,automatic=false,kind="chat",secondary=false){');
 s=replaceOnce(s,'if(busy||autoRunning||!state||!eligibleKin(id)||kind!=="chat")return;','if(busy||autoRunning||!state||(!secondary&&!eligibleKin(id))||(secondary&&(automatic||profile(id).type!=="npc"))||kind!=="chat")return;');
 s=replaceOnce(s,'name:"conversation_draft",input:{kinId:id,channel,receipt}','name:secondary?"private_chat_turn":"conversation_draft",input:{kinId:id,channel,receipt}');
 s=replaceOnce(s,'if(next)await generateTurn(x.id,next,true);','if(next)await generateTurn(x.id,next,true);else if(x.members.some(k=>k!==id&&profile(k).privateTextEnabled===true&&profile(k).privateAutoChat===true&&profile(k).privateAutoChannels?.includes(x.id))){busy=true;try{await host("action",{name:"private_auto_chat",input:{channel:x.id}},120000);state=await read();}catch(e){showError(e);}finally{busy=false;render();}}');
 const anchor='page.append(menuRow(t("Send media"),"photo",()=>chatPhotoComposer(c,author)),menuRow(t("Record voice note"),"mic",()=>recordVoiceNote(c,author)));';
 const add=`if(c.members.some(id=>profile(id).type==="npc"))page.append(menuRow("Private secondary reply","sparkles",async()=>{try{const r=await host("action",{name:"private_capabilities",input:{}},20000);const ids=JSON.parse(r.summary);if(!Array.isArray(ids))throw Error("Invalid private capabilities");const choices=c.members.filter(id=>ids.includes(id)&&profile(id).type==="npc");if(!choices.length){status.textContent="No authorized secondary character in this conversation.";return;}const sheet=cleanSheet("Private secondary reply"),next=pick(sheet,"Character",choices.map(profile));sheetAction(sheet,"Generate text",()=>{const id=next.value;close();prepareSound();generateTurn(c.id,id,false,"chat",true);});}catch(e){showError(e);}}));`;
 return replaceOnce(s,anchor,add+anchor);
}
function buildPrivate(destination){
 const out=path.resolve(destination);buildPublic(out);
 try{
  const main=path.join(out,"main.js"),screen=path.join(out,"screen/app.js"),manifest=path.join(out,"kin.json");
  fs.writeFileSync(main,overlayMain(fs.readFileSync(main,"utf8")));fs.writeFileSync(screen,overlayScreen(fs.readFileSync(screen,"utf8")));
  const m=JSON.parse(fs.readFileSync(manifest,"utf8")),schema=m.actions.find(a=>a.name==="conversation_draft");
  if(!schema)throw Error("Missing conversation schema");
  m.name="ECHO — Private";m.purpose="Private fictional universe with an owner-authorized external text bridge.";
  m.actions.push({name:"private_auto_chat",description:"Run one permitted secondary reply to a new manual message.",input:{type:"object",properties:{channel:{type:"string",maxLength:160}},required:["channel"],additionalProperties:false},by:["user"]},{name:"private_profile_options",description:"List configured private secondary profile identities without exposing credentials.",input:{type:"object",properties:{},additionalProperties:false},by:["user"]},{name:"private_capabilities",description:"List locally configured secondary profiles without generating text.",input:{type:"object",properties:{},additionalProperties:false},by:["user"]},{...schema,name:"private_chat_turn",description:"Generate one authorized fictional secondary text turn."});
  fs.writeFileSync(manifest,JSON.stringify(m,null,2)+"\n");
  for(const name of ["private-chat.cjs","secondary-transport.cjs","text-router.cjs","private-social.cjs","private-media.cjs"])fs.copyFileSync(path.join(__dirname,"private-extension",name),path.join(out,name),fs.constants.COPYFILE_EXCL);
 }catch(e){fs.rmSync(out,{recursive:true,force:true});throw e;}
}
if(require.main===module){if(process.argv.length!==3)throw Error("Usage: node build-private.cjs NEW_OUTPUT_DIRECTORY");buildPrivate(process.argv[2]);console.log("Private candidate only; configure verified host network and server secret permissions before installation.");}
module.exports={buildPrivate,overlayMain,overlayScreen};
