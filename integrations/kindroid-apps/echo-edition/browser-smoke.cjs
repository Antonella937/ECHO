"use strict";
const {chromium}=require("playwright"),fs=require("node:fs"),http=require("node:http"),path=require("node:path"),assert=require("node:assert/strict");


async function waitForPreviewReady(page,frame){
 const errors=[];const onError=e=>errors.push(e.message);page.on("pageerror",onError);
 try{await frame.waitForFunction(()=>typeof state!=="undefined"&&!!state&&attachedReady,{},{timeout:45000});await frame.locator("#echo-launch").waitFor({state:"hidden"});}
 catch(e){const diagnostics=await frame.evaluate(()=>({status:document.getElementById("status")?.textContent,ready:typeof attachedReady!=="undefined"&&attachedReady,state:typeof state!=="undefined"&&!!state})).catch(()=>null);throw Error("Preview startup failed: "+JSON.stringify({diagnostics,errors})+"; "+e.message);}
 finally{page.off("pageerror",onError);}
}
async function checkPhoneNotes(frame){
 await frame.evaluate(()=>phoneNotes("demo-mira"));const app=frame.locator("dialog.notes-shell");await app.waitFor({state:"visible"});if(await app.locator(".notes-empty").count()){assert.equal(await app.locator(".notes-empty-action").count(),1);assert.match(await app.locator(".notes-empty strong").textContent(),/Todavía no tenés notas rápidas|No quick notes yet/);}await app.getByRole("button",{name:"Nueva nota",exact:true}).click();assert.equal(await app.locator(".notes-paper .notes-body-field").count(),1);assert.equal(await app.locator(".gallery-header .notes-save").count(),1);assert.equal(await app.locator(".notes-body-field").getAttribute("maxlength"),"280");await app.locator(".notes-title-field").fill("Smoke note");await app.locator(".notes-body-field").fill("Remember the rehearsal.");await app.locator(".notes-swatch[data-color=sage]").click();assert.equal(await app.locator(".notes-paper").getAttribute("data-color"),"sage");await app.getByRole("button",{name:"Guardar",exact:true}).click();await app.locator(".notes-card").filter({hasText:"Smoke note"}).waitFor({state:"visible"});await app.locator(".notes-card").filter({hasText:"Smoke note"}).click();await app.getByRole("button",{name:"Notes",exact:true}).click();assert.equal(await app.locator(".notes-body-field").getAttribute("maxlength"),"1900");await app.getByRole("button",{name:"Guardar",exact:true}).click();await app.locator(".notes-editorial .notes-card").filter({hasText:"Smoke note"}).waitFor({state:"visible"});await app.locator(".notes-card").filter({hasText:"Smoke note"}).click();await app.getByRole("button",{name:"Eliminar nota",exact:true}).first().click();await app.locator(".notes-delete-confirm").getByRole("button",{name:"Eliminar nota",exact:true}).click();await app.locator(".notes-card").filter({hasText:"Smoke note"}).waitFor({state:"detached"});await frame.evaluate(()=>{close();go("feed");});
}
async function checkSecretSpace(frame){
 await frame.waitForFunction(()=>!busy);await frame.evaluate(()=>secretSpace("demo-mira"));const app=frame.locator("dialog.secret-shell");await app.waitFor({state:"visible"});assert.equal(await app.locator(".secret-folder").count(),6);assert.equal(await app.locator(".secret-folder-count").count(),6);await app.locator('[data-folder="unsent"]').click();if(await app.locator(".secret-empty").count())assert.equal(await app.locator(".secret-empty-action").count(),1);await app.getByRole("button",{name:"Nueva página privada",exact:true}).click();assert.equal(await app.locator(".secret-paper .secret-body").count(),1);assert.equal(await app.locator(".gallery-header .secret-save").count(),1);await app.locator(".secret-title").fill("Private smoke letter");await app.locator(".secret-body").fill("Never send this.");await app.getByRole("button",{name:"Guardar página",exact:true}).click();await app.locator(".secret-entry").filter({hasText:"Private smoke letter"}).waitFor({state:"visible"});await app.locator(".secret-entry").filter({hasText:"Private smoke letter"}).click();await app.getByRole("button",{name:"Eliminar página",exact:true}).click();await app.locator(".secret-delete").getByRole("button",{name:"Eliminar página",exact:true}).click();await app.locator(".secret-entry").filter({hasText:"Private smoke letter"}).waitFor({state:"detached"});await frame.evaluate(()=>{close();go("feed");});
 console.log("PASS Secret Space folder and private editor");
}
async function checkCalendar(frame){await frame.waitForFunction(()=>!busy);await frame.evaluate(()=>calendarHome("demo-mira","2026-12-09"));const app=frame.locator("dialog.calendar-shell");await app.waitFor({state:"visible"});assert.equal(await app.locator(".calendar-day").count(),31);assert.equal(await app.locator(".calendar-month-panel .calendar-day").count(),31);assert.equal(await app.locator(".calendar-zone-label").count(),1);assert.equal(await app.locator(".calendar-search-box input").count(),1);assert.equal(await app.locator(".calendar-ai").count(),1);assert.ok(await app.locator(".calendar-day").first().evaluate(n=>n.getBoundingClientRect().height<=43),"Calendar days should stay compact");await app.getByRole("button",{name:"Semana",exact:true}).click();assert.equal(await app.locator(".calendar-day").count(),7);await app.getByRole("button",{name:"Agenda",exact:true}).click();assert.equal(await app.locator(".calendar-day").count(),0);await app.getByRole("button",{name:"Mes",exact:true}).click();await app.getByRole("button",{name:"Nuevo evento",exact:true}).click();await app.locator("input").first().fill("Calendar smoke event");await app.getByRole("button",{name:"Guardar evento",exact:true}).click();await app.locator(".calendar-event").filter({hasText:"Calendar smoke event"}).waitFor({state:"visible"});await app.locator(".calendar-event").filter({hasText:"Calendar smoke event"}).click();await app.getByRole("button",{name:"Eliminar evento",exact:true}).click();await frame.evaluate(()=>{close();go("feed");});console.log("PASS Calendar month, week and event editor");}
async function checkCallsApp(frame){await frame.waitForFunction(()=>!busy);await frame.evaluate(()=>callContacts("demo-mira"));const app=frame.locator("dialog.calls-app-shell");await app.waitFor({state:"visible"});assert.equal(await app.locator(".calls-app-nav button").count(),4);assert.equal(await app.locator(".calls-quick-action").count(),3);assert.match(await app.locator(".calls-app-hero h1").textContent(),/Llamadas|Calls/);const navPos=await app.evaluate(d=>({nav:d.querySelector(".calls-app-nav").getBoundingClientRect().bottom,area:d.querySelector("#compose-content").getBoundingClientRect().bottom}));assert.ok(Math.abs(navPos.nav-navPos.area)<4,"Calls navigation must remain at the bottom");if(await app.locator(".calls-empty").count()){assert.equal(await app.locator(".calls-empty-action").count(),1);await app.locator(".calls-empty-action").click();assert.equal(await app.locator(".calls-hub-page").getAttribute("data-calls-mode"),"contacts");}await app.getByRole("button",{name:"Contactos",exact:true}).click();await app.getByRole("button",{name:"Favoritos",exact:true}).click();await app.getByRole("button",{name:"Buzón",exact:true}).click();if(await app.locator(".calls-empty").count())assert.match(await app.locator(".calls-empty strong").textContent(),/Todavía no hay mensajes en el buzón|No voicemail yet/);await app.getByRole("button",{name:"Recientes",exact:true}).click();await app.getByRole("button",{name:"Perdidas",exact:true}).click();await frame.evaluate(()=>{close();go("feed");});console.log("PASS Calls app tabs");}
async function checkScreenTime(frame){await frame.waitForFunction(()=>!busy);await frame.evaluate(()=>phoneUsage("demo-mira","2026-12-09"));const app=frame.locator("dialog.usage-shell");await app.waitFor({state:"visible"});assert.equal(await app.locator(".usage-total").count(),1);assert.equal(await app.locator(".usage-stats .usage-stat").count(),2);assert.equal(await app.locator(".usage-app-panel").count(),1);assert.equal(await app.locator(".usage-actions button").count(),2);const overflow=await app.locator("#compose-content").evaluate(n=>n.scrollWidth-n.clientWidth);assert.ok(overflow<=1,"Screen Time must not scroll horizontally");await app.locator(".usage-edit-action").click();assert.equal(await app.locator(".usage-editor-grid input[type=number]").count(),20);await app.locator(".gallery-header button").first().click();await app.locator(".usage-total").waitFor({state:"visible"});await frame.evaluate(()=>{close();go("feed");});console.log("PASS Screen Time");}
async function checkBrowserApp(frame){await frame.waitForFunction(()=>!busy);await frame.evaluate(()=>browserHome("demo-mira"));const app=frame.locator("dialog.browser-shell");await app.waitFor({state:"visible"});assert.equal(await app.locator(".browser-nav button").count(),5);assert.equal(await app.locator(".browser-search-box input").count(),1);assert.equal(await app.locator(".browser-ai-panel").count(),1);const navPos=await app.evaluate(d=>({nav:d.querySelector(".browser-nav").getBoundingClientRect().bottom,area:d.querySelector("#compose-content").getBoundingClientRect().bottom}));assert.ok(Math.abs(navPos.nav-navPos.area)<4,"Browser navigation must remain at the bottom");for(const [label,mode,empty] of [["Marcadores","bookmarks",/No bookmarks yet|Todavía no hay marcadores/],["Historial","history",/No browsing history yet|Todavía no hay historial/],["Cerradas","closed",/Nothing closed recently|No hay pestañas cerradas recientemente/],["Archivos","files",/No browser files yet|Todavía no hay archivos/]]){await app.getByRole("button",{name:label,exact:true}).click();assert.equal(await app.locator(".browser-home-page").getAttribute("data-browser-mode"),mode);if(await app.locator(".browser-empty").count())assert.match(await app.locator(".browser-empty strong").textContent(),empty);}await app.locator(".gallery-header button").last().click();assert.equal(await app.locator(".browser-editor-page").count(),1);await app.locator(".gallery-header button").first().click();assert.equal(await app.locator(".browser-home-page").getAttribute("data-browser-mode"),"files");await frame.evaluate(()=>{close();go("feed");});console.log("PASS Browser tabs");}
async function checkPulseApp(frame){
 await frame.evaluate(()=>pulseFeed("demo-mira"));const app=frame.locator("dialog.pulse-shell");await app.locator(".pulse-wordmark").waitFor({state:"visible"});assert.equal(await app.locator(".pulse-wordmark").textContent(),"Pulse");assert.match(await app.locator(".pulse-compose-trigger").innerText(),/Share something|Compartí algo/);const checkPulseNav=async()=>{const pos=await app.evaluate(d=>({nav:d.querySelector(".pulse-nav").getBoundingClientRect().bottom,area:d.querySelector("#compose-content").getBoundingClientRect().bottom}));assert.ok(Math.abs(pos.nav-pos.area)<4,"Pulse navigation must stay at the bottom of the viewport: "+JSON.stringify(pos));};await checkPulseNav();if(await app.locator(".pulse-timeline-empty").count()){assert.match(await app.locator(".pulse-empty strong").textContent(),/quiet for now|silencio/);assert.equal(await app.locator(".pulse-empty-action").count(),1);}
 await app.locator(".pulse-nav button").nth(2).click();await app.locator(".pulse-profile-hero").waitFor({state:"visible"});assert.equal(await app.locator(".pulse-profile-tabs button").count(),4);await checkPulseNav();if(await app.locator(".pulse-timeline-empty").count()){assert.match(await app.locator(".pulse-empty strong").textContent(),/haven.t shared anything|No compartiste nada/);await app.locator(".pulse-profile-tabs button").nth(3).click();if(await app.locator(".pulse-timeline-empty").count())assert.match(await app.locator(".pulse-empty strong").textContent(),/No likes yet|Todavía no hay me gusta/);}
 await app.locator(".pulse-nav button").nth(1).click();await app.locator("input[type=search]").fill("zz-no-person-zz");assert.match(await app.innerText(),/No se encontraron personas|No people found/);
 await frame.evaluate(()=>{close();go("feed");});
}

async function checkMusicHub(frame){
 await frame.evaluate(()=>{musicHome("demo-mira");});
 const hub=frame.locator("dialog.music-hub-shell");await hub.waitFor({state:"visible"});assert.equal(await hub.locator(".music-hub-nav button").count(),3);
 assert.equal(await hub.locator(".music-hub-nav button").first().getAttribute("aria-current"),"page");
 await hub.locator(".music-hub-nav button").nth(1).click();const search=hub.locator("input[type=search]");await search.fill("zz-no-music-match-zz");assert.match(await hub.locator(".music-hub-search-results").innerText(),/No encontramos resultados|No results found/);
 await hub.locator(".music-hub-nav button").nth(2).click();assert.equal(await hub.locator(".music-hub-chips button").count(),4);
 await frame.evaluate(()=>{close();go("feed");});
}

async function checkChatGear(frame,kind){
 const gear=frame.locator(".chat-header-tools").getByRole("button",{name:"Ajustes del chat",exact:true});
 await gear.click();const sheet=frame.locator("dialog.compact-chat-settings");
 await sheet.locator(".chat-change-background").waitFor({state:"visible"});
 assert.equal(await sheet.locator(".chat-background-preview").count(),0,"No giant wallpaper preview");
 assert.equal(await sheet.locator(".chat-settings-native-file").isVisible(),false);
 assert.ok(await sheet.locator(".chat-remove-background input").isVisible());
 const aligned=await sheet.locator(".chat-remove-background").evaluate(n=>{const a=n.getBoundingClientRect(),b=n.querySelector("input").getBoundingClientRect();return Math.abs((a.top+a.height/2)-(b.top+b.height/2))<2;});
 assert.ok(aligned,"Removal switch vertically centered");
 const sounds=sheet.locator(".chat-sound-options"),trigger=sheet.locator(".chat-sound-trigger");
 assert.equal(await sounds.isVisible(),false);
 await trigger.click();assert.equal(await sounds.isVisible(),true);
 await frame.evaluate(()=>{window.__savedPlaySound=playSound;window.__previewSound=null;playSound=name=>{window.__previewSound=name;};});
 try{await sounds.locator("button").nth(2).click();await frame.waitForFunction(()=>window.__previewSound==="soft");assert.equal(await sounds.locator("button").nth(2).getAttribute("aria-pressed"),"true");}finally{await frame.evaluate(()=>{playSound=window.__savedPlaySound;delete window.__savedPlaySound;delete window.__previewSound;});}
 await trigger.click();assert.equal(await sounds.isVisible(),false);
 const words=await sheet.innerText();
 for(const text of ["Siguiente personaje","Generar siguiente turno","Grabar nota de voz","Generar respuesta de voz"])assert.ok(!words.includes(text),kind+" gear should not show "+text);
 if(kind==="dm"){assert.equal(await sheet.locator("select,textarea,.chat-settings-identity").count(),0,"No identity or context selection in DM");await frame.evaluate(()=>close());}
 else if(kind==="group"){assert.equal(await sheet.locator(".chat-settings-identity,.chat-settings-extra").count(),0);assert.equal(await sheet.locator(".chat-settings-rows > .clean-field-group").count(),1);assert.equal(await sheet.locator(".chat-settings-rows > .clean-field-group").first().locator("textarea").count(),1);assert.match(await sheet.locator(".chat-settings-rows > .clean-field-group").first().innerText(),/Contexto/);assert.ok(!/End conversation|Finalizar conversación|Terminar conversación/.test(words));await frame.evaluate(()=>close());await frame.locator(".group-chat-avatar").click();const photo=frame.locator("dialog.group-photo-settings");await photo.waitFor({state:"visible"});assert.equal(await photo.locator(".group-photo-preview .avatar").count(),1);assert.equal(await photo.getByRole("button",{name:"Cambiar foto del grupo",exact:true}).count(),1);await frame.evaluate(()=>close());}
 else{assert.equal(await sheet.locator(".chat-settings-identity,.chat-settings-extra").count(),0);assert.match(await sheet.locator(".chat-settings-rows > .clean-field-group").first().innerText(),/Contexto/);const original=await frame.evaluate(()=>JSON.stringify(state.chats.find(c=>c.id===activeChat).messages));await sheet.getByRole("button",{name:"Pausar escena",exact:true}).click();await frame.waitForFunction(()=>!busy&&sceneLifecycleStatus(state.chats.find(c=>c.id===activeChat))==="paused");assert.equal(await frame.locator(".chat-composer").count(),0);assert.match(await frame.locator(".chat-state").innerText(),/Escena pausada/);await gear.click();await sheet.getByRole("button",{name:"Reanudar escena",exact:true}).click();await frame.waitForFunction(()=>!busy&&sceneLifecycleStatus(state.chats.find(c=>c.id===activeChat))==="active");assert.equal(await frame.locator(".chat-composer").count(),1);assert.equal(await frame.evaluate(()=>JSON.stringify(state.chats.find(c=>c.id===activeChat).messages)),original);await gear.click();await sheet.getByRole("button",{name:"Terminar escena",exact:true}).click();await frame.locator("dialog").getByRole("heading",{name:"¿Terminar esta escena?"}).waitFor({state:"visible"});await frame.locator("dialog").getByRole("button",{name:"Cancelar",exact:true}).click();assert.equal(await sheet.getByRole("button",{name:"Pausar escena",exact:true}).count(),1);await frame.evaluate(()=>close());await frame.locator(".group-chat-avatar").click();assert.equal(await frame.locator("dialog.group-photo-settings").getByRole("button",{name:"Cambiar foto de la escena",exact:true}).count(),1);await frame.evaluate(()=>close());}
}

async function checkChatSocial(frame,kind){
 if(kind==="scene"){assert.equal(await frame.locator(".chat-delivery,.chat-reactions,.chat-typing,.chat-message-foot button").count(),0);const times=await frame.locator(".chat-message-time").allTextContents();assert.ok(times.length);for(const time of times)assert.match(time,/^\d{1,2}:\d{2}(?:\s*(?:AM|PM|a\.\s*m\.|p\.\s*m\.))?$/i);const context=frame.locator(".message-context-overlay"),tiles=context.locator(".message-context-action");for(const selector of [".chat-row.mine",".chat-row:not(.mine)"]){const bubble=frame.locator(selector+" .chat-bubble").first();if(!await bubble.count())continue;await bubble.dispatchEvent("pointerdown",{pointerType:"touch",clientX:10,clientY:10});await context.waitFor({state:"visible"});await bubble.dispatchEvent("pointerup",{pointerType:"touch"});assert.deepEqual(await tiles.evaluateAll(nodes=>nodes.map(n=>n.dataset.messageAction)),["rewind","editMessage","copy"]);assert.equal(await context.locator(".message-context-reactions").count(),0);assert.equal(await context.locator(".message-context-preview .chat-bubble").count(),1);await context.dispatchEvent("click");assert.equal(await context.count(),0);}const bubble=frame.locator(".chat-row:not(.mine) .chat-bubble").first();await bubble.dispatchEvent("contextmenu");await context.waitFor({state:"visible"});await tiles.nth(1).click();await frame.locator("dialog").getByRole("heading",{name:"Editar mensaje",exact:true}).waitFor({state:"visible"});await frame.locator("dialog").getByRole("button",{name:"Cancelar",exact:true}).click();await bubble.dispatchEvent("contextmenu");await context.waitFor({state:"visible"});if(await tiles.first().isEnabled()){await tiles.first().click();await frame.locator("dialog").getByRole("heading",{name:"¿Retroceder la conversación?",exact:true}).waitFor({state:"visible"});await frame.locator("dialog").getByRole("button",{name:"Cancelar",exact:true}).click();}else await context.dispatchEvent("click");return;}
 const snapshot=await frame.evaluate(()=>{const c=state.chats.find(x=>x.id===activeChat),viewer=chatIdentity(c),peer=c.members.find(id=>id!==viewer);chatTyping={channel:c.id,id:peer};render();return {channel:c.id,viewer,peer};});
 try{const typing=frame.locator(".chat-typing");await typing.waitFor({state:"visible"});assert.equal(await typing.locator(".avatar").count(),1);assert.equal(await typing.locator(".chat-typing-dots i").count(),3);}
 finally{await frame.evaluate(()=>{chatTyping=null;render();});}
 assert.equal(await frame.locator(".chat-typing").count(),0);
 const row=frame.locator(".chat-row:not(.mine)").last();
 await row.waitFor({state:"visible"});await row.locator(".chat-message-foot button").first().click();
 const picker=frame.locator(".chat-reaction-picker");await picker.waitFor({state:"visible"});await picker.getByRole("button",{name:"❤️",exact:true}).click();
 await frame.waitForFunction(()=>!busy);assert.equal(await frame.evaluate(()=>dialog.open?status.textContent:""),"",kind+" reaction save must close its sheet");
 const chip=row.locator(".chat-reactions button[aria-pressed=true]");await chip.waitFor({state:"visible"});assert.ok((await chip.innerText()).includes("❤️"));
 await chip.click();await frame.waitForFunction(()=>!busy);assert.equal(await row.locator(".chat-reactions button[aria-pressed=true]").count(),0);
 const menuButton=row.locator(".chat-message-foot").getByRole("button",{name:"Acciones del mensaje",exact:true});await menuButton.click();const contextMenu=frame.locator(".message-context-overlay"),tiles=contextMenu.locator(".message-context-action");await contextMenu.waitFor({state:"visible"});assert.equal(await tiles.count(),9);assert.equal(await tiles.last().innerText(),"Copiar");assert.equal(await contextMenu.locator(".message-context-preview .chat-bubble").count(),1);assert.ok(await contextMenu.locator(".message-context-reactions button").count()>0,kind+" has long-press reactions");await tiles.nth(1).click();await frame.waitForFunction(()=>!busy);assert.equal(await row.locator(".message-favorite-mark").count(),1);await menuButton.click();assert.equal(await tiles.nth(1).getAttribute("aria-pressed"),"true");await tiles.nth(1).click();await frame.waitForFunction(()=>!busy);assert.equal(await row.locator(".message-favorite-mark").count(),0);await row.locator(".chat-bubble").dispatchEvent("contextmenu");await contextMenu.waitFor({state:"visible"});await contextMenu.dispatchEvent("click");assert.equal(await contextMenu.count(),0);
 const ownRow=frame.locator(".chat-row.mine").last();if(await ownRow.count()){await ownRow.locator(".chat-message-foot").getByRole("button",{name:"Acciones del mensaje",exact:true}).click();await contextMenu.waitFor({state:"visible"});assert.ok([5,6].includes(await tiles.count()),kind+" has a compact own-message menu");for(const key of ["speaker","camera","refresh"])assert.equal(await contextMenu.locator('[data-message-action="'+key+'"]').count(),0);assert.equal(await tiles.last().getAttribute("data-message-action"),"copy");assert.equal(await tiles.last().evaluate(n=>getComputedStyle(n).gridColumnStart),"3");await contextMenu.dispatchEvent("click");assert.equal(await contextMenu.count(),0);}
 assert.match(await row.locator(".chat-message-foot small").first().innerText(),/\d{1,2}:\d{2}/,kind+" shows message time");const own=frame.locator(".chat-row.mine .chat-delivery");if(await own.count())assert.ok(/Visto|Entregado/.test(await own.last().innerText()));
}
async function checkInlineVoice(frame,kind){
 const composer=frame.locator(".chat-composer"),mic=composer.locator(".chat-input-row > .icon-button").last(),row=composer.locator(".chat-voice-inline");
 await frame.evaluate(()=>{
  const original={recorder:window.MediaRecorder,media:Object.getOwnPropertyDescriptor(navigator.mediaDevices,"getUserMedia"),extract:extractSoundtrack,send:sendChatMessage};window.__voiceTest={original,stopped:0,sent:null};
  Object.defineProperty(navigator.mediaDevices,"getUserMedia",{configurable:true,value:async()=>({getTracks:()=>[{stop:()=>window.__voiceTest.stopped++}]})});
  window.MediaRecorder=class{constructor(){this.state="inactive";this.mimeType="audio/wav";}start(){this.state="recording";}stop(){this.state="inactive";this.ondataavailable?.({data:new Blob(["demo"],{type:"audio/wav"})});queueMicrotask(()=>this.onstop?.());}};
  extractSoundtrack=async()=>{const b=new ArrayBuffer(46),v=new DataView(b);for(const [offset,word] of [[0,"RIFF"],[8,"WAVE"],[12,"fmt "],[36,"data"]])for(let i=0;i<word.length;i++)v.setUint8(offset+i,word.charCodeAt(i));v.setUint32(4,38,true);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);v.setUint32(40,2,true);return "data:audio/wav;base64,"+btoa(String.fromCharCode(...new Uint8Array(b)));};
  sendChatMessage=async(...args)=>{window.__voiceTest.sent=args;return true;};
 });
 try{
  await mic.click();await row.locator(".chat-voice-time").waitFor({state:"visible"});
  assert.equal(await frame.evaluate(()=>dialog.open),false,kind+" recorder must be inline");
  assert.equal(await mic.isVisible(),false);
  await row.locator(".chat-voice-cancel").click();assert.equal(await row.count(),0);
  assert.ok(await frame.evaluate(()=>window.__voiceTest.stopped>0));
  await mic.click();await row.locator(".chat-voice-time").waitFor({state:"visible"});
  await row.locator(".chat-voice-action").click();await row.locator("audio").waitFor({state:"visible"});
  assert.equal(await row.getAttribute("data-phase"),"ready");
  await row.locator(".chat-voice-action").click();await mic.waitFor({state:"visible"});
  assert.ok(await frame.evaluate(()=>window.__voiceTest.sent?.[3]?.[0]?.startsWith("data:audio/wav;")),kind+" sends a voice note");
  assert.equal(await row.count(),0);
 }finally{await frame.evaluate(()=>{cancelChatVoice();const o=window.__voiceTest.original;window.MediaRecorder=o.recorder;if(o.media)Object.defineProperty(navigator.mediaDevices,"getUserMedia",o.media);else delete navigator.mediaDevices.getUserMedia;extractSoundtrack=o.extract;sendChatMessage=o.send;delete window.__voiceTest;});}
}

async function checkChatAttachments(frame,kind){
 const composer=frame.locator(".chat-composer"),previews=composer.locator(".chat-attachment-preview"),send=composer.locator(".chat-input-row > .icon-button").last(),files=composer.locator('input[type=file]');
 assert.equal(await files.count(),2);
 for(const input of await files.all())assert.equal(await input.isVisible(),false,kind+" native file controls must stay hidden");
 assert.equal(await previews.isVisible(),false,kind+" empty composer has no preview");
 const data=await frame.evaluate(()=>{const c=document.createElement("canvas");c.width=64;c.height=64;const ctx=c.getContext("2d");ctx.fillStyle="#b97292";ctx.fillRect(0,0,64,64);return c.toDataURL("image/png").split(",")[1];});
 await frame.evaluate(()=>{window.__originalPrepareVisual=prepareVisual;prepareVisual=async file=>{await new Promise(resolve=>window.__resumeAttachment=resolve);return window.__originalPrepareVisual(file);};});
 try{
  await files.first().setInputFiles({name:"attachment-test.png",mimeType:"image/png",buffer:Buffer.from(data,"base64")});
  const loading=previews.locator(".chat-attachment-tile.loading");
  await loading.waitFor({state:"visible"});
  assert.equal(await loading.locator("img").count(),1,kind+" preview is visible during loading");
  assert.equal(await send.isDisabled(),true,kind+" send blocked while preparing");
  assert.equal(await send.evaluate(n=>n.classList.contains("attachment-loading")),true);
  await frame.waitForFunction(()=>typeof window.__resumeAttachment==="function");
  await frame.evaluate(()=>window.__resumeAttachment());
  const ready=previews.locator(".chat-attachment-tile.ready");
  await ready.waitFor({state:"visible"});
  assert.ok(await ready.locator(".chat-attachment-status").innerText());
  assert.equal(await send.isEnabled(),true,kind+" send enabled when ready");
  await ready.locator("button").click();
  assert.equal(await previews.isVisible(),false,kind+" removed attachment hides preview");
  assert.equal(await send.evaluate(n=>n.classList.contains("has-content")),false);
 }finally{await frame.evaluate(()=>{window.__resumeAttachment?.();prepareVisual=window.__originalPrepareVisual;delete window.__resumeAttachment;delete window.__originalPrepareVisual;});}
}

async function checkComposerGrowth(field,label){
 const compact=await field.evaluate(n=>n.getBoundingClientRect().height);
 assert.ok(compact>=43&&compact<=46,label+" starts compact: "+compact);
 await field.fill("First line\nSecond line\nThird line\nFourth line");
 const grown=await field.evaluate(n=>n.getBoundingClientRect().height);
 assert.ok(grown>compact+15,label+" must expand for multiple lines");
 await field.fill("Long line of text for scrolling. ".repeat(14));
 assert.ok(await field.evaluate(n=>n.scrollHeight>n.clientHeight&&getComputedStyle(n).overflowY==="auto"),label+" must scroll at its height cap");
 await field.fill("");
 assert.ok(Math.abs(await field.evaluate(n=>n.getBoundingClientRect().height)-compact)<=1,label+" must shrink after clearing");
 return compact;
}

async function checkSharedGallery(frame){const result=await frame.evaluate(()=>{const id="demo-mira",p=state.profiles.find(p=>p.id===id);if(!p)return null;phonePhotos(id);const first=document.querySelector(".iphone-photo-library .gallery-title").textContent;accountGalleryOwner=id;phonePhotos(id);const second=document.querySelector(".iphone-photo-library .gallery-title").textContent;galleryEdit(id,null,"library",null,"camera");const input=document.querySelector(".iphone-photo-editor input[type=file]"),dest=[...document.querySelectorAll(".gallery-destination-segments button")].map(b=>b.dataset.destination),toggle=document.querySelector(".gallery-auto-toggle input");const result={same:first===second,capture:input.getAttribute("capture"),accept:input.accept,dest,privateDefault:toggle.disabled&&!toggle.checked};close();accountGalleryOwner=null;go("feed");return result;});assert.ok(result);assert.equal(result.same,true);assert.equal(result.capture,"environment");assert.equal(result.accept,"image/*");assert.deepEqual(result.dest,["private","feed","story","either","chat"]);assert.equal(result.privateDefault,true);}
async function checkGalleryNativeUI(frame){const snapshot=await frame.evaluate(()=>{const id="demo-mira",p=profile(id),previous=state.phone,albums=p.galleryAlbums;const photo="data:image/jpeg;base64,/9j/2Q==";p.galleryAlbums=[{id:"gallery-test-album",name:"Gallery test album"}];state.phone=[...previous,{id:"gallery-test-photo",author:id,kind:"gallery",image:photo,text:"Gallery test photo",share:"private",favorite:true,albumIds:["gallery-test-album"],at:Date.now()}];try{phonePhotos(id,"library");const page=document.querySelector(".gallery-native-library"),tile=page.querySelector('[data-entry-id="gallery-test-photo"]');const nav=page.querySelectorAll(".gallery-nav button").length;const cols=getComputedStyle(page.querySelector(".gallery-library-grid")).gridTemplateColumns.split(" ").length;tile.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}));const menu=!!page.querySelector(".gallery-glass-sheet");phonePhotos(id,"library",null,true);document.querySelector('[data-entry-id="gallery-test-photo"]').click();const selected=document.querySelector('[data-entry-id="gallery-test-photo"]').getAttribute("aria-pressed");phonePhotos(id,"favorites");const cover=!!document.querySelector(".gallery-cover-title .gallery-hero-media");galleryDetail(id,"gallery-test-photo");const viewer=!!document.querySelector(".gallery-immersive-viewer .gallery-viewer-toolbar"),blur=!!document.querySelector(".gallery-viewer-backdrop");return {nav,cols,menu,selected,cover,viewer,blur};}finally{state.phone=previous;p.galleryAlbums=albums;exitPhone();go("feed");}});assert.deepEqual(snapshot,{nav:5,cols:3,menu:true,selected:"true",cover:true,viewer:true,blur:true});}

async function checkCompactAutonomy(frame){
 const result=await frame.evaluate(async()=>{const items=Array.from({length:25},(_,i)=>({id:"c"+i,name:"Participant "+i,kind:i%2?"dm":"group"})),selected=new Set(["c24"]),d=compactAutonomyPicker("Allowed conversations",items,selected);document.body.append(d);d.open=true;await new Promise(r=>setTimeout(r,30));const initial=d.querySelectorAll(".compact-autonomy-list input").length,search=d.querySelector('input[type="search"]');search.value="Participant 24";search.dispatchEvent(new Event("input"));const found=d.querySelector(".compact-autonomy-list label")?.textContent,checked=d.querySelector(".compact-autonomy-list input")?.checked;d.querySelector(".compact-autonomy-list input").click();const retained=selected.has("c24");d.remove();const photo=nativePhotoPanel(),voice=voiceAutonomyPanel();return {initial,found,checked,retained,photoForms:photo.querySelectorAll(".photo-character-form:not([hidden])").length,voicePickers:voice.querySelectorAll(".compact-autonomy-picker").length,allLabels:autoTextKinds.every(k=>autonomyActionLabels[k]),named:state.chats.filter(c=>c.kind==="dm").every(c=>autonomyConversationName(c)!=="DM")};});assert.equal(result.initial,6);assert.equal(result.found,"Participant 24");assert.equal(result.checked,true);assert.equal(result.retained,false);assert.ok(result.photoForms<=1);assert.equal(result.voicePickers,2);assert.equal(result.allLabels,true);assert.equal(result.named,true);
}
async function checkManageProfiles(frame){
 await frame.evaluate(()=>{go("settings");identitySettingsExpanded=true;render();});
 const panel=frame.locator(".identity-settings-panel"),toolbar=panel.locator(".identity-settings-toolbar");
 await toolbar.waitFor({state:"visible"});
 assert.equal(await toolbar.locator("button").count(),1);assert.equal(await panel.getByRole("button",{name:"Importar Kindroids",exact:true}).count(),1);
 assert.equal(await panel.locator('[data-account-kind="personal"]').count(),1);assert.equal(await panel.locator('[data-account-kind="professional"]').count(),1);
 const alignment=await panel.locator("summary").evaluate(n=>({size:n.querySelector(".disclosure-icon").getBoundingClientRect().width,rotation:getComputedStyle(n.querySelector(".disclosure-icon")).transform}));assert.equal(alignment.size,34);assert.equal(alignment.rotation,"none");
 await toolbar.locator("input").fill("mira");await frame.waitForFunction(()=>document.querySelectorAll(".identity-settings-panel .identity-account-select").length===1);assert.equal(await panel.locator(".identity-account-select").count(),1);
 await toolbar.locator("button").click();
 const editor=frame.locator("dialog.profile-edit-shell .profile-edit-body");await editor.waitFor({state:"visible"});
 const check=await frame.evaluate(()=>{const body=document.querySelector(".profile-edit-body"),sels=[...body.querySelectorAll("select")],type=sels.find(n=>[...n.options].some(o=>o.value==="npc")),kind=sels.find(n=>[...n.options].some(o=>o.value==="professional"));type.value="npc";type.dispatchEvent(new Event("change"));const connection=body.querySelector(".profile-edit-connection"),visible=!connection.hidden,options=connection.querySelector("select").options.length;kind.value="professional";kind.dispatchEvent(new Event("change"));return {visible,options,manual:connection.hidden&&type.value==="npc"};});assert.equal(check.visible,true);assert.ok(check.options>=3);assert.equal(check.manual,true);
 await frame.evaluate(()=>{close();identitySettingsQuery="";go("feed");});
}
async function checkGeneralSettingsCleanup(frame){
 await frame.evaluate(()=>{if(dialog.open)close();go("settings");});
 const root=frame.locator("#view .settings-stack");
 await root.getByRole("button",{name:/^(Mundo|World)$/}).click();
 assert.equal(await frame.evaluate(()=>tab),"world");
 assert.equal(await frame.locator(".app-header").isVisible(),false,"World must not display the feed Create button");
 assert.equal(await frame.locator("#view .world-map").isVisible(),true);
 await frame.locator("#view>.section-header button").first().click();
 assert.equal(await frame.evaluate(()=>tab),"settings","World back must return to Settings");
 assert.equal(await root.getByRole("button",{name:/Copia privada|Private backup|Nombre del universo|Universe name/}).count(),0);
 await root.getByRole("button",{name:/^(Almacenamiento|Storage management)$/}).click();
 assert.equal(await frame.locator("dialog .storage-export-panel").count(),1);
 assert.equal(await frame.locator("dialog .storage-export-panel button").count(),1);
 await frame.evaluate(()=>{close();go("feed");});
}
async function checkIdentitySettings(frame,page,out,width){
 await frame.evaluate(()=>openProfile("demo-mira"));
 await frame.locator(".profile-secondary").getByRole("button",{name:"Cambiar identidad",exact:true}).click();
 const panel=frame.locator(".identity-settings-panel");
 await panel.waitFor({state:"visible"});
 assert.equal(await frame.evaluate(()=>tab),"settings");
 assert.equal(await frame.evaluate(()=>dialog.open),false,"Identity selection should be a settings page, not a modal");
 assert.equal(await panel.evaluate(n=>n.open),true);
 assert.equal(await panel.locator('[aria-pressed=true]').getAttribute("data-identity-id"),"demo-mira");
 assert.ok(await panel.locator(".identity-drag-handle").count()>0);await panel.locator('.identity-account-card[data-account-id="demo-mira"] .identity-account-options').click();assert.equal(await frame.locator("dialog.account-options-shell .menu-row").count(),2);await frame.locator("dialog.account-options-shell .menu-row").first().click();assert.equal(await frame.locator(".iphone-photo-library").count(),1);await frame.locator(".iphone-photo-library .gallery-header button").first().click();await panel.locator('input[type=search]').fill("jules");
 assert.equal(await panel.locator(".identity-account-select").count(),1);
 await panel.locator(".identity-account-select").click();
 assert.equal(await frame.evaluate(()=>currentViewer()),"demo-jules");
 assert.equal(await panel.locator('[aria-pressed=true]').getAttribute("data-identity-id"),"demo-jules");
 await panel.locator('input[type=search]').fill("");
 if(width===390)await page.screenshot({path:path.join(out,"390-identity-settings.png")});
 await panel.locator('[data-identity-id="demo-mira"]').click();
 await frame.locator("#view>.section-header button").first().click();
 assert.equal(await frame.evaluate(()=>tab),"me");
 assert.equal(await frame.evaluate(()=>currentViewer()),"demo-mira");
 await frame.evaluate(()=>go("feed"));
}

async function checkHighlightEditor(frame,page,out,width){
 await frame.evaluate(()=>openProfile("demo-mira"));
 await frame.evaluate(()=>{const p=profile("demo-mira");highlightEdit(p,p.highlights[0]);});
 const sheet=frame.locator("dialog.highlight-editor-shell"),tiles=sheet.locator(".highlight-story-tile");
 await sheet.waitFor({state:"visible"});
 assert.equal(await tiles.count(),2,"Own active and expired stories are available");
 assert.equal(await sheet.locator('input[type=checkbox]').count(),0,"Use tiles rather than switches");
 assert.equal(await tiles.locator("img").count(),2,"Shared post and direct photo have thumbnails");
 await frame.waitForFunction(()=>[...document.querySelectorAll(".highlight-story-tile img")].every(n=>n.dataset.mediaState==="ready"));
 assert.equal(await sheet.locator(".highlight-story-tile[aria-pressed=true]").count(),2);
 assert.equal(await sheet.locator(".highlight-story-grid").evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(" ").length),3);
 const tile=tiles.first();await tile.click();assert.equal(await tile.getAttribute("aria-pressed"),"false");
 await tile.click();assert.equal(await tile.getAttribute("aria-pressed"),"true");
 const footer=sheet.locator(".highlight-editor-footer"),before=await footer.boundingBox();
 await sheet.locator(".highlight-editor-body").evaluate(n=>n.scrollTop=n.scrollHeight);
 assert.deepEqual(await footer.boundingBox(),before,"Save stays fixed while scrolling stories");
 if(width===390)await page.screenshot({path:path.join(out,"390-highlight-editor.png")});
 await sheet.locator(".clean-sheet-header .icon-button").click();
 await frame.evaluate(()=>highlightEdit(profile("demo-mira")));
 const create=frame.locator("dialog.highlight-create-shell"),createTiles=create.locator(".highlight-story-tile"),save=create.locator(".highlight-editor-footer .clean-primary");
 await create.waitFor({state:"visible"});
 assert.equal(await create.locator(".highlight-cover-row,.highlight-position,.highlight-delete").count(),0,"New highlights have no cover or ordering controls");
 assert.equal(await createTiles.count(),2);
 assert.equal(await create.locator('.highlight-story-tile[aria-pressed=true]').count(),0);
 assert.equal(await save.isEnabled(),false);
 await create.locator(".highlight-editor-body > input").fill("New highlight test");
 assert.equal(await save.isEnabled(),false,"Title alone cannot create an empty highlight");
 await createTiles.first().click();
 assert.equal(await save.isEnabled(),true);
 if(width===390)await page.screenshot({path:path.join(out,"390-highlight-create.png")});
 await create.locator(".clean-sheet-header .icon-button").click();
 await frame.evaluate(()=>go("feed"));
}

async function checkOwnStoryAndHashtags(frame){
 await frame.evaluate(()=>go("feed"));
 const snapshot=await frame.evaluate(()=>{
  const id=currentViewer(),own=state.stories.filter(x=>x.author===id),times=own.map(x=>x.at);
  try{
   const active=document.querySelector("#view>.stories .own-story-entry .story-ring");
   const activeColor=active&&getComputedStyle(active).borderTopColor,activeCount=document.querySelectorAll("#view>.stories .own-story-entry").length;
   own.forEach(x=>x.at=Date.now()-2*DAY);render();
   const inactive=document.querySelector("#view>.stories .story-ring.own-story");
   return {activeColor,activeCount,emptyColor:inactive&&getComputedStyle(inactive).borderTopColor,plus:!!inactive?.querySelector(".story-plus")};
  }finally{own.forEach((x,i)=>x.at=times[i]);render();}
 });
 assert.equal(snapshot.activeCount,1,"Own active story appears once");
 assert.ok(snapshot.activeColor&&snapshot.activeColor!=="rgba(0, 0, 0, 0)","Active story has a ring");
 assert.equal(snapshot.emptyColor,"rgba(0, 0, 0, 0)","No ring for expired own stories");
 assert.equal(snapshot.plus,true,"Keep add-story badge");
 const hash=frame.locator(".post-caption .social-hashtag").first();
 assert.ok(await hash.isVisible(),"Hashtags render inline");
 assert.ok(await hash.evaluate(n=>{const probe=document.createElement("span");probe.style.color="var(--chosen-accent)";document.body.append(probe);const same=getComputedStyle(n).color===getComputedStyle(probe).color;probe.remove();return same;}),"Hashtags follow the chosen accent");
 await hash.click();
 assert.equal(await frame.evaluate(()=>tab),"profiles","Hashtag opens search");
 assert.ok((await frame.locator(".search-input input").inputValue()).startsWith("#"));
 await frame.evaluate(()=>go("feed"));
}

async function checkStoryPhotoFullscreen(frame){
 async function check(label){
  await frame.locator(".story-media > img").waitFor({state:"visible"});
  await frame.waitForFunction(()=>!busy&&document.querySelector(".story-media > img")?.naturalWidth>0);
  const result=await frame.evaluate(()=>{
   const body=document.body,hadMini=body.classList.contains("has-mini-player"),out=[];
   try{for(const mini of [false,true]){
    body.classList.toggle("has-mini-player",mini);
    const image=document.querySelector(".story-media > img"),stage=document.querySelector(".story-stage"),viewer=document.querySelector(".story-viewer"),footer=document.querySelector(".story-footer"),rect=n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
    out.push({mini,image:rect(image),stage:rect(stage),viewer:rect(viewer),footer:rect(footer),viewport:[0,0,innerWidth,innerHeight],fit:getComputedStyle(image).objectFit,rounded:getComputedStyle(stage).borderRadius,footerPosition:getComputedStyle(footer).position});
   }}finally{body.classList.toggle("has-mini-player",hadMini);}
   return out;
  });
  for(const r of result){
   for(const key of ["image","stage","viewer"])assert.ok(r[key].every((v,i)=>Math.abs(v-r.viewport[i])<=1),label+" "+key+" must fill mobile viewport (mini-player="+r.mini+"): "+JSON.stringify(r));
   assert.equal(r.fit,"cover",label);assert.equal(r.rounded,"0px",label);assert.equal(r.footerPosition,"absolute",label);
   assert.ok(r.footer[1]>=0&&r.footer[1]+r.footer[3]<=r.viewport[3]+1,label+" controls must overlay the image");
  }
 }
 await frame.evaluate(()=>go("feed"));
 await frame.locator(".story-bubble").nth(1).click();
 await check("Normal story photo");
 await frame.locator(".story-top button[aria-label='Cerrar']").click();
 await frame.evaluate(()=>openProfile("demo-mira"));
 await frame.locator(".highlight-button").first().click();
 await check("Highlighted story photo");
 await frame.locator(".story-top button[aria-label='Cerrar']").click();
 await frame.evaluate(()=>go("feed"));
}

async function checkVisualPolish(frame,page,out,label){
 await frame.evaluate(()=>go("feed"));
 assert.equal(await frame.locator("#refresh").isVisible(),false);
 const styles=await frame.evaluate(()=>[".brand","#desktop-rail .echo-rail-wordmark"].map(q=>{const c=getComputedStyle(document.querySelector(q));return [c.fontFamily,c.fontWeight,c.fontSize,c.letterSpacing];}));
 assert.deepEqual(styles[0],styles[1],"Both Echo wordmarks must match");
 await frame.evaluate(()=>go("profiles"));
 assert.equal(await frame.locator("#view .section-header button").count(),1,"Search must not expose a settings button");
 await frame.evaluate(()=>socialComposer("post","demo-mira"));
 assert.equal(await frame.locator(".publish-native-file").isVisible(),false);
 assert.equal(await frame.locator(".publish-upload").isVisible(),true);
 const switches=frame.locator(".publish-toggle input[type=checkbox]");assert.equal(await switches.count(),3);
 assert.equal(await switches.nth(1).isChecked(),true);assert.equal(await switches.nth(1).evaluate(n=>getComputedStyle(n).appearance),"none");
 await switches.nth(1).click();assert.equal(await switches.nth(1).isChecked(),false);
 await frame.evaluate(()=>{window.__worldPlacesFixture=state.places;state.places=[{id:"test-world-location-1",name:"Estudio Écho",x:40,y:40},{id:"test-world-location-2",name:"The Hollow",x:60,y:60}];close();socialComposer("post","demo-mira");});
 try{
  const loc=frame.locator("details.publish-card").filter({has:frame.locator(".world-location-picker")});
  await loc.locator("summary").click();
  const input=loc.locator(".world-location-input");
  assert.equal(await loc.locator(".world-location-result").count(),2);
  await input.fill("echo");assert.equal(await loc.locator(".world-location-result").count(),1);
  await loc.locator(".world-location-result").click();
  assert.equal(await input.inputValue(),"Estudio Écho");
  assert.equal(await loc.locator(".disclosure-value").textContent(),"Estudio Écho");
  assert.equal(await loc.locator(".world-location-result").getAttribute("aria-pressed"),"true");
  await input.fill("Manual location");assert.equal(await loc.locator(".world-location-result").count(),0);
  assert.equal(await loc.locator(".disclosure-value").textContent(),"Manual location");
  await loc.locator(".world-location-clear").click();assert.equal(await input.inputValue(),"");
 }finally{await frame.evaluate(()=>{state.places=window.__worldPlacesFixture;delete window.__worldPlacesFixture;close();socialComposer("post","demo-mira");});}

 await frame.locator(".publish-ai summary").click();assert.equal(await frame.locator(".publish-ai textarea").isVisible(),true);assert.equal(await frame.locator(".publish-ai textarea").evaluate(n=>getComputedStyle(n).resize),"none");assert.equal(await frame.locator(".publish-caption").evaluate(n=>getComputedStyle(n).resize),"none");assert.equal(await frame.locator('[data-account-picker="People pictured (optional)"]').count(),0);
 await frame.evaluate(()=>{close();socialComposer("story","demo-mira");});
 await frame.locator(".publish-ai summary").click();assert.equal(await frame.locator(".publish-ai textarea").evaluate(n=>getComputedStyle(n).resize),"none");assert.equal(await frame.locator(".publish-caption").evaluate(n=>getComputedStyle(n).resize),"none");assert.equal(await frame.locator('[data-account-picker="People pictured (optional)"]').count(),0);assert.equal(await frame.locator('[data-account-picker="Mention accounts"]').count(),1);
 const audience=frame.locator(".publish-audience");
 assert.equal(await audience.locator("button").count(),2);
 await audience.locator("button").nth(1).click();assert.equal(await audience.locator("button").nth(1).getAttribute("aria-pressed"),"true");
 assert.ok(await audience.evaluate(n=>n.scrollWidth<=n.clientWidth+1),"Audience options overflow");
 await page.screenshot({path:path.join(out,label+"-compact-story-composer.png")});
 await frame.evaluate(()=>{close();go("settings");});
 const stack=frame.locator(".settings-stack");
 assert.equal(await stack.getByRole("button",{name:"Administrar perfiles",exact:true}).count(),0);assert.equal(await stack.locator(".identity-settings-panel").count(),1);assert.equal(await stack.locator(".profile-settings-identity").count(),0);assert.equal(await stack.getByRole("button",{name:"Editar perfil",exact:true}).count(),0);assert.equal(await stack.getByRole("button",{name:"Relaciones",exact:true}).count(),0);
 assert.equal(await stack.getByRole("button",{name:"Autonomía",exact:true}).count(),0,"Autonomy belongs in More settings");
 assert.equal(await stack.getByRole("button",{name:"Mejores amigos",exact:true}).count(),1);
 assert.equal(await stack.getByRole("button",{name:"Nombre del universo",exact:true}).count(),0);assert.equal(await stack.getByRole("button",{name:"Conexiones con Kindroid",exact:true}).count(),0);
 await stack.getByRole("button",{name:"Más ajustes",exact:true}).click();
 const advanced=frame.locator("dialog .advanced-settings-menu");
 assert.ok(await advanced.isVisible());
 assert.equal(await advanced.locator(":scope > button").count(),4,"Only advanced generation settings");
 assert.equal(await advanced.getByRole("button",{name:"Mejores amigos",exact:true}).count(),0);
 await advanced.getByRole("button",{name:"Autonomía",exact:true}).click();
 const panel=frame.locator("dialog.settings-side-shell .settings-page-body");
 assert.ok(await panel.isVisible());assert.ok(await panel.locator("details.embedded-disclosure").count()>=3);
 assert.equal(await panel.locator("input[type=checkbox]").first().evaluate(n=>getComputedStyle(n).appearance),"none");
 await panel.locator("details.embedded-disclosure summary").first().click();assert.equal(await panel.locator("details.embedded-disclosure").first().getAttribute("open"),"");
 await page.screenshot({path:path.join(out,label+"-refined-settings.png")});
 await frame.locator("dialog .section-header button").first().click();
 assert.ok(await advanced.isVisible(),"Back from autonomy returns to More settings");
 await frame.locator("dialog .section-header button").first().click();
 assert.equal(await frame.evaluate(()=>dialog.open),false,"Back from More settings returns to main settings");
 await frame.evaluate(()=>openProfile("demo-mira"));
 await frame.locator(".profile-header").getByRole("button",{name:"Ajustes",exact:true}).click();
 assert.equal(await frame.evaluate(()=>tab),"settings");
 assert.equal(await frame.evaluate(()=>dialog.open),false,"Profile gear opens the one main settings screen");
 assert.equal(await stack.getByRole("button",{name:"Mejores amigos",exact:true}).count(),1);
 await frame.locator("#view>.section-header button").first().click();
 assert.equal(await frame.evaluate(()=>tab),"me");
 await frame.evaluate(()=>{close();go("feed");});
 await frame.evaluate(()=>{close();go("messages");});
 await frame.getByRole("button",{name:"Opciones de bandeja",exact:true}).click();
 const menu=frame.locator("dialog.inbox-options-shell");assert.ok(await menu.isVisible());assert.equal(await menu.locator(".inbox-option-rows button").count(),2);
 await menu.getByRole("button",{name:"Cambiar identidad",exact:true}).click();assert.ok(await menu.locator(".inbox-identity-row").count()>=3);
 await menu.locator(".inbox-identity-row").first().click();assert.equal(await menu.isVisible(),false);
 await frame.evaluate(()=>go("feed"));
 console.log("PASS visual polish "+label);
}

async function checkTouchPerformanceGuards(frame){
 const result=await frame.evaluate(()=>{const old=lastInteractionAt;const first=Date.now();try{activeTouchPointers.clear();lastInteractionAt=first-1000;const idle=!interactionActive(first);window.dispatchEvent(new PointerEvent("pointerdown",{pointerType:"touch",pointerId:42}));const holding=interactionActive(first+5000);window.dispatchEvent(new PointerEvent("pointercancel",{pointerType:"touch",pointerId:42}));const settling=interactionActive(Date.now());const released=!interactionActive(Date.now()+1000);const img=el("img");observedMedia.add(img);pruneDetachedMedia();return {idle,holding,settling,released,pruned:!observedMedia.has(img)};}finally{activeTouchPointers.clear();lastInteractionAt=old;}});
 assert.deepEqual(result,{idle:true,holding:true,settling:true,released:true,pruned:true});
}
async function checkPostDoubleLike(frame){
 await frame.evaluate(async()=>{if(dialog.open)close();storyViewer="demo-mira";go("feed");const p=state.posts.find(p=>p.id==="demo-p1");window.__likeFixture=[...p.likes];if(p.likes.includes(currentViewer()))await change(s=>{const x=s.posts.find(p=>p.id==="demo-p1");x.likes=x.likes.filter(id=>id!==currentViewer());});});
 const post=frame.locator('[data-post-id="demo-p1"]'),media=post.locator(".photo-frame img").first();
 const first=await media.evaluate(img=>{img.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));const burst=img.parentElement.querySelector(".post-like-burst");return !!burst&&getComputedStyle(burst.querySelector(".glyph")).fill===getComputedStyle(burst).color;});assert.equal(first,true);
 await frame.waitForFunction(()=>!busy&&state.posts.find(p=>p.id==="demo-p1").likes.includes("demo-mira"));assert.equal(await post.locator(".post-actions [aria-pressed=true]").first().count(),1);
 await media.evaluate(img=>{img.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));});assert.equal(await frame.evaluate(()=>state.posts.find(p=>p.id==="demo-p1").likes.filter(x=>x==="demo-mira").length),1);
 await frame.evaluate(async()=>{await change(s=>{s.posts.find(p=>p.id==="demo-p1").likes=[];});});
 await media.evaluate(img=>{for(let i=0;i<2;i++)for(const type of ["pointerdown","pointerup"])img.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:"touch",pointerId:1,isPrimary:true,clientX:40,clientY:40}));});
 await frame.waitForFunction(()=>!busy&&state.posts.find(p=>p.id==="demo-p1").likes.includes("demo-mira"));
 await frame.evaluate(async()=>{await change(s=>{s.posts.find(p=>p.id==="demo-p1").likes=window.__likeFixture;});delete window.__likeFixture;});
}
async function checkPostAgeStamp(frame){const result=await frame.evaluate(()=>{const now=Date.UTC(2026,11,9),minute=60000;return {es:[0,5,60,1439,1440,2880,10079,10080,20160,525600,-5].map(m=>postAgeStamp(now-m*minute,now,"es")),en:postAgeStamp(now-10080*minute,now,"en"),rendered:[...document.querySelectorAll(".post-date")].map(n=>n.textContent)};});assert.deepEqual(result.es,["AHORA","5 MIN","1 H","23 H","1 D","2 D","6 D","1 SEM","2 SEM","52 SEM","AHORA"]);assert.equal(result.en,"1 W");assert.ok(result.rendered.length>0);assert.ok(result.rendered.every(x=>/^(?:AHORA|NOW|\d+ (?:MIN|H|D|SEM|W))$/.test(x)));}
async function checkInlineFormatting(frame){
 const result=await frame.evaluate(()=>{
  const sample="**MOUTHFUL OF GLASS.**\n*quiet* ***both*** #PrettyViolence **#Music** <img src=x> unmatched *";
  const p=appendFormatted(el("p"),sample,true),chat=el("p");richMessage(chat,"*narration* **dialogue** ***both***");
  const input=el("textarea");input.maxLength=100;input.value="hello";const controls=inlineFormatControls(input);input.setSelectionRange(0,5);controls.querySelector("button").click();
  return {text:p.textContent,bold:p.querySelector("strong").textContent,italic:p.querySelector("em").textContent,both:p.querySelector("strong em").textContent,hashtags:p.querySelectorAll(".social-hashtag").length,safe:p.querySelectorAll("img").length,chat:chat.textContent,chatBold:chat.querySelector("strong").textContent,chatItalic:chat.querySelector("em").textContent,edited:input.value};
 });
 assert.equal(result.bold,"MOUTHFUL OF GLASS.");assert.equal(result.italic,"quiet");assert.equal(result.both,"both");assert.equal(result.hashtags,2);assert.equal(result.safe,0);assert.ok(result.text.includes("<img src=x> unmatched *"));assert.ok(!result.text.includes("**"));assert.equal(result.chat,"narration dialogue both");assert.equal(result.chatBold,"dialogue");assert.equal(result.chatItalic,"narration");assert.equal(result.edited,"**hello**");
}
async function checkPostCommentThreads(frame){await frame.evaluate(()=>{if(dialog.open)close();storyViewer="demo-mira";go("feed");});const post=frame.locator('[data-post-id="demo-p1"]'),sheet=frame.locator("dialog.post-comments-sheet");const before=await frame.evaluate(()=>structuredClone(state.posts.find(p=>p.id==="demo-p1")));assert.equal(await post.locator(".comment").count(),0);await post.getByRole("button",{name:"Comentar",exact:true}).click();await sheet.waitFor({state:"visible"});const original=sheet.locator('[data-comment-id="demo-comment"]');await original.getByRole("button",{name:"Responder",exact:true}).click();const input=sheet.locator(".post-comment-form textarea");await input.fill("Thanks for listening!");await sheet.getByRole("button",{name:"Publicar",exact:true}).click();await frame.waitForFunction(()=>!busy&&dialog.classList.contains("post-comments-sheet")&&dialog.open&&state.posts.find(p=>p.id==="demo-p1").comments.some(c=>c.replyTo==="demo-comment"));const reply=sheet.locator(".post-thread-row.is-reply").first();assert.match(await reply.innerText(),/Thanks for listening/);await original.getByRole("button",{name:"Me gusta del comentario",exact:true}).click();await frame.waitForFunction(()=>!busy&&dialog.open&&state.posts.find(p=>p.id==="demo-p1").comments.find(c=>c.id==="demo-comment").likes?.includes("demo-mira"));await original.getByRole("button",{name:"Opciones del comentario",exact:true}).click();await original.getByRole("button",{name:"Editar comentario",exact:true}).click();await input.fill("Edited by owner");await sheet.getByRole("button",{name:"Guardar",exact:true}).click();await frame.waitForFunction(()=>!busy&&dialog.open&&state.posts.find(p=>p.id==="demo-p1").comments.find(c=>c.id==="demo-comment").text==="Edited by owner");await original.getByRole("button",{name:"Opciones del comentario",exact:true}).click();await original.getByRole("button",{name:"Eliminar comentario",exact:true}).click();await frame.locator("dialog").getByRole("button",{name:"Eliminar comentario",exact:true}).click();await frame.waitForFunction(()=>!busy&&dialog.open&&!state.posts.find(p=>p.id==="demo-p1").comments.some(c=>c.id==="demo-comment"));assert.equal(await sheet.locator(".post-thread-row.is-reply").count(),0);await sheet.locator(".post-community-panel summary").click();await sheet.getByRole("button",{name:"Generar comentarios con IA",exact:true}).click();await frame.waitForFunction(()=>!busy&&dialog.open&&state.posts.find(p=>p.id==="demo-p1").comments.some(c=>c.guestHandle==="demo_fan_a"));const avatars=sheet.locator(".community-comment-avatar");assert.ok(await avatars.count()>=3&&await avatars.count()<=6);assert.equal(await avatars.first().locator("path").getAttribute("d"),await frame.evaluate(()=>iconPaths.user));await frame.evaluate(async before=>{close();await change(s=>{s.posts[s.posts.findIndex(p=>p.id===before.id)]=before;});go("feed");},before);}
async function checkPostActions(frame){
 await frame.evaluate(()=>{if(dialog.open)close();storyViewer="demo-mira";go("feed");});
 const post=frame.locator('[data-post-id="demo-p1"]'),options=()=>post.getByRole("button",{name:"Opciones de publicación",exact:true}).click(),sheet=frame.locator("dialog");
 const before=await frame.evaluate(()=>structuredClone(state.posts.find(p=>p.id==="demo-p1")));
 await options();assert.equal(await sheet.locator(".post-option-rows .menu-row").count(),6);assert.equal(await sheet.locator(".post-figures-button").count(),0);await sheet.getByRole("button",{name:"Copiar enlace",exact:true}).click();await sheet.locator("input[readonly]").waitFor({state:"visible"});assert.equal(await sheet.locator("input[readonly]").inputValue(),"echo://post/demo-p1");await frame.evaluate(()=>{close();searchQuery="echo://post/demo-p1";go("profiles");});assert.equal(await frame.locator(".search-results .search-result").count(),1);await frame.locator(".search-results .search-result").click();assert.equal(await frame.locator(".publication-page-list [data-post-id=demo-p1]").count(),1);await frame.evaluate(()=>go("feed"));
 await post.getByRole("button",{name:"Cifras de la publicación",exact:true}).click();await sheet.locator(".post-figures-sheet,.post-figures-explanation").first().waitFor({state:"visible"});const fields=sheet.locator(".post-figure-field input");await fields.nth(0).fill("23");await fields.nth(1).fill("8");await sheet.getByRole("button",{name:"Guardar",exact:true}).click();await frame.waitForFunction(()=>!busy&&!dialog.open);assert.deepEqual(await frame.evaluate(()=>postDisplayCounts(state.posts.find(p=>p.id==="demo-p1"))),{likes:before.likes.length+23,comments:before.comments.length+8});assert.equal(await frame.evaluate(()=>state.posts.find(p=>p.id==="demo-p1").comments.length),before.comments.length);
 await options();await sheet.getByRole("button",{name:"Editar publicación",exact:true}).click();await sheet.locator("textarea").first().fill("Updated caption #art");await sheet.getByRole("button",{name:"Guardar",exact:true}).click();await frame.waitForFunction(()=>!busy&&!dialog.open);assert.equal(await frame.evaluate(()=>state.posts.find(p=>p.id==="demo-p1").text),"Updated caption #art");
 await options();await sheet.getByRole("button",{name:"Fijar en el perfil",exact:true}).click();await frame.waitForFunction(()=>!busy&&!dialog.open);await frame.evaluate(()=>openProfile("demo-mira"));assert.equal(await frame.locator(".profile-grid .grid-pinned-post").count(),1);assert.equal(await frame.locator(".profile-grid-tile").first().getAttribute("data-post-id"),"demo-p1");await frame.evaluate(()=>go("feed"));await options();await sheet.getByRole("button",{name:"Desfijar del perfil",exact:true}).click();await frame.waitForFunction(()=>!busy&&!dialog.open);
 await options();await sheet.getByRole("button",{name:"Desactivar comentarios",exact:true}).click();await frame.waitForFunction(()=>!busy&&!dialog.open);assert.equal(await post.getByRole("button",{name:"Escribir comentario",exact:true}).count(),0);await options();await sheet.getByRole("button",{name:"Activar comentarios",exact:true}).click();await frame.waitForFunction(()=>!busy&&!dialog.open);await options();await sheet.getByRole("button",{name:"Eliminar publicación",exact:true}).click();await sheet.getByRole("heading",{name:"¿Eliminar esta publicación?",exact:true}).waitFor({state:"visible"});await sheet.getByRole("button",{name:"Cancelar",exact:true}).click();await frame.evaluate(()=>close());await frame.evaluate(async before=>{await change(s=>{const i=s.posts.findIndex(p=>p.id===before.id);s.posts[i]=before;});go("feed");},before);
}
async function checkPublicationCarousel(frame,page,out,label){
 await frame.evaluate(async()=>{if(dialog.open)close();const fixture=state.posts.find(p=>p.id==="demo-p1");window.__carouselFixture={images:fixture.images,tags:fixture.tags};const pics=[];for(const [w,h] of [[320,400],[480,270],[270,480],[320,320]]){const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d");ctx.fillStyle="#a34278";ctx.fillRect(0,0,w,h);const blob=await new Promise(r=>canvas.toBlob(r,"image/jpeg"));pics.push(await prepareImage(new File([blob],"test.jpg",{type:"image/jpeg"})));}fixture.images=pics;fixture.tags=["demo-jules"];go("feed");});
 const media=frame.locator('[data-post-id="demo-p1"] .echo-post-frame'),resize=media.locator(".photo-resize"),tag=media.locator(".photo-tagged");
 const measure=async(expected,mode)=>{await frame.waitForFunction(({expected,mode})=>{const f=document.querySelector('[data-post-id="demo-p1"] .echo-post-frame'),img=f?.querySelector("img");if(!img||img.dataset.mediaState!=="ready")return false;const b=f.getBoundingClientRect(),p=img.getBoundingClientRect();return Math.abs(b.width/b.height-expected)<.015&&Math.abs(p.width-b.width)<1.5&&Math.abs(p.height-b.height)<1.5&&getComputedStyle(img).objectFit===mode;},{expected,mode});};
 await measure(.8,"cover");assert.equal(await resize.isVisible(),false);assert.equal(await tag.isVisible(),true);
 for(const [index,ratio] of [[1,480/270],[2,270/480],[3,1]]){await media.locator(".photo-next").click();await measure(.8,"cover");await resize.waitFor({state:"visible"});await resize.click();await measure(ratio,"contain");const boxes=await media.evaluate(f=>{const b=f.getBoundingClientRect(),l=f.querySelector(".photo-tagged").getBoundingClientRect(),r=f.querySelector(".photo-resize").getBoundingClientRect();return {left:l.left-b.left,right:b.right-r.right,lowerLeft:b.bottom-l.bottom,lowerRight:b.bottom-r.bottom};});assert.ok(Object.values(boxes).every(x=>x>=0&&x<=15),JSON.stringify(boxes));if(index===2)await page.screenshot({path:path.join(out,label+"-native-portrait.png")});await resize.click();await measure(.8,"cover");}
 assert.equal(await media.locator(".photo-next").isVisible(),false);
 await media.locator(".carousel-dot").first().click();await measure(.8,"cover");assert.equal(await resize.isVisible(),false);
 await tag.click();const inlineTag=media.locator(".photo-inline-tag").first();await inlineTag.waitFor({state:"visible"});assert.equal(await inlineTag.textContent(),"@julesrowan");assert.equal(await tag.getAttribute("aria-expanded"),"true");assert.equal(await frame.evaluate(()=>dialog.open),false,"Photo tags stay on the image");await tag.click();assert.equal(await inlineTag.isVisible(),false);await frame.evaluate(()=>{close();const fixture=state.posts.find(p=>p.id==="demo-p1");fixture.images=window.__carouselFixture.images;if(window.__carouselFixture.tags===undefined)delete fixture.tags;else fixture.tags=window.__carouselFixture.tags;delete window.__carouselFixture;go("feed");});
 await frame.evaluate(()=>{const fixture=state.posts.find(p=>p.id==="demo-p1");window.__savedHeaderFixture=fixture.savedBy;fixture.savedBy=[currentViewer()];go("saved");});
 try{
  await frame.locator("#view .saved-post-grid .profile-grid-tile").first().click();
  const header=frame.locator("#view .publication-page-header");
  await header.waitFor({state:"visible"});
  assert.match(await header.locator("strong").textContent(),/^(Saved posts|Guardados)$/i);
  const positions=await header.evaluate(h=>{const b=h.querySelector("button").getBoundingClientRect(),title=h.querySelector("strong").getBoundingClientRect(),sub=h.querySelector("small").getBoundingClientRect();return {gap:title.left-b.right,aligned:Math.abs(title.left-sub.left),justify:getComputedStyle(h).justifyContent};});
  assert.ok(positions.gap>=-1&&positions.gap<=12&&positions.aligned<=1&&positions.justify==="flex-start","Saved publication heading must sit beside the back button: "+JSON.stringify(positions));
 }finally{await frame.evaluate(()=>{const fixture=state.posts.find(p=>p.id==="demo-p1");if(window.__savedHeaderFixture===undefined)delete fixture.savedBy;else fixture.savedBy=window.__savedHeaderFixture;delete window.__savedHeaderFixture;go("feed");});}
 console.log("PASS publication aspect ratios "+label);
}

(async()=>{const file=path.join(__dirname,"preview-dist/index.html"),server=http.createServer((req,res)=>{res.setHeader("Content-Type","text/html; charset=utf-8");res.end(fs.readFileSync(file));});await new Promise(r=>server.listen(0,"127.0.0.1",r));let browser;try{browser=await chromium.launch({headless:true});const out=path.join(__dirname,"preview-dist","screenshots");fs.mkdirSync(out,{recursive:true});{const page=await browser.newPage({viewport:{width:1200,height:850}});await page.goto("http://127.0.0.1:"+server.address().port);const frame=await (await page.locator("#echo").elementHandle()).contentFrame();await waitForPreviewReady(page,frame);await checkVisualPolish(frame,page,out,"desktop");await checkPublicationCarousel(frame,page,out,"desktop");const rail=frame.locator("#desktop-rail");await rail.waitFor({state:"visible"});assert.deepEqual(await rail.locator("[data-rail]").evaluateAll(nodes=>nodes.map(n=>n.dataset.rail)),["feed","profiles","messages","create","activity","me","settings"]);await page.mouse.move(1100,300);await frame.waitForFunction(()=>Math.abs(document.querySelector("#desktop-rail").getBoundingClientRect().width-76)<1);const before=await frame.locator("#view").boundingBox();assert.equal(await rail.locator(".echo-rail-label").first().isVisible(),false);await page.screenshot({path:path.join(out,"desktop-rail-collapsed.png")});await rail.locator("[data-rail=profiles]").hover();await frame.waitForFunction(()=>Math.abs(document.querySelector("#desktop-rail").getBoundingClientRect().width-240)<1);assert.equal(await rail.locator(".echo-rail-wordmark").isVisible(),true);assert.equal(await rail.locator(".echo-rail-label").first().isVisible(),true);assert.deepEqual(await frame.locator("#view").boundingBox(),before,"Hover must not move feed");await page.screenshot({path:path.join(out,"desktop-rail-expanded.png")});await page.mouse.move(1100,300);await frame.waitForFunction(()=>Math.abs(document.querySelector("#desktop-rail").getBoundingClientRect().width-76)<1);await rail.locator("[data-rail=profiles]").click();await frame.waitForFunction(()=>tab==="profiles");assert.equal(await frame.locator("#desktop-dm-shortcut").isVisible(),false);await frame.evaluate(()=>go("feed"));await page.mouse.move(1100,300);const shortcut=frame.locator("#desktop-dm-shortcut");await shortcut.waitFor({state:"visible"});await page.screenshot({path:path.join(out,"desktop-feed-dm-shortcut.png")});await shortcut.click();await frame.waitForFunction(()=>tab==="messages"&&inboxKind==="dm"&&!activeChat&&!spectatorInbox&&!dialog.open);assert.equal(await shortcut.isVisible(),false);await page.close();}
for(const [width,height] of [[320,568],[390,844],[430,932]]){const page=await browser.newPage({viewport:{width,height}}),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.goto("http://127.0.0.1:"+server.address().port);const frame=await (await page.locator("#echo").elementHandle()).contentFrame();assert.ok(frame);await waitForPreviewReady(page,frame);assert.equal(await frame.locator("#desktop-dm-shortcut").isVisible(),false);assert.equal(await frame.locator("#echo-launch .echo-launch-credit").textContent(),"Echoby Nela");assert.equal(await frame.locator("main[inert]").count(),0,"Startup splash must release the app");await checkSharedGallery(frame);await checkGalleryNativeUI(frame);await checkMusicHub(frame);await checkPulseApp(frame);await checkPhoneNotes(frame);await checkSecretSpace(frame);await checkCalendar(frame);await checkCallsApp(frame);await checkScreenTime(frame);await checkBrowserApp(frame);await checkCompactAutonomy(frame);await checkManageProfiles(frame);await checkIdentitySettings(frame,page,out,width);await checkGeneralSettingsCleanup(frame);await checkHighlightEditor(frame,page,out,width);await checkOwnStoryAndHashtags(frame);await checkStoryPhotoFullscreen(frame);await checkVisualPolish(frame,page,out,String(width));await checkPublicationCarousel(frame,page,out,String(width));await checkPostActions(frame);await checkTouchPerformanceGuards(frame);await checkPostDoubleLike(frame);await checkPostAgeStamp(frame);await checkInlineFormatting(frame);await checkPostCommentThreads(frame);const launcher=async(p)=>{await frame.evaluate(p=>{if(dialog.open)close();phone("demo-mira",p);},p);await frame.locator(".phone-home").waitFor({state:"visible"});};await launcher(0);if(await frame.locator("dialog .phone-widget[data-widget=photo]").count()){await frame.locator("dialog .phone-widget[data-widget=photo]").click();await frame.locator(".phone-widget-photo-picker").waitFor({state:"visible"});assert.equal(await frame.locator(".phone-session-backdrop > .phone-home").count(),1);await frame.locator(".phone-widget-photo-picker .clean-sheet-header button").click();await frame.locator("dialog .phone-home").waitFor({state:"visible"});assert.equal(await frame.locator(".phone-session-backdrop").count(),0);}if(await frame.locator("dialog .phone-widget[data-widget=music]").count()){await frame.locator("dialog .phone-widget[data-widget=music]").click();const editor=frame.locator(".phone-music-widget-editor");await editor.waitFor({state:"visible"});assert.equal(await frame.locator("dialog.clean-sheet").count(),1,"Music widget must use a bottom sheet");assert.equal(await frame.locator(".phone-session-backdrop > .phone-home").count(),1);assert.equal(await editor.locator("select").count(),2);await frame.locator(".clean-sheet-header .icon-button").click();await frame.locator("dialog .phone-home").waitFor({state:"visible"});assert.equal(await frame.locator(".phone-session-backdrop").count(),0);}await frame.evaluate(()=>phoneNotifications("demo-mira",0));const lockscreen=frame.locator(".phone-lockscreen");await lockscreen.waitFor({state:"visible"});assert.match(await lockscreen.locator(".phone-lockscreen-time").textContent(),/^\d{2}:\d{2}$/);assert.equal(await lockscreen.locator(".native-phone-notice-controls").count(),0);assert.equal(await lockscreen.locator(".gallery-header button").count(),1,"Lock screen must only expose the back button in its header");await lockscreen.locator(".gallery-header button").click();await frame.locator(".phone-home").waitFor({state:"visible"});assert.equal(await frame.locator(".phone-layout-toolbar").isVisible(),false,"Normal phone home must not show edit controls");if(await frame.locator(".phone-widgets>[data-widget]").count()>1){await frame.locator(".phone-header").getByRole("button",{name:"Personalize",exact:true}).click();const prefs=frame.locator(".phone-preferences-page");await prefs.waitFor({state:"visible"});assert.equal(await prefs.locator(".phone-preference-section").count(),7);assert.equal(await prefs.locator(".phone-preference-section").nth(1).locator("select").count(),26,"Screen layout must include all apps and widgets");assert.equal(await prefs.locator(".phone-preference-section").nth(6).locator("input[type=file]").count(),1,"Independent lock wallpaper must be editable");assert.equal(await prefs.locator(".phone-preference-section[open]").count(),0);await prefs.locator(".phone-preference-section").nth(2).locator("summary").click();assert.equal(await prefs.locator(".phone-preference-section").nth(2).locator("select").count(),4);await prefs.locator(".phone-preference-section").nth(3).locator("summary").click();assert.equal(await prefs.locator(".phone-preference-section").nth(3).getByRole("switch").first().evaluate(n=>getComputedStyle(n).appearance),"none");await prefs.locator(".phone-preference-section").nth(4).locator("summary").click();assert.equal(await prefs.locator(".phone-preference-file").first().isVisible(),false);assert.equal(await prefs.locator(".phone-preference-attach").first().isVisible(),true);await prefs.getByRole("button",{name:/Notification settings|Ajustes de notificaciones|Configuración de notificaciones/i}).click();const notices=frame.locator(".phone-notification-preferences");await notices.waitFor({state:"visible"});assert.ok(await notices.getByRole("switch").count()>0);const padding=await notices.locator(".phone-preference-toggle").first().evaluate(n=>parseFloat(getComputedStyle(n).paddingLeft));assert.ok(padding>=10,"Notification labels must have horizontal padding");await frame.locator("dialog .section-header button").first().click();await prefs.locator(".phone-preference-section").first().locator("summary").click();await prefs.getByRole("button",{name:/Editar pantalla de inicio|Edit home screen/}).click();assert.equal(await frame.locator(".phone-layout-editing").count(),1);assert.equal(await frame.locator(".phone-layout-toolbar").isVisible(),true);await frame.locator(".phone-layout-toolbar").getByRole("button",{name:/^(Listo|Done editing)$/}).click();assert.equal(await frame.locator(".phone-layout-toolbar").isVisible(),false);}const box=await frame.locator(".phone-header").evaluate(n=>[...n.children].map(x=>Math.round(x.getBoundingClientRect().top)));assert.ok(Math.max(...box)-Math.min(...box)<20,"Header wraps at "+width);assert.match(await frame.locator(".phone-owner-title").textContent(),/’s phone$/);const firstApps=await frame.locator(".phone-app-grid [data-app]").evaluateAll(nodes=>nodes.map(n=>n.dataset.app));assert.equal(firstApps.length,4,"Default home must display four apps");assert.equal(await frame.locator(".phone-widgets").count(),1);await page.screenshot({path:path.join(out,width+"-home.png")});await launcher(1);await page.screenshot({path:path.join(out,width+"-apps.png")});const secondApps=await frame.locator(".phone-app-grid [data-app], .phone-dock [data-app]").evaluateAll(nodes=>nodes.map(n=>n.dataset.app));const apps=[...firstApps,...secondApps];assert.equal(apps.length,20);assert.equal(new Set(apps).size,20,"All apps must be reachable exactly once across the pages and dock");for(const app of apps){await launcher(firstApps.includes(app)?0:1);await frame.locator('[data-app="'+app+'"]').click();await page.waitForTimeout(100);const body=await frame.locator("body").innerText();assert.ok(!/are not connected yet|not implemented; no real device/.test(body),"Placeholder "+app);await frame.waitForFunction(app=>app==="mail"?dialog.open&&!!content.querySelector(".mail-inbox-page .mail-message-list"):app==="echo"?!dialog.open&&tab==="feed":dialog.open&&!content.querySelector(".phone-home"),app,{timeout:5000}).catch(async e=>{throw Error("App did not open expected destination: "+app+" at "+width+"px; "+JSON.stringify(await frame.evaluate(()=>({open:dialog.open,tab,heading:content.querySelector("h1,h2")?.textContent,classes:dialog.className,status:status.textContent})))+"; "+e.message);});if(app!=="echo"){assert.equal(await frame.locator(".phone-session-backdrop > .phone-home").count(),1,"Phone home must remain mounted behind "+app);assert.equal(await frame.locator(".phone-session-backdrop").evaluate(n=>n.inert),true);const sizes=await frame.locator("dialog").evaluate(d=>({height:d.getBoundingClientRect().height,viewport:innerHeight}));assert.ok(sizes.height>=sizes.viewport-2,"Phone app must be fullscreen: "+app+" "+JSON.stringify(sizes));if(app==="pin")assert.equal(await frame.locator(".phone-world-page .world-map").count(),1);}else assert.equal(await frame.locator(".phone-session-backdrop").count(),0);if(app==="mail"){const mail=frame.locator(".phone-mail-page");await mail.locator(".mail-message-list").waitFor({state:"visible"});assert.equal(await mail.locator("input[type=search]").count(),1,"Mail opens directly in searchable inbox");assert.equal(await mail.locator(".mail-drawer-overlay").isVisible(),false);assert.equal(await mail.locator(".mail-phone-back").isVisible(),true);await mail.locator(".mail-phone-back").click();await frame.locator("dialog .phone-home").waitFor({state:"visible"});assert.equal(await frame.locator(".phone-dots .selected").getAttribute("aria-label"),"Phone screen 2");await frame.locator("dialog .phone-dock [data-app=mail]").click();await mail.locator(".mail-message-list").waitFor({state:"visible"});await mail.locator(".mail-folder-toggle").click();const folders=mail.locator(".mail-folder-list .mail-folder-row");assert.equal(await folders.count(),8,"Mail must retain all eight folders");assert.equal(await folders.first().getAttribute("aria-current"),"page");await mail.locator("[data-folder=starred]").click();await mail.locator(".mail-folder-toggle").click();assert.equal(await mail.locator("[data-folder=starred]").getAttribute("aria-current"),"page");await mail.locator("[data-folder=inbox]").click();await mail.locator(".mail-compose-fab").click();await frame.locator(".mail-compose-fields").waitFor({state:"visible"});assert.equal(await frame.locator(".mail-compose-fields textarea").count(),1);await frame.locator(".mail-compose-page .gallery-header button").first().click();await mail.locator(".mail-message-list").waitFor({state:"visible"});console.log("PASS Mail launcher and inbox "+width);}if(width===390&&["mic","call","music","clock","lock"].includes(app))await page.screenshot({path:path.join(out,width+"-"+app+".png")});}for(const kind of ["dm","group","scene"]){await frame.evaluate(async kind=>{if(dialog.open)close();const c=state.chats.find(c=>c.kind===kind),id=currentViewer();if(dmRequestState(state,c,id)==="pending"){const ok=await change(s=>decideDmRequest(s,s.chats.find(x=>x.id===c.id),id,"accepted"));if(!ok)throw Error("Could not persist test DM acceptance: "+status.textContent);}openInboxChat(state.chats.find(x=>x.id===c.id),id);},kind);await frame.locator(".chat-shell").waitFor({state:"visible"});assert.equal(await frame.locator(".chat-composer .chat-turn-options").count(),0,"Legacy controls still in chat");await checkChatGear(frame,kind);await checkChatAttachments(frame,kind);await checkInlineVoice(frame,kind);await checkChatSocial(frame,kind);const signatures=await frame.evaluate(()=>{const c=state.chats.find(c=>c.id===activeChat);return [...document.querySelectorAll(".chat-row")].map(row=>{const m=c.messages.find(m=>m.id===row.dataset.messageId),foot=row.querySelector(":scope > .chat-message-foot"),name=foot?.querySelector(":scope > .chat-message-author"),mine=row.classList.contains("mine"),other=mine?name?.nextElementSibling:name?.previousElementSibling;const center=n=>{const b=n.getBoundingClientRect();return b.top+b.height/2;};return {id:m?.id,expected:m?profile(m.author).name:null,actual:name?.textContent,below:!!foot&&!!name&&row.querySelector(":scope > .chat-bubble")?.getBoundingClientRect().bottom<=foot.getBoundingClientRect().top,side:!!name&&(mine?foot.firstElementChild===name:foot.lastElementChild===name),sameLine:!!other&&Math.abs(center(name)-center(other))<1.5,align:name?getComputedStyle(name).textAlign:null,mine};});});assert.ok(signatures.length,kind+" renders messages");for(const item of signatures){assert.ok(item.id&&item.below&&item.side&&item.sameLine,kind+" author shares message metadata line on the opposite side");assert.equal(item.actual,item.expected);assert.equal(item.align,item.mine?"left":"right");}const palette=await frame.evaluate(()=>{const root=document.documentElement,old=root.style.getPropertyValue("--chosen-accent"),received=document.querySelector(".chat-row:not(.mine) .chat-bubble"),sent=document.querySelector(".chat-row.mine .chat-bubble");if(!sent||!received)return null;const px=node=>{const ctx=document.createElement("canvas").getContext("2d");ctx.fillStyle=getComputedStyle(node).backgroundColor;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data];};try{root.style.setProperty("--chosen-accent","#ff0000");const a=px(sent),r=px(received);root.style.setProperty("--chosen-accent","#0000ff");return {a,b:px(sent),r,r2:px(received)};}finally{root.style.setProperty("--chosen-accent",old);}});if(palette){assert.ok(palette.a[3]>0&&palette.a[3]<255&&palette.r[3]>0&&palette.r[3]<255,kind+" bubbles remain translucent");assert.notDeepEqual(palette.a,palette.b,kind+" sent bubble follows accent");assert.deepEqual(palette.r,palette.r2,kind+" received bubble stays neutral");}const field=frame.locator(".chat-draft-box textarea");const compact=await checkComposerGrowth(field,kind);const message="Composer regression test "+kind+"\nSecond line\nThird line";await field.fill(message);await frame.locator(".chat-input-row > .has-content").click();await frame.waitForFunction(({message})=>!busy&&state.chats.find(c=>c.id===activeChat)?.messages.some(m=>m.text===message),{message});await frame.waitForFunction(()=>document.querySelector(".chat-draft-box textarea")?.value==="");assert.ok(Math.abs(await field.evaluate(n=>n.getBoundingClientRect().height)-compact)<=1,kind+" must shrink after sending");const plus=frame.getByRole("button",{name:"Adjuntar contenido",exact:true});await plus.click();const attach=frame.locator(".chat-plus-menu");await attach.waitFor({state:"visible"});assert.equal(await attach.locator("button").count(),4);assert.equal(await attach.getByRole("button",{name:"Acciones de conversación",exact:true}).count(),0);await attach.getByRole("button",{name:"Compartir perfil",exact:true}).click();const picker=frame.locator("dialog.clean-sheet");await picker.locator(".chat-share-picker-list").waitFor({state:"visible"});await picker.locator("input[type=search]").fill("mira");await picker.locator(".chat-share-choice").first().click();await frame.locator(".chat-share-draft").waitFor({state:"visible"});assert.equal(await frame.locator(".chat-input-row > .has-content").isEnabled(),true);await frame.locator(".chat-share-draft > button").click();assert.equal(await frame.locator(".chat-share-draft").count(),0);await plus.click();await attach.getByRole("button",{name:"ECHO Music",exact:true}).click();await picker.locator(".chat-share-picker-list").waitFor({state:"visible"});assert.ok(await picker.locator("input[type=search]").isVisible());await frame.evaluate(()=>close());await frame.evaluate(()=>{close();chatSettings(state.chats.find(c=>c.id===activeChat));});assert.equal(await frame.locator(".chat-change-background").count(),1,"Missing wallpaper picker: "+kind);if(width===390)await page.screenshot({path:path.join(out,width+"-"+kind+"-settings.png")});await frame.evaluate(()=>close());if(width===390)await page.screenshot({path:path.join(out,width+"-"+kind+".png")});}await frame.evaluate(()=>{close();go("world");});assert.ok(await frame.locator(".city-artwork .city-building").count()>0);assert.ok(await frame.locator(".city-artwork .city-street").count()>0);await page.screenshot({path:path.join(out,width+"-world.png")});await frame.evaluate(()=>{if(dialog.open)exitPhone();go("feed");});assert.equal(await frame.locator("#view > .feed-post").count(),5);assert.equal(await frame.locator("#view > .feed-end").count(),1);assert.ok(await frame.locator("#view > .feed-post .post-header .profile-link").first().isVisible());if(width===390)await page.screenshot({path:path.join(out,width+"-social-feed.png")});await frame.evaluate(()=>{if(dialog.open)close();openProfile("demo-mira");});if(width===390)await page.screenshot({path:path.join(out,width+"-social-profile.png")});await frame.locator(".profile-grid-tile").nth(1).click();assert.equal(await frame.locator(".publication-page-list .feed-post").count(),3);assert.equal(await frame.evaluate(()=>dialog.open),false);assert.equal(await frame.evaluate(()=>postPage.selected),"demo-p2");assert.deepEqual(await frame.locator(".publication-page-list .feed-post").evaluateAll(nodes=>nodes.map(n=>n.dataset.postId)),["demo-p1","demo-p2","demo-p3"]);if(width===390)await page.screenshot({path:path.join(out,width+"-social-publications.png")});await frame.locator(".publication-page-header button").click();await frame.locator(".profile-tabs button").nth(1).click();await frame.locator(".profile-grid-tile").first().click();assert.equal(await frame.locator(".publication-page-list .feed-post").count(),2);assert.equal(await frame.evaluate(()=>postPage.kind),"tags");assert.deepEqual(await frame.locator(".publication-page-list .feed-post").evaluateAll(nodes=>nodes.map(n=>n.dataset.postId)),["demo-tag","demo-tag2"]);assert.ok(await frame.locator(".publication-page-list .post-tag-link").first().isVisible());if(width===390)await page.screenshot({path:path.join(out,width+"-tagged-feed.png")});await frame.locator(".publication-page-header button").click();await frame.locator(".highlight-button").first().click();assert.equal(await frame.locator(".story-viewer").count(),1);assert.equal(await frame.evaluate(()=>dialog.open),false);await frame.locator(".story-tap-next").click();assert.equal(await frame.locator(".story-archive").count(),0);assert.equal(await frame.locator("button.story-shared-post").count(),1);await frame.locator("button.story-shared-post").click();assert.equal(await frame.evaluate(()=>postPage.selected),"demo-tag");assert.equal(await frame.evaluate(()=>dialog.open),false);await frame.locator(".publication-page-header button").click();assert.equal(await frame.locator(".story-archive").count(),0);assert.equal(await frame.evaluate(()=>storyPage.index),1);if(width===390)await page.screenshot({path:path.join(out,width+"-highlight.png")});await frame.locator(".story-top button[aria-label='Cerrar']").click();await frame.evaluate(()=>go("feed"));await frame.locator(".story-bubble").nth(1).click();assert.equal(await frame.locator(".story-viewer").count(),1);if(width===390)await page.screenshot({path:path.join(out,width+"-story.png")});await frame.locator(".story-top button[aria-label='Cerrar']").click();
await frame.evaluate(()=>{const st=state.stories.find(x=>x.id==="demo-story2");openStoryViewer([st],currentViewer());});
await frame.locator(".story-reply-field").waitFor({state:"visible"});await frame.waitForFunction(()=>!busy);
await frame.evaluate(()=>{const a=state.stories.find(x=>x.id==="demo-story2"),b=state.stories.find(x=>x.id==="demo-story");returnToOrigin(storyPage.origin);openStoryViewer([a,b],currentViewer());});
await frame.waitForFunction(()=>!busy);
await frame.locator(".story-reply-field").click();
const replyDraft=frame.locator(".story-private-panel textarea");
await checkComposerGrowth(replyDraft,"Story reply");
await replyDraft.fill("Still writing...");
assert.equal(await replyDraft.evaluate(n=>document.activeElement===n),true);
await frame.evaluate(()=>{storyStep(1);document.querySelectorAll(".story-progress-bar")[1].click();});
assert.equal(await frame.evaluate(()=>activeStory()?.id),"demo-story2","Story must not advance during reply");
assert.equal(await replyDraft.inputValue(),"Still writing...");
await replyDraft.evaluate(n=>n.blur());
await frame.evaluate(()=>storyStep(1));
assert.equal(await frame.evaluate(()=>activeStory()?.id),"demo-story2","Reply panel must remain paused even if keyboard closes");
await frame.locator(".story-private-panel button[aria-label='Cerrar']").click();
await frame.evaluate(()=>storyStep(1));
assert.equal(await frame.evaluate(()=>activeStory()?.id),"demo-story","Closing reply must restore story navigation");
await frame.evaluate(()=>{returnToOrigin(storyPage.origin);openStoryViewer([state.stories.find(x=>x.id==="demo-story2")],currentViewer());});
await frame.waitForFunction(()=>!busy);

assert.equal(await frame.locator(".story-emoji").count(),0);
await frame.evaluate(()=>{const stage=document.querySelector(".story-stage");stage.dispatchEvent(new TouchEvent("touchstart",{touches:[new Touch({identifier:1,target:stage,clientX:100,clientY:260})],bubbles:true}));stage.dispatchEvent(new TouchEvent("touchend",{changedTouches:[new Touch({identifier:1,target:stage,clientX:100,clientY:140})],bubbles:true}));});
assert.equal(await frame.locator(".story-private-panel .story-emoji").count(),6);
if(width===390)await page.screenshot({path:path.join(out,width+"-story-reactions.png")});
await frame.locator(".story-private-panel .story-emoji").last().click();
try{await frame.waitForFunction(()=>!busy&&state.chats.some(c=>c.messages.some(m=>m.storyReplyId==="demo-story2"&&m.text==="🔥")),null,{timeout:12000});}catch(e){const details=await frame.evaluate(()=>({busy,notice:status.textContent,hint:document.querySelector(".story-interaction-hint")?.textContent,active:activeStory()?.id,viewer:currentViewer(),revision:state.revision}));throw Error("Story reaction did not persist: "+JSON.stringify(details),{cause:e});}
assert.equal(await frame.locator(".story-public-bubble").count(),0);
await frame.locator(".story-footer button[aria-label='Comentarios de la historia']").click();
assert.equal(await frame.locator(".story-public-panel .story-emoji").count(),8);
const commentSheet=await frame.locator(".story-public-panel").evaluate(n=>{
 const c=getComputedStyle(n),r=n.getBoundingClientRect(),story=n.parentElement.getBoundingClientRect(),list=n.querySelector(".story-comment-list");
 return {ratio:r.height/story.height,bottomGap:Math.abs(r.bottom-story.bottom),alpha:Number(c.backgroundColor.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/)?.[1]??1),shadow:c.boxShadow,blur:c.backdropFilter||c.webkitBackdropFilter,scroll:getComputedStyle(list).overflowY,inputFocused:document.activeElement===n.querySelector("textarea")};
});
assert.ok(commentSheet.ratio>=.35&&commentSheet.ratio<=.65,"Comments must leave story visible: "+JSON.stringify(commentSheet));
assert.ok(commentSheet.bottomGap<=1,"Comments must open from the bottom");
assert.ok(commentSheet.alpha>0&&commentSheet.alpha<.75,"Comments sheet must be translucent");
assert.ok(!/\b[1-9]\d{2,}px\b/.test(commentSheet.shadow),"No viewport-wide dimming shadow");
assert.ok(commentSheet.blur.includes("blur"),"Comments need a glass effect");
assert.equal(commentSheet.scroll,"auto");
assert.equal(commentSheet.inputFocused,false,"Reading comments must not open the keyboard");

const commentDraft=frame.locator(".story-public-panel textarea");
const commentCompact=await checkComposerGrowth(commentDraft,"Story comment");
await commentDraft.fill("Love this studio!\nA second line.\nA third line.");
await frame.locator(".story-public-panel .story-send-button").click();
await frame.waitForFunction(()=>!busy&&state.stories.find(x=>x.id==="demo-story2").storyComments?.some(c=>c.text==="Love this studio!\nA second line.\nA third line."));
await frame.locator(".story-public-panel").waitFor({state:"visible"});
assert.equal(await commentDraft.inputValue(),"");
assert.ok(Math.abs(await commentDraft.evaluate(n=>n.getBoundingClientRect().height)-commentCompact)<=1,"Comment field must shrink after sending");
if(width===390)await page.screenshot({path:path.join(out,width+"-story-public-comments.png")});
await frame.locator(".story-public-panel button[aria-label='Cerrar']").click();
assert.ok((await frame.locator(".story-public-bubble").innerText()).includes("Love this studio!")); 
await frame.locator(".story-top button[aria-label='Cerrar']").click();
await frame.evaluate(()=>openStoryViewer([state.stories.find(x=>x.id==="demo-story")],currentViewer()));
assert.equal(await frame.locator(".story-own-metrics .story-metric").count(),3);
await frame.locator(".story-own-metrics .story-metric").nth(1).click();
const likesOverlay=frame.locator(".story-viewer .story-audience-overlay");await likesOverlay.waitFor({state:"visible"});assert.equal(await likesOverlay.locator(".story-interaction-head strong").innerText(),"Me gusta de la historia");const expectedLikes=await frame.evaluate(()=>{const st=activeStory();return (st.storyLikes||[]).map(id=>profile(id).name);});assert.deepEqual(await likesOverlay.locator(".clean-profile-text strong").allTextContents(),expectedLikes,"Likes overlay lists the actual story likes");await likesOverlay.getByRole("button",{name:"Cerrar",exact:true}).click();assert.equal(await likesOverlay.count(),0);await frame.locator(".story-top button[aria-label='Cerrar']").click();
await frame.evaluate(()=>{if(dialog.open)close();go("activity");});
await frame.locator(".activity-filters").waitFor({state:"visible"});
assert.equal(await frame.locator(".activity-filter").count(),4);
assert.ok(await frame.locator(".activity-notice .activity-thumb").count()>0);
await frame.locator(".activity-filter").nth(3).click();
assert.ok(await frame.locator(".activity-notice").count()>0);
assert.equal(await frame.locator(".activity-notice .activity-thumb").count(),0);
await frame.locator(".activity-filter").first().click();
if(width===390)await page.screenshot({path:path.join(out,width+"-social-notifications.png")});
await frame.evaluate(()=>{if(dialog.open)close();socialComposer("post","demo-mira");});const picker=frame.locator('[data-account-picker="Tag characters"]');await picker.locator("summary").click();assert.equal(await picker.locator(".account-picker-result").count(),0);await picker.locator("input[type=search]").fill("@jules");assert.equal(await picker.locator(".account-picker-result").count(),1);await picker.locator(".account-picker-result").click();assert.equal(await picker.locator(".account-picker-chip").count(),1);assert.equal(await picker.locator(".account-picker-result").count(),0);await picker.locator("input[type=search]").fill("rhea");assert.equal(await picker.locator(".account-picker-result").count(),1);await picker.locator(".account-picker-chip").click();assert.equal(await picker.locator(".account-picker-chip").count(),0);assert.equal(await frame.locator('[data-account-picker="People pictured (optional)"]').count(),0);if(width===390)await page.screenshot({path:path.join(out,width+"-account-search.png")});await frame.evaluate(()=>close());
await frame.evaluate(()=>socialComposer("story","demo-mira"));
const music=frame.locator(".publish-page .publish-music");await music.locator("summary").click();await music.locator("select").first().selectOption("credit");
const creditFields=music.locator(".music-attachment-fields input[type=text]");await creditFields.nth(0).fill("Demo song");await creditFields.nth(1).fill("Demo artist");
assert.equal(await music.locator(".publish-credit-hint").isVisible(),true);assert.equal(await music.locator(".music-excerpt-editor").isVisible(),false);
if(width===390)await page.screenshot({path:path.join(out,width+"-composer-credit.png")});
await music.locator("select").first().selectOption("clip");assert.equal(await music.locator(".publish-credit-hint").isVisible(),false);await music.locator("select").first().selectOption("credit");assert.equal(await creditFields.nth(0).inputValue(),"");
await frame.evaluate(()=>{close();const post=state.posts.find(p=>p.id==="demo-p1");post.music={song:"Demo song",artist:"Demo artist"};go("feed");});
const credit=frame.locator('[data-post-id="demo-p1"] .post-header .social-music-credit');assert.ok((await credit.innerText()).includes("Demo song · Demo artist"));assert.equal(await frame.locator('[data-post-id="demo-p1"] .publication-music-excerpt').count(),0);
assert.deepEqual(errors,[],"Browser errors at "+width);console.log("PASS "+width+"×"+height+": "+apps.length+" launcher routes, header and screenshots");await page.close();}}finally{await browser?.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
