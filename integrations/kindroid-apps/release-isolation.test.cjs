"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {buildPublic,assertPublicManifest,assertPublicSource,FILES}=require("./build-public.cjs");
const {createPrivateTextRouter}=require("./private-extension/text-router.cjs");
test("public package is exactly the six runtime files, no state or extension",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-release-"));
 try{
 const out=path.join(root,"public");assert.deepEqual(buildPublic(out),[...FILES]);
 assert.deepEqual(fs.readdirSync(out).sort(),["core.js","kin.json","main.js","screen"]);
 assert.deepEqual(fs.readdirSync(path.join(out,"screen")).sort(),["app.js","index.html","style.css"]);
 assert.throws(()=>buildPublic(out));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("public packaging rejects additional grants, private marker and key",()=>{
 const m={run:{entry:"node main.js"},screens:[{entry:"screen/index.html"}],grants:["kin:read"]};
 assert.doesNotThrow(()=>assertPublicManifest(m));
 assert.throws(()=>assertPublicManifest({...m,grants:["kin:read","network"]}));
 assert.throws(()=>assertPublicManifest({...m,secrets:[]}));
 assert.throws(()=>assertPublicSource("main.js","Kyrune"));
 assert.throws(()=>assertPublicSource("main.js","kn_"+"x".repeat(20)));
});
function fixture(){
 const calls=[];
 const profiles={a:{id:"a",ownerId:"owner",universeId:"world",engine:"kindroid",nativeKinId:"native"},b:{id:"b",ownerId:"owner",universeId:"world",engine:"kyrune"},c:{id:"c",ownerId:"other",universeId:"world",engine:"kyrune"},d:{id:"d",ownerId:"owner",universeId:"different",engine:"kyrune"},e:{id:"e",ownerId:"owner",universeId:"world",engine:"manual"}};
 const route=createPrivateTextRouter({authorize:async session=>session==="private"?{ownerId:"owner",universeId:"world",privateExtension:true}:session==="public"?{ownerId:"owner",universeId:"world",privateExtension:false}:null,resolveProfile:async(_,id)=>profiles[id],nativeText:async p=>{calls.push(["native",p]);return "native result";},secondaryText:async p=>{calls.push(["secondary",p]);return "secondary result";}});
 return {calls,route,req:{session:"private",profileId:"a",prompt:"fictional turn",requestId:"request1"}};
}
test("routes each profile through its configured provider",async()=>{
 const {calls,route,req}=fixture();
 assert.equal(await route(req),"native result");
 assert.equal(await route({...req,profileId:"b"}),"secondary result");
 assert.equal(calls[0][1].nativeKinId,"native");assert.equal(calls[1][1].ownerId,"owner");
 assert.equal(calls[1][1].nativeKinId,undefined);
});
test("unauthorized, public, other-owner, other-world and manual profiles fail closed",async()=>{
 const {calls,route,req}=fixture();
 for(const patch of [{session:"unknown"},{session:"public",profileId:"b",privateExtension:true},{profileId:"c"},{profileId:"d"},{profileId:"e"},{profileId:"b",attachments:["private"]}])await assert.rejects(route({...req,...patch}));
 assert.equal(calls.length,0);
 assert.equal(await route({...req,session:"public"}),"native result");
});
test("secondary provider errors do not trigger fallback or retries",async()=>{
 let native=0,secondary=0;
 const route=createPrivateTextRouter({authorize:async()=>({ownerId:"o",universeId:"u",privateExtension:true}),resolveProfile:async()=>({id:"b",ownerId:"o",universeId:"u",engine:"kyrune"}),nativeText:async()=>{native++;return "bad";},secondaryText:async()=>{secondary++;throw Error("provider failed");}});
 await assert.rejects(route({session:"s",profileId:"b",prompt:"turn",requestId:"r"}));
 assert.equal(native,0);assert.equal(secondary,1);
});

const {createSecondaryTransport}=require("./private-extension/secondary-transport.cjs");
test("private transport authenticates only the configured endpoint and binds response to request",async()=>{
 const req={ownerId:"o",universeId:"u",profileId:"p",requestId:"r",prompt:"test fiction"};
 const token="x".repeat(40);let count=0;
 const transport=createSecondaryTransport({endpoint:"https://example.invalid/private/text",token,fetchImpl:async(url,options)=>{
  count++;assert.equal(url,"https://example.invalid/private/text");assert.equal(options.redirect,"error");assert.equal(options.headers.Authorization,"Bearer "+token);assert.equal(options.headers["Idempotency-Key"],"r");assert.deepEqual(JSON.parse(options.body),{version:1,...req});
  return new Response(JSON.stringify({requestId:"r",profileId:"p",text:"secondary response"}),{headers:{"content-type":"application/json"}});
 }});
 assert.equal(await transport(req),"secondary response");assert.equal(count,1);
 assert.throws(()=>createSecondaryTransport({endpoint:"http://example.invalid",token}));
});
test("private transport refuses mismatched replies, errors and redirects without retries",async()=>{
 const req={ownerId:"o",universeId:"u",profileId:"p",requestId:"r",prompt:"test fiction"};let calls=0;
 for(const response of [()=>new Response(JSON.stringify({requestId:"other",profileId:"p",text:"wrong"}),{headers:{"content-type":"application/json"}}),()=>new Response("rate limit",{status:429}),()=>new Response(null,{status:302,headers:{location:"https://example.net"}}),()=>new Response("x".repeat(128001),{headers:{"content-type":"application/json"}})]){
  const transport=createSecondaryTransport({endpoint:"https://example.invalid",token:"x".repeat(40),fetchImpl:async()=>{calls++;return response();}});await assert.rejects(transport(req));
 }
 assert.equal(calls,4);
});

const {buildPrivate}=require("./build-private.cjs");
const {createPrivateChat}=require("./private-extension/private-chat.cjs");
const {spawnSync}=require("node:child_process");
test("private overlay builds separately, has valid JS, and leaves public package native only",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-overlay-"));
 try{
 const pub=path.join(root,"public"),priv=path.join(root,"private");
 buildPublic(pub);buildPrivate(priv);
 const manifest=dir=>JSON.parse(fs.readFileSync(path.join(dir,"kin.json"),"utf8"));
 assert.equal(manifest(pub).actions.some(a=>a.name==="private_chat_turn"),false);assert.equal(manifest(pub).actions.some(a=>a.name==="community_draft"),true);assert.equal(manifest(pub).actions.some(a=>a.name==="private_community_draft"),false);assert.equal(manifest(priv).actions.some(a=>a.name==="private_community_draft"),true);
 assert.equal(manifest(priv).actions.some(a=>a.name==="private_chat_turn"),true);
 assert.deepEqual(manifest(pub).grants,manifest(priv).grants);
 assert.equal(fs.existsSync(path.join(pub,"private-chat.cjs")),false);
 assert.match(fs.readFileSync(path.join(priv,"screen/app.js"),"utf8"),/Private secondary reply/);
 const publicScreen=fs.readFileSync(path.join(pub,"screen/app.js"),"utf8"),publicCore=fs.readFileSync(path.join(pub,"core.js"),"utf8"),privateScreen=fs.readFileSync(path.join(priv,"screen/app.js"),"utf8");
 const preset=require("./private-extension/world-canon.json");assert.equal(preset.places.length,57);assert.equal(preset.places.filter(p=>p.world==="buenos-aires").length,39);assert.equal(preset.places.filter(p=>p.world==="seoul").length,18);assert.doesNotMatch(publicScreen+"\n"+publicCore,/Pretty Violence|pv-ba-|Gael Navarro|Hyunjin|Estudio Feral|VOID Studio|pv-kr-|Orbit Sound Lab|Studio Namu/);assert.match(privateScreen,/const worldTemplate=\{/);assert.ok(privateScreen.includes(JSON.stringify(preset)));assert.match(privateScreen,/function worldCityPanel\(/);assert.match(publicScreen,/function worldCityPanel\(/);assert.equal(fs.existsSync(path.join(pub,"world-canon.json")),false);assert.match(fs.readFileSync(path.join(priv,"screen/app.js"),"utf8"),/Kyrune Mini/);assert.doesNotMatch(fs.readFileSync(path.join(pub,"screen/app.js"),"utf8"),/Kyrune Mini|private_profile_options/);
 for(const name of ["main.js","screen/app.js","private-chat.cjs"])assert.equal(spawnSync(process.execPath,["--check",path.join(priv,name)],{encoding:"utf8"}).status,0);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("private chat uses only selected channel and blocks stale, native, media and unconfigured turns",async()=>{
 const env={ECHO_PRIVATE_APP_ENABLED:"true",ECHO_PRIVATE_APP_OWNER_ID:"o",ECHO_PRIVATE_APP_UNIVERSE_ID:"u",ECHO_PRIVATE_APP_PROFILE_IDS:"secondary,native",ECHO_PRIVATE_APP_ENDPOINT:"https://example.invalid/text",ECHO_PRIVATE_APP_TOKEN:"x".repeat(40)};
 const s={revision:1,profiles:[{id:"secondary",type:"npc",bio:"fictional drummer",privateTextEnabled:true},{id:"native",type:"kin"},{id:"user",type:"user"}],chats:[{id:"group",kind:"group",members:["user","secondary","native"],messages:[{id:"last",author:"native",text:"hello"}]},{id:"secret",kind:"dm",members:["native","user"],messages:[{id:"secret",text:"not for secondary"}]}],receipts:[{id:"r",author:"secondary",channel:"group",anchor:"last",kind:"chat",status:"pending",auto:false}],autonomy:{rules:[]}};
 let calls=0;const core={chatAnchor:c=>c.messages.at(-1)?.id,conversationContext:(_,c)=>c.messages.map(m=>m.text).join(" ")};
 const bridge=createPrivateChat({env,core,readState:()=>structuredClone(s),fetchImpl:async(_,options)=>{calls++;const p=JSON.parse(options.body);assert.equal(p.profileId,"secondary");assert.match(p.prompt,/hello/);assert.doesNotMatch(p.prompt,/not for secondary/);return new Response(JSON.stringify({requestId:"r",profileId:"secondary",text:"hi"}),{headers:{"content-type":"application/json"}});}});
 assert.deepEqual(bridge.options(),["secondary","native"]);assert.deepEqual(bridge.capabilities(),["secondary"]);s.profiles[0].privateTextEnabled=false;assert.deepEqual(bridge.capabilities(),[]);s.profiles[0].privateTextEnabled=true;
 const p={kinId:"secondary",channel:"group",receipt:"r"};
 assert.equal(await bridge.draft(p),"hi");
 await assert.rejects(bridge.draft({...p,kinId:"native"}));await assert.rejects(bridge.draft({...p,channel:"secret"}));
 s.chats[0].messages[0].images=["media"];await assert.rejects(bridge.draft(p));delete s.chats[0].messages[0].images;
 s.receipts[0].anchor="wrong";await assert.rejects(bridge.draft(p));s.receipts[0].anchor="last";
 env.ECHO_PRIVATE_APP_ENABLED="false";assert.deepEqual(bridge.capabilities(),[]);await assert.rejects(bridge.draft(p));assert.equal(calls,1);
});

test("new private NPC needs independent creation flag and explicit profile opt-in",async()=>{
 const id="private-npc-1234567890";
 const env={ECHO_PRIVATE_APP_ENABLED:"true",ECHO_PRIVATE_APP_OWNER_ID:"o",ECHO_PRIVATE_APP_UNIVERSE_ID:"u",ECHO_PRIVATE_APP_ENDPOINT:"https://example.invalid/text",ECHO_PRIVATE_APP_TOKEN:"x".repeat(40),ECHO_PRIVATE_APP_CREATE_PROFILES:"true"};
 const s={revision:1,profiles:[{id,type:"npc",name:"New character",bio:"New fictional identity",privateTextEnabled:true},{id:"manual",type:"npc",privateTextEnabled:true}],chats:[{id:"chat",kind:"dm",members:[id,"manual"],messages:[{id:"last",text:"hello"}]}],receipts:[{id:"r",author:id,channel:"chat",anchor:"last",kind:"chat",status:"pending",auto:false}],autonomy:{rules:[]}};
 let calls=0;
 const bridge=createPrivateChat({env,core:{chatAnchor:c=>c.messages.at(-1)?.id,conversationContext:()=> "only current conversation"},readState:()=>structuredClone(s),fetchImpl:async(_,o)=>{calls++;const p=JSON.parse(o.body);assert.equal(p.profileId,id);assert.match(p.prompt,/New character/);return new Response(JSON.stringify({requestId:"r",profileId:id,text:"hi"}),{headers:{"content-type":"application/json"}});}});
 const p={kinId:id,channel:"chat",receipt:"r"};
 assert.deepEqual(bridge.options(),["__new_private_profile__"]);assert.deepEqual(bridge.capabilities(),[id]);
 assert.equal(await bridge.draft(p),"hi");
 s.profiles[0].privateTextEnabled=false;await assert.rejects(bridge.draft(p));s.profiles[0].privateTextEnabled=true;
 env.ECHO_PRIVATE_APP_CREATE_PROFILES="false";assert.deepEqual(bridge.options(),[]);await assert.rejects(bridge.draft(p));assert.equal(calls,1);
});

test("secondary memory is owner-authored and recalls only matching older turns in current channel",async()=>{
 const env={ECHO_PRIVATE_APP_ENABLED:"true",ECHO_PRIVATE_APP_OWNER_ID:"o",ECHO_PRIVATE_APP_UNIVERSE_ID:"u",ECHO_PRIVATE_APP_PROFILE_IDS:"npc",ECHO_PRIVATE_APP_ENDPOINT:"https://example.invalid/text",ECHO_PRIVATE_APP_TOKEN:"x".repeat(40)};
 const s={revision:1,profiles:[{id:"npc",type:"npc",name:"Artist",bio:"Painter",privateTextEnabled:true,privatePersonality:"Dry humor",privateCanon:"Owns a studio"},{id:"me",type:"user",name:"Me"},{id:"other",name:"Other",privateCanon:"UNRELATED CANON"}],chats:[{id:"group",kind:"group",members:["npc","me"],messages:[{id:"old",author:"npc",text:"studio opening on Saturday"},...Array.from({length:12},(_,i)=>({id:"f"+i,author:"me",text:"filler"})),{id:"last",author:"me",text:"studio opening plans"}]},{id:"private",kind:"dm",members:["me","other"],messages:[{author:"me",text:"UNRELATED SECRET studio opening"}]}],receipts:[{id:"r",author:"npc",channel:"group",anchor:"last",kind:"chat",status:"pending",auto:false}],autonomy:{rules:[]}};
 const bridge=createPrivateChat({env,core:{chatAnchor:c=>c.messages.at(-1)?.id,conversationContext:()=> "current conversation"},readState:()=>structuredClone(s),fetchImpl:async(_,o)=>{const p=JSON.parse(o.body);assert.match(p.prompt,/Dry humor/);assert.match(p.prompt,/Owns a studio/);assert.match(p.prompt,/studio opening on Saturday/);assert.doesNotMatch(p.prompt,/UNRELATED/);return new Response(JSON.stringify({requestId:p.requestId,profileId:"npc",text:"hi"}),{headers:{"content-type":"application/json"}});}});
 assert.equal(await bridge.draft({kinId:"npc",channel:"group",receipt:"r"}),"hi");
});
test("secondary auto reply respects global pause, local opt-in, channel, budget and reserved turn",async()=>{
 const env={ECHO_PRIVATE_APP_ENABLED:"true",ECHO_PRIVATE_APP_OWNER_ID:"o",ECHO_PRIVATE_APP_UNIVERSE_ID:"u",ECHO_PRIVATE_APP_PROFILE_IDS:"npc",ECHO_PRIVATE_APP_ENDPOINT:"https://example.invalid/text",ECHO_PRIVATE_APP_TOKEN:"x".repeat(40)};
 let s={revision:1,profiles:[{id:"npc",type:"npc",name:"Artist",bio:"Painter",privateTextEnabled:true,privateAutoChat:true,privateAutoChannels:["chat"]},{id:"me",type:"user",name:"Me"}],chats:[{id:"chat",kind:"dm",members:["npc","me"],messages:[{id:"last",author:"me",text:"hello",source:"manual"}]}],receipts:[],autonomy:{enabled:false,channels:["chat"],rules:[],interval:5,limit:20}};
 let calls=0;
 const bridge=createPrivateChat({env,core:{chatAnchor:c=>c.messages.at(-1)?.id,autoBudget:s=>s.autonomy.limit>0,conversationContext:()=> "current conversation"},readState:()=>structuredClone(s),save:n=>{s=structuredClone(n);},fetchImpl:async(_,o)=>{calls++;const p=JSON.parse(o.body);assert.equal(s.receipts.at(-1).status,"pending");return new Response(JSON.stringify({requestId:p.requestId,profileId:"npc",text:"hi"}),{headers:{"content-type":"application/json"}});}});
 assert.match(await bridge.autoTick("chat"),/No eligible/);s.autonomy.enabled=true;s.profiles[0].privateAutoChat=false;assert.match(await bridge.autoTick("chat"),/No eligible/);
 s.profiles[0].privateAutoChat=true;s.autonomy.channels=[];assert.match(await bridge.autoTick("chat"),/No eligible/);
 s.autonomy.channels=["chat"];s.autonomy.limit=0;assert.match(await bridge.autoTick("chat"),/No eligible/);
 s.autonomy.limit=20;assert.equal(await bridge.autoTick("chat"),"Secondary reply saved");assert.equal(s.chats[0].messages.at(-1).author,"npc");assert.equal(s.receipts[0].status,"done");assert.match(await bridge.autoTick("chat"),/No eligible/);assert.equal(calls,1);
});

const {createPrivateSocial}=require("./private-extension/private-social.cjs");
test("secondary social action uses explicit permissions, shared budgets and safe caption-only context",async()=>{
 let state={revision:1,profiles:[{id:"npc",name:"Artist",bio:"Painter",type:"npc",privateSocialKinds:["comment"],privateCanon:"SECRET MEMORY"},{id:"kin",name:"Friend",type:"kin",privacy:"private",followersIds:["npc"]}],posts:[{id:"post",author:"kin",text:"new drawing",images:["media"],likes:[],comments:[]}],stories:[],phone:[],receipts:[],autonomy:{enabled:true,background:true,characters:[],rules:[],interval:5,limit:20,comment:true}};
 let calls=0;
 const social=createPrivateSocial({readState:()=>structuredClone(state),save:s=>{state=structuredClone(s);},core:{autoBudget:s=>s.autonomy.limit>0,textTaskEligible:(s,id,kind,target)=>s.autonomy.characters.includes(id)&&kind==="comment"&&target==="post"},authorized:(s,id)=>id==="npc",generate:async(s,id,request,prompt)=>{calls++;assert.match(prompt,/new drawing/);assert.doesNotMatch(prompt,/SECRET MEMORY/);assert.equal(s.receipts.at(-1).status,"pending");return "Love the caption";},apply:(s,t,r,answer)=>{assert.ok(s.autonomy.characters.includes("npc"));s.posts[0].comments.push({author:t.id,text:answer});s.receipts.find(x=>x.id===r).status="done";}});
 state.autonomy.background=false;assert.equal(social.choose(state),undefined);state.autonomy.background=true;
 state.profiles[1].followersIds=[];assert.equal(social.choose(state),undefined);state.profiles[1].followersIds=["npc"];
 state.autonomy.rules=[{id:"kin",blockedPeers:["npc"]}];assert.equal(social.choose(state),undefined);state.autonomy.rules=[];
 state.autonomy.limit=0;assert.equal(social.choose(state),undefined);state.autonomy.limit=20;
 assert.equal(await social.tick(),"Secondary social action handled");assert.equal(state.posts[0].comments[0].author,"npc");assert.deepEqual(state.autonomy.characters,[]);assert.equal(state.receipts[0].status,"done");assert.equal(await social.tick(),"No due secondary activity");assert.equal(calls,1);
});
test("secondary social never selects text-only feed publication or unapproved gallery media",()=>{
 const s={profiles:[{id:"npc",type:"npc",privateSocialKinds:["post","story","gallery_post","pulse"]}],posts:[],stories:[],phone:[{id:"photo",author:"npc",kind:"gallery",image:"img",text:""}],receipts:[],autonomy:{enabled:true,background:true,characters:[],rules:[],interval:5,limit:20,gallery_post:true,pulse:false}};
 const social=createPrivateSocial({core:{autoBudget:()=>true,textTaskEligible:()=>true,audioMedia:()=>false},authorized:()=>true});
 assert.equal(social.choose(s),undefined);
});

test("scheduled secondary chat needs explicit spontaneity, quiet interval and daily cap; can choose silence",async()=>{
 const env={ECHO_PRIVATE_APP_ENABLED:"true",ECHO_PRIVATE_APP_OWNER_ID:"o",ECHO_PRIVATE_APP_UNIVERSE_ID:"u",ECHO_PRIVATE_APP_PROFILE_IDS:"npc",ECHO_PRIVATE_APP_ENDPOINT:"https://example.invalid/text",ECHO_PRIVATE_APP_TOKEN:"x".repeat(40)};
 let s={revision:1,profiles:[{id:"npc",type:"npc",name:"Artist",bio:"Painter",privateTextEnabled:true,privateAutoChat:true,privateAutoChannels:["chat"],privateSpontaneous:true},{id:"me",type:"user",name:"Me"}],chats:[{id:"chat",kind:"dm",members:["npc","me"],messages:[{id:"last",author:"me",text:"hello",source:"manual",at:Date.now()-7200000}]}],receipts:[],autonomy:{enabled:true,background:true,channels:["chat"],rules:[],channelRules:[{id:"chat",spontaneous:true,maxTurns:3}],interval:5,limit:20}};
 let calls=0;
 const bridge=createPrivateChat({env,core:{chatAnchor:c=>c.messages.at(-1)?.id,autoBudget:()=>true,conversationContext:()=> "current conversation"},readState:()=>structuredClone(s),save:n=>{s=structuredClone(n);},fetchImpl:async(_,o)=>{calls++;const p=JSON.parse(o.body);assert.match(p.prompt,/Optional spontaneous turn/);return new Response(JSON.stringify({requestId:p.requestId,profileId:"npc",text:"SKIP"}),{headers:{"content-type":"application/json"}});}});
 s.autonomy.background=false;assert.match(await bridge.autoTick(null,true),/No eligible/);s.autonomy.background=true;
 s.profiles[0].privateSpontaneous=false;assert.match(await bridge.autoTick(null,true),/No eligible/);s.profiles[0].privateSpontaneous=true;
 s.autonomy.channelRules[0].spontaneous=false;assert.match(await bridge.autoTick(null,true),/No eligible/);s.autonomy.channelRules[0].spontaneous=true;
 s.chats[0].messages[0].at=Date.now();assert.match(await bridge.autoTick(null,true),/No eligible/);s.chats[0].messages[0].at=Date.now()-7200000;
 assert.equal(await bridge.autoTick(null,true),"Secondary chose silence");assert.equal(s.chats[0].messages.length,1);assert.equal(s.receipts[0].status,"done");assert.match(await bridge.autoTick(null,true),/No eligible/);assert.equal(calls,1);
});
test("secondary story reply requires authorized existing DM and Pulse can recur after cooldown",()=>{
 const s={profiles:[{id:"npc",type:"npc",privateSocialKinds:["story_reply","pulse"],privateAutoChat:true,privateAutoChannels:["dm"]},{id:"kin",type:"kin"}],chats:[{id:"dm",kind:"dm",members:["npc","kin"],messages:[]}],posts:[],stories:[{id:"story",author:"kin",text:"hello"}],phone:[],receipts:[],autonomy:{enabled:true,background:true,characters:[],channels:["dm"],rules:[],interval:5,limit:20,story_reply:true,pulse:false}};
 const social=createPrivateSocial({core:{autoBudget:()=>true,textTaskEligible:()=>true},authorized:(s,id)=>id==="npc"});
 assert.equal(social.choose(s)?.kind,"story_reply");s.profiles[0].privateAutoChannels=[];assert.equal(social.choose(s),undefined);s.profiles[0].privateAutoChannels=["dm"];s.chats[0].ended=true;assert.equal(social.choose(s),undefined);
 s.autonomy.story_reply=false;s.autonomy.pulse=true;s.receipts.push({author:"npc",kind:"pulse",anchor:"",at:Date.now()-90000000,auto:true,status:"done"});assert.equal(social.choose(s)?.kind,"pulse");
});

const {prepareMedia}=require("./private-extension/private-media.cjs");
test("private visual resolver preserves GIF and video types, checks stored hashes and does not send audio",()=>{
 const core=require("./echo-edition/core.js"),{createHash}=require("node:crypto");
 const photo="data:image/jpeg;base64,"+Buffer.from([255,216,255,217]).toString("base64");
 const gif="data:image/gif;base64,"+Buffer.from("GIF89a").toString("base64");
 const mp4="data:video/mp4;base64,"+Buffer.from("0000ftyp0000").toString("base64");
 for(const [body,mime] of [[photo,"image/jpeg"],[gif,"image/gif"],[mp4,"video/mp4"]]){
  const ref=core.mediaKey(body,createHash("sha256").update(body).digest("hex"));
  const visual=prepareMedia([ref],{core,get:()=>body,enabled:true});
  assert.equal(visual.media?.mimeType,mime);
  assert.equal(prepareMedia([ref],{core,get:()=>photo+"bad",enabled:true}).media,undefined);
  assert.equal(prepareMedia([ref],{core,get:()=>{throw Error("must not read");},enabled:false}).media,undefined);
 }
 assert.equal(prepareMedia(["data:audio/wav;base64,QUJDRA=="],{core,get:()=>{throw Error("must not read");},enabled:true}).media,undefined);
});
test("private transport passes optional real media only to the authorized endpoint",async()=>{
 const media={mimeType:"image/gif",base64:"R0lGODlh"};
 let calls=0;
 const transport=require("./private-extension/secondary-transport.cjs").createSecondaryTransport({endpoint:"https://example.invalid/text",token:"x".repeat(40),fetchImpl:async(_,o)=>{calls++;const p=JSON.parse(o.body);assert.deepEqual(p.media,media);return new Response(JSON.stringify({requestId:"r",profileId:"npc",text:"response"}),{headers:{"content-type":"application/json"}});}});
 const p={ownerId:"o",universeId:"u",profileId:"npc",requestId:"r",prompt:"describe only supplied evidence"};
 assert.equal(await transport({...p,media}),"response");
 await assert.rejects(transport({...p,media:{mimeType:"text/html",base64:"R0lGODlh"}}));assert.equal(calls,1);
});

test("private voice media requires explicit audio opt-in and preserves audio MIME",()=>{
 const core=require("./echo-edition/core.js"),{createHash}=require("node:crypto");
 const body="data:audio/wav;base64,"+Buffer.from("RIFF0000WAVE").toString("base64");
 const ref=core.mediaKey(body,createHash("sha256").update(body).digest("hex"));
 let reads=0;const get=()=>{reads++;return body;};
 assert.equal(prepareMedia([ref],{core,get,enabled:true}).media,undefined);
 assert.equal(reads,0);
 assert.equal(prepareMedia([ref],{core,get,enabled:true,audioEnabled:true}).media?.mimeType,"audio/wav");
 assert.equal(reads,1);
 assert.equal(prepareMedia([ref],{core,get,enabled:false,audioEnabled:true}).media,undefined);
 assert.equal(reads,1);
});

const {createPrivateGeneration}=require("./private-extension/private-generation.cjs");
test("private generation obeys pause and permission, saves photos privately and never requests a native Kin",async()=>{
 let s={revision:1,profiles:[{id:"npc",type:"npc",privateGeneratePhoto:true,privatePhotoPrompt:"A fictional studio portrait"},{id:"kin",type:"kin",privateGeneratePhoto:true,privatePhotoPrompt:"wrong"}],autonomy:{enabled:false,background:true,interval:5,rules:[],channels:[]},receipts:[],phone:[],chats:[]};
 let calls=0;
 const gen=createPrivateGeneration({readState:()=>structuredClone(s),save:n=>{s=structuredClone(n);},core:{MAX:300,autoBudget:()=>true,inlineVisualOk:()=>true,visualFormat:()=>"jpg"},authorized:(s,id)=>id==="npc",photoEnabled:true,generate:async p=>{calls++;assert.equal(p.id,"npc");assert.equal(p.output,"photo");assert.equal(s.receipts.at(-1).status,"pending");return "data:image/jpeg;base64,/9j/2Q==";},store:()=>"media-ref"});
 assert.equal(gen.choose(s),undefined);s.autonomy.enabled=true;
 assert.equal(await gen.tick(),"Secondary media saved");assert.equal(s.phone[0].share,"private");assert.equal(s.receipts[0].status,"done");assert.equal(await gen.tick(),"No due secondary generation");assert.equal(calls,1);
});
test("private generated voice attaches only to the authorized character's existing auto reply",async()=>{
 let s={revision:1,profiles:[{id:"npc",type:"npc",privateGenerateVoice:true,privateVoiceId:"echo-m-01",privateAutoChat:true,privateAutoChannels:["dm"]},{id:"me",type:"user"}],autonomy:{enabled:true,background:true,interval:5,rules:[],channels:["dm"]},receipts:[],phone:[],chats:[{id:"dm",kind:"dm",members:["npc","me"],messages:[{id:"m",author:"npc",source:"auto",text:"*smiles* Hello."}]}]};
 const gen=createPrivateGeneration({readState:()=>structuredClone(s),save:n=>{s=structuredClone(n);},core:{MAX:300,autoBudget:()=>true,inlineVisualOk:()=>true,audioMedia:()=>true},authorized:(s,id)=>id==="npc",voiceEnabled:true,generate:async p=>{assert.equal(p.prompt,"Hello.");assert.equal(p.voiceId,"echo-m-01");return "data:audio/wav;base64,UklGRg==";},store:()=>"clip-ref"});
 s.autonomy.rules=[{id:"me",blockedPeers:["npc"]}];assert.equal(gen.choose(s),undefined);s.autonomy.rules=[];
 assert.equal(await gen.tick(),"Secondary media saved");assert.equal(s.chats[0].messages.length,1);assert.deepEqual(s.chats[0].messages[0].images,["clip-ref"]);
});

test("generated photos require extra opt-in for social distribution and honor later revocation",async()=>{
 let s={revision:1,profiles:[{id:"npc",type:"npc",privateGeneratePhoto:true,privatePhotoPrompt:"An approved studio scene",privatePhotoShare:"either",privatePhotoStoryAudience:"close",privateSocialKinds:["gallery_story"]}],autonomy:{enabled:true,background:true,interval:5,rules:[],channels:[],characters:[],gallery_post:true,gallery_story:true},receipts:[],phone:[],chats:[],posts:[],stories:[]};
 const core={MAX:300,autoBudget:()=>true,inlineVisualOk:()=>true,visualFormat:()=>"jpg",audioMedia:()=>false,textTaskEligible:()=>true};
 const auth=(s,id)=>id==="npc";
 const gen=createPrivateGeneration({readState:()=>structuredClone(s),save:n=>{s=structuredClone(n);},core,authorized:auth,photoEnabled:true,generate:async()=>"data:image/jpeg;base64,/9j/2Q==",store:()=>"media-ref"});
 assert.equal(await gen.tick(),"Secondary media saved");assert.equal(s.phone[0].share,"story");assert.equal(s.phone[0].storyAudience,"close");assert.equal(s.phone[0].privateGenerated,true);
 s.receipts=[];const social=createPrivateSocial({core,authorized:auth});assert.equal(social.choose(s)?.kind,"gallery_story");
 s.profiles[0].privatePhotoShare="private";assert.equal(social.choose(s),undefined);
});

test("private runtime validates actual persisted settings and supports secondary blocking rules",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-private-schema-"));
 try{
  const out=path.join(root,"app");buildPrivate(out);
  const privateCore=require(path.join(out,"core.js")),publicCore=require("./echo-edition/core.js");
  const s=privateCore.validate(privateCore.empty());s.profiles.push({id:"npc",name:"Fictional artist",bio:"Synthetic test",type:"npc",privateTextEnabled:true,privatePersonality:"Dry humor",privateAutoChannels:[],privateSocialKinds:["pulse"]},{id:"peer",name:"Peer",bio:"",type:"user"});
  s.autonomy.rules.push({id:"npc",disabled:["chat"],blockedPeers:["peer"]});
  s.receipts.push({id:"r",author:"npc",kind:"private_media",anchor:"photo",auto:true,at:Date.now(),status:"done"});
  assert.doesNotThrow(()=>privateCore.validate(structuredClone(s)));
  assert.throws(()=>publicCore.validate(structuredClone(s)));
  const invalid=structuredClone(s);invalid.profiles[0].privateSocialKinds=["unknown"];assert.throws(()=>privateCore.validate(invalid),/Invalid private character settings/);
  invalid.profiles[0].privateSocialKinds=[];invalid.profiles[0].privateCanon="a".repeat(3001);assert.throws(()=>privateCore.validate(invalid),/Invalid private character settings/);
  invalid.profiles[0].privateCanon="";invalid.profiles[0].privateGeneratePhoto="true";assert.throws(()=>privateCore.validate(invalid),/Invalid private character settings/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

const {prepareState,restoreFresh}=require("./private-extension/private-restore.cjs");
test("restore keeps distinct fictional identities and verifies all media before saving into empty installation",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-private-restore-"));
 try{
  const out=path.join(root,"app");buildPrivate(out);const core=require(path.join(out,"core.js"));
  const source=core.validate(core.empty());source.world="Synthetic rehearsal";
  source.profiles.push({id:"npc",name:"Artist",bio:"",type:"npc",privateTextEnabled:true},{id:"me",name:"Owner",bio:"",type:"user"});
  const image="data:image/jpeg;base64,/9j/2Q==",ref=core.mediaKey(image,require("node:crypto").createHash("sha256").update(image).digest("hex"));
  source.posts.push({id:"post",author:"npc",text:"Studio",at:1000,source:"manual",images:[ref],likes:[],comments:[]});
  source.autonomy.enabled=true;source.autonomy.background=true;
  const candidate=prepareState(source,core),stage="restore-"+candidate.sha256+".json",input={stage,confirm:"RESTORE_EMPTY_PRIVATE_INSTANCE"};
  let dest=core.validate(core.empty()),writes=0,body=image;
  const opts={core,readState:()=>structuredClone(dest),get:key=>key===stage?candidate.json:body,save:s=>{dest=structuredClone(s);writes++;},attachedIds:()=>new Set(),input};
  assert.throws(()=>restoreFresh({...opts,input:{stage}}),/confirmation/);
  body="wrong";assert.throws(()=>restoreFresh(opts),/corrupt/);assert.equal(writes,0);
  body=image;const report=restoreFresh(opts);assert.equal(report.counts.profiles,2);assert.equal(report.counts.media,1);assert.equal(dest.autonomy.enabled,false);assert.equal(dest.autonomy.background,false);assert.equal(dest.posts[0].author,"npc");assert.equal(writes,1);
  assert.throws(()=>restoreFresh(opts),/empty destination/);assert.equal(writes,1);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("private migration refuses overflow and pending generation rather than dropping records",()=>{
 const core=require("./echo-edition/core.js"),s=core.validate(core.empty());
 s.profiles.push({id:"npc",name:"Artist",bio:"",type:"npc"});s.receipts.push({id:"r",author:"npc",kind:"post",anchor:"",at:1000,auto:true,status:"pending"});
 assert.throws(()=>prepareState(s,core),/archived separately/);
 s.receipts=[];s.posts=Array.from({length:core.MAX_CONTENT+1},(_,i)=>({id:"post"+i,author:"npc",text:"Example",at:1000,source:"manual",likes:[],comments:[]}));
 assert.throws(()=>prepareState(s,core));assert.equal(s.posts.length,core.MAX_CONTENT+1);
});

const {convertLegacy}=require("./private-extension/legacy-converter.cjs");
test("legacy conversion preserves two fictional aliases sharing one native Kin and exact DM ownership",()=>{
 const core=require("./echo-edition/core.js");
 const character=(id,name)=>({id,name,bio:"",handle:id,location:"",privateAccount:true});
 const source={version:1,primaryCharacterId:"me",creatorSetup:{universeName:"Synthetic"},characters:[character("me","Owner"),character("first","First"),character("second","Second")],follows:{},posts:[],stories:[],comments:[],messages:[{id:"m",threadId:"dm",senderId:"first",recipientId:"me",text:"Hello",createdAt:"2026-01-01T00:00:00Z"}]};
 const selection=[{sourceId:"me",type:"user"},{sourceId:"first",type:"kin",nativeKinId:"native-123"},{sourceId:"second",type:"kin",nativeKinId:"native-123"}];
 const result=convertLegacy({source,selection,media:{}},core);
 assert.equal(result.state.profiles.length,3);assert.notEqual(result.state.profiles[1].id,result.state.profiles[2].id);assert.equal(result.state.profiles[1].nativeKinId,result.state.profiles[2].nativeKinId);assert.equal(result.state.chats[0].messages[0].author,result.state.profiles[1].id);assert.equal(result.state.autonomy.enabled,false);
 assert.equal(result.report.validationError,null);
 source.stories.push({id:"st",authorId:"first",caption:"Private story",createdAt:"2026-01-01T00:00:00Z",image:"unknown"});
 const review=convertLegacy({source,selection,media:{}},core);assert.equal(review.state.stories.length,0);assert.equal(review.report.ready,false);assert.ok(review.report.issues.some(x=>x.id==="st"));
});

test("legacy group and scene conversion preserves roster, author, chronology and rejects narrowed audiences",()=>{
 const core=require("./echo-edition/core.js"),character=id=>({id,name:id,handle:id,bio:"",location:""});
 const source={version:1,primaryCharacterId:"me",characters:["me","a","b"].map(character),groups:[{id:"g",name:"Group",participantIds:["me","a","b"]}],groupMessages:[{id:"m2",groupId:"g",senderId:"b",text:"Second",createdAt:"2026-01-01T00:01:00Z"},{id:"m1",groupId:"g",senderId:"a",text:"First",createdAt:"2026-01-01T00:00:00Z"}],scenes:[{id:"s",title:"Studio",participantIds:["me","a","b"],status:"ended",premise:"Rehearsal"}],sceneEvents:[{id:"e",sceneId:"s",actorId:"a",text:"Private",visibility:"private",audienceIds:["a"],createdAt:"2026-01-01T00:00:00Z"}],characterGallery:[{id:"p",characterId:"a",mediaRef:"photo",description:"Studio",placement:"both",createdAt:"2026-01-01T00:00:00Z"}]};
 const selection=[{sourceId:"me",type:"user"},{sourceId:"a",type:"npc"},{sourceId:"b",type:"npc"}],media={photo:"data:image/jpeg;base64,/9j/2Q=="};
 const result=convertLegacy({source,selection,media},core);
 assert.equal(result.state.chats.length,1);assert.deepEqual(result.state.chats[0].members,["me","a","b"]);assert.deepEqual(result.state.chats[0].messages.map(m=>m.id),["m1","m2"]);
 assert.equal(result.state.phone[0].share,"private");assert.equal(result.report.ready,false);assert.ok(result.report.issues.some(i=>i.id==="e"));assert.equal(result.report.validationError,null);
 source.sceneEvents[0].visibility="participants";source.sceneEvents[0].audienceIds=[];
 const safe=convertLegacy({source,selection,media},core);assert.equal(safe.state.chats.find(c=>c.id==="s").ended,true);
 const reduced=convertLegacy({source,selection:selection.slice(0,2),media},core);assert.equal(reduced.state.chats.length,0);
});

test("legacy personal records and audio stay scoped, preserve lyrics, and reject incompatible media",()=>{
 const core=require("./echo-edition/core.js");
 const character=id=>({id,name:id,handle:id,bio:"",location:""});
 const source={version:1,primaryCharacterId:"me",characters:["me","a","b"].map(character),phoneSecret:[{characterId:"a",entries:[{id:"d",folderId:"diary",text:"Only A knows",createdAt:"2026-01-01T00:00:00Z"},{id:"x",folderId:"custom",text:"Hidden",createdAt:"2026-01-01T00:00:00Z"}]}],memoryArchive:[{id:"m",characterId:"b",content:"B's memory",createdAt:"2026-01-01T00:00:00Z"}],pulsePosts:[{id:"p",characterId:"a",text:"Studio day",date:"2026-01-01T00:00:00Z"}],musicLibrary:[{id:"song",characterId:"a",title:"Synthetic",artistName:"Demo",audioPath:"audio",coverPath:"cover",trackDetails:{lyrics:"[00:01]Example line",credits:"Demo — vocals"},createdAt:"2026-01-01T00:00:00Z"}]};
 const selection=[{sourceId:"me",type:"user"},{sourceId:"a",type:"npc"},{sourceId:"b",type:"npc"}];
 const result=convertLegacy({source,selection,media:{audio:"data:audio/wav;base64,UklGRg==",cover:"data:image/jpeg;base64,/9j/2Q=="}},core);
 assert.equal(result.state.journal[0].author,"a");assert.equal(result.state.journal[0].text,"Only A knows");assert.equal(result.state.phone.find(e=>e.kind==="memories").author,"b");assert.equal(result.state.phone.find(e=>e.kind==="pulse").author,"a");assert.equal(result.state.musicLibrary[0].lyrics,"[00:01]Example line");assert.equal(result.report.validationError,null);assert.equal(result.report.ready,false);assert.ok(result.report.issues.some(i=>i.id==="x"));
 const missing=convertLegacy({source,selection,media:{}},core);assert.equal(missing.state.musicLibrary.length,0);assert.ok(missing.report.issues.some(i=>i.id==="song"));
});

test("legacy Song DNA and official video links use exact contributor and imported publication",()=>{
 const core=require("./echo-edition/core.js"),source={version:1,primaryCharacterId:"me",characters:[{id:"me",name:"Owner",handle:"owner",bio:"",location:""}],posts:[{id:"video-post",authorId:"me",image:"video",caption:"Official video",location:"",likes:[],createdAt:"2026-01-01T00:00:00Z"}],musicLibrary:[{id:"song",characterId:"me",title:"Synthetic",artistName:"Demo Band",audioPath:"audio",trackDetails:{credits:"Alex — guitar",officialVideoPaths:["video"]},dnaPortraits:{alex:"portrait"},createdAt:"2026-01-01T00:00:00Z"}]};
 const selection=[{sourceId:"me",type:"user"}],media={audio:"data:audio/wav;base64,UklGRg==",portrait:"data:image/jpeg;base64,/9j/2Q==",video:"data:video/mp4;base64,AAAA"};
 const r=convertLegacy({source,selection,media},core);
 assert.equal(r.state.musicLibrary[0].dna[0].name,"Alex");assert.equal(r.state.musicLibrary[0].dna[0].roles,"guitar");assert.deepEqual(r.state.musicLibrary[0].privateVideoPosts,["video-post"]);assert.equal(r.state.posts.length,1);
 source.posts.push({...source.posts[0],id:"duplicate"});const duplicate=convertLegacy({source,selection,media},core);assert.equal(duplicate.state.musicLibrary[0].privateVideoPosts,undefined);assert.equal(duplicate.report.ready,false);
});
test("private character recall needs approval, relevance, matching owner and matching DM peer",()=>{
 const {characterMemory}=require("./private-extension/private-chat.cjs");
 const state={profiles:[{id:"a",name:"A",privateRecallIds:["own","target","other"]},{id:"b",name:"B"},{id:"c",name:"C"}],phone:[{id:"own",author:"a",kind:"memories",text:"Studio rehearsal remembered",at:1},{id:"target",author:"a",kind:"memories",privateRecallPeer:"b",text:"Studio rehearsal secret",at:2},{id:"other",author:"b",kind:"memories",text:"Studio rehearsal other person",at:3},{id:"unapproved",author:"a",kind:"memories",text:"Studio rehearsal unapproved",at:4}]};
 const chat={kind:"dm",members:["a","b"],messages:[{author:"b",text:"studio rehearsal"}]};
 const read=c=>JSON.parse(characterMemory(state,c,"a")).approvedRelevantPersonalMemories;
 assert.deepEqual(read(chat),["Studio rehearsal secret","Studio rehearsal remembered"]);
 assert.deepEqual(read({...chat,members:["a","c"]}),["Studio rehearsal remembered"]);
 assert.deepEqual(read({...chat,kind:"group",members:["a","b","c"]}),["Studio rehearsal remembered"]);
 assert.deepEqual(read({...chat,messages:[{author:"b",text:"hello"}]}),[]);
});

test("private build preserves full-length custom diary folders and explicit podcast episodes",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-secret-podcast-"));
 try{
  const out=path.join(root,"app");buildPrivate(out);const core=require(path.join(out,"core.js"));
  const at="2026-01-01T00:00:00Z",long="Private entry ".repeat(260);
  const source={version:1,primaryCharacterId:"me",characters:[{id:"me",name:"Owner",handle:"owner",bio:"",location:""},{id:"a",name:"Artist",handle:"artist",bio:"",location:""}],phoneSecret:[{characterId:"a",folders:[{id:"diary",name:"Private Diary"},{id:"custom",name:"Letters to myself"}],entries:[{id:"entry",folderId:"custom",text:long,title:"Letter",mood:"Quiet",date:"2026-01-01",signature:"A",createdAt:at,updatedAt:at}]}],musicLibrary:[{id:"episode",characterId:"a",kind:"podcast",sequence:true,title:"Studio notes",artistName:"Artist",audioPath:"audio",createdAt:at,trackDetails:{transcript:"First conversation",credits:"Artist — host"}}]};
  const result=convertLegacy({source,selection:[{sourceId:"me",type:"user"},{sourceId:"a",type:"npc"}],media:{audio:["data:audio/mpeg;base64,SUQz","data:audio/mpeg;base64,SUQzAA=="]}},core);
  assert.equal(result.report.validationError,null);
  const profile=result.state.profiles.find(p=>p.id==="a");assert.equal(profile.privateSecretArchive.entries[0].text,long);assert.equal(profile.privateSecretArchive.entries[0].signature,"A");assert.equal(result.state.profiles[0].privateSecretArchive,undefined);assert.equal(result.state.journal.length,0);
  assert.equal(result.state.musicLibrary[0].kind,"podcast");assert.equal(result.state.musicLibrary[0].sequence,true);assert.equal(result.state.musicLibrary[0].lyrics,"First conversation");assert.equal(result.state.musicLibrary[0].parts.length,2);
  profile.privateSecretArchive.entries[0].folderId="missing";assert.throws(()=>core.validate(result.state),/Invalid private secret archive/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("offline legacy media prep keeps original bytes, rejects traversal and splits long clips",()=>{
 const {prepareMedia,durationOk,compatible}=require("./prepare-legacy-media.cjs"),{spawnSync}=require("node:child_process");
 assert.equal(durationOk(60,60.1),true);assert.equal(durationOk(60,50),false);assert.equal(compatible("video/mp4",Buffer.from("0000ftyp0000")),true);
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-media-local-"));
 try{
  const input=path.join(root,"source");fs.mkdirSync(input);fs.writeFileSync(path.join(root,"outside"),"outside");
  assert.throws(()=>prepareMedia([{ref:"bad",file:"../outside",kind:"photo"}],input,path.join(root,"bad")),/Invalid local mapping/);
  const check=spawnSync("ffmpeg",["-version"]);if(check.error||check.status!==0)return;
  const video=path.join(input,"long.mp4");
  const generated=spawnSync("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","color=c=black:s=64x64:r=1:d=61","-c:v","libx264","-pix_fmt","yuv420p",video],{timeout:30000});assert.equal(generated.status,0);
  const before=fs.readFileSync(video);
  const result=prepareMedia([{ref:"long",file:"long.mp4",kind:"video"}],input,path.join(root,"output"));
  assert.equal(result[0].status,"prepared");assert.deepEqual(fs.readFileSync(video),before);const manifest=JSON.parse(fs.readFileSync(path.join(root,"output","media.json"),"utf8")).long;assert.equal(manifest.kind,"full-mp4");assert.deepEqual(Buffer.concat(manifest.parts.map(x=>Buffer.from(x.split(",")[1],"base64"))),before);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("full music video reconstructs exact bytes and rejects tampering before restore",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-full-video-"));
 try{
  const out=path.join(root,"app");buildPrivate(out);const core=require(path.join(out,"core.js")),hash=x=>require("node:crypto").createHash("sha256").update(x).digest("hex"),{checkFiles}=require("./private-extension/private-restore.cjs");
  const bytes=Buffer.from("0000ftyporiginal soundtrack and image data"),parts=[bytes.subarray(0,12),bytes.subarray(12)].map(b=>"data:video/mp4;base64,"+b.toString("base64"));
  const source={version:1,primaryCharacterId:"me",characters:[{id:"me",name:"Owner",bio:"",handle:"owner",location:""}],posts:[{id:"p",authorId:"me",image:"v",caption:"Official",location:"",createdAt:"2026-01-01T00:00:00Z"}],musicLibrary:[{id:"song",characterId:"me",title:"Song",artistName:"Demo",audioPath:"a",createdAt:"2026-01-01T00:00:00Z",trackDetails:{officialVideoPaths:["v"]}}]};
  const result=convertLegacy({source,selection:[{sourceId:"me",type:"user"}],media:{v:{kind:"full-mp4",bytes:bytes.length,sha256:hash(bytes),parts},a:"data:audio/wav;base64,UklGRg=="}},core);
  assert.equal(result.report.validationError,null);const video=result.state.musicLibrary[0].privateFullVideos[0];assert.equal(video.author,"me");assert.equal(video.parts.length,2);assert.equal(result.state.posts.length,0);assert.equal(result.report.ready,false);assert.equal(core.mediaRefs(result.state).size,3);
  checkFiles(result.state,core,ref=>result.files.get(ref));video.sha256="0".repeat(64);assert.throws(()=>checkFiles(result.state,core,ref=>result.files.get(ref)),/checksum/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("private readiness uses only scoped GET and exposes no credentials or conversation contents",async()=>{
 const {checkSecondary}=require("./private-extension/secondary-transport.cjs");
 const cfg={endpoint:"https://example.invalid/ai-engine/private-app/text",token:"x".repeat(40),ownerId:"owner",universeId:"universe"};
 let calls=0;const flags={version:1,authenticated:true,schemaReady:true,textConfigured:true,mediaEnabled:false,audioEnabled:false,generationEnabled:false,providerCalls:0};
 const result=await checkSecondary({...cfg,fetchImpl:async(url,options)=>{calls++;assert.equal(options.method,"GET");assert.equal(options.redirect,"error");assert.equal(options.body,undefined);assert.equal(options.headers["X-Echo-Owner"],"owner");assert.equal(options.headers.Authorization,"Bearer "+cfg.token);return new Response(JSON.stringify({...flags,unexpected:"not returned"}),{headers:{"content-type":"application/json"}});}});
 assert.equal(calls,1);assert.equal(result.authenticated,true);assert.equal(result.schemaReady,true);assert.equal(result.unexpected,undefined);assert.ok(!JSON.stringify(result).includes(cfg.token));
 await assert.rejects(()=>checkSecondary({...cfg,fetchImpl:async()=>new Response(JSON.stringify({...flags,providerCalls:1}),{headers:{"content-type":"application/json"}})}),/Invalid readiness/);
});

test("private synthetic preview builds offline without credentials and does not alter public source",()=>{
 const {buildPreview}=require("./private-preview.cjs"),root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-private-preview-"));
 try{
  const result=buildPreview(path.join(root,"candidate")),html=fs.readFileSync(result.preview,"utf8");
  assert.match(html,/ECHO privado/);assert.match(html,/echo-private-synthetic-v1/);assert.match(html,/demo-secondary/);assert.match(html,/private_readiness/);assert.match(html,/Carpetas importadas/);assert.match(html,/simulación local/);
  assert.ok(!fs.existsSync(path.join(result.app,"preview.cjs")));assert.ok(!fs.existsSync(path.join(result.app,"universe.json")));
  assert.throws(()=>buildPreview(path.join(root,"candidate")));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("official Kindroid bridge grant is exact, scoped, private and uses host secret placeholder",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-kindroid-grant-"));
 try{
  const out=path.join(root,"private");buildPrivate(out,{bridgeHost:"bridge.example.invalid"});
  const m=JSON.parse(fs.readFileSync(path.join(out,"kin.json"),"utf8")),main=fs.readFileSync(path.join(out,"main.js"),"utf8");
  assert.ok(m.grants.includes("net:bridge.example.invalid"));assert.ok(m.grants.includes("secret:echobridge@bridge.example.invalid"));assert.match(main,/\{\{secret:echobridge\}\}/);assert.match(main,/private-connection\.json/);
  assert.equal(require("node:child_process").spawnSync(process.execPath,["--check",path.join(out,"main.js")]).status,0);
  assert.throws(()=>buildPrivate(path.join(root,"invalid"),{bridgeHost:"https://bridge.example.invalid/path"}));
  const publicDir=path.join(root,"public");buildPublic(publicDir);assert.ok(!fs.readFileSync(path.join(publicDir,"kin.json"),"utf8").includes("echobridge"));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("legacy story audience normalization and highlights preserve viewer permissions",()=>{
 const fs=require("node:fs"),path=require("node:path"),core=require("./echo-edition/core.js");
 const route=fs.readFileSync(path.join(__dirname,"../../artifacts/api-server/src/routes/private-migration-export.ts"),"utf8");
 const start=route.indexOf("  function storyAudience(st:Row){"),end=route.indexOf("\n  const posts=",start);
 assert.ok(start>=0&&end>start);
 const normalize=new Function("closeLists","inScope",route.slice(start,end).replace("st:Row","st")+"\nreturn storyAudience;")({me:["friend","newfriend"]},id=>["me","friend","newfriend","outsider"].includes(id));
 const base={authorId:"me",caption:"Example",createdAt:"2026-01-01T00:00:00Z"};
 const normal={...base,id:"normal",image:"normalPhoto"},close={...base,id:"close",image:"closePhoto",closeFriendsOnly:true,allowedViewerIds:["friend","outsider"]},unknown={...base,id:"unknown",image:"closePhoto",closeFriendsOnly:true,allowedViewerIds:"bad"};
 const source={version:1,primaryCharacterId:"me",characters:["me","friend","newfriend","outsider"].map(id=>({id,name:id,handle:id,bio:"",location:""})),closeFriends:{me:["friend","newfriend"]},stories:[normal,close,unknown].map(st=>({...st,...normalize(st)})),highlights:[{id:"h",authorId:"me",title:"Archive",storyIds:["normal","close"],coverStoryId:"close"},{id:"bad",authorId:"me",title:"Unresolved",storyIds:["unknown"]}]};
 assert.deepEqual(normalize(normal),{audience:"all"});assert.deepEqual(normalize(close),{audience:"close",audienceIds:["friend"]});assert.equal(normalize(unknown).audience,"unresolved");
 const result=convertLegacy({source,selection:source.characters.map(c=>({sourceId:c.id,type:c.id==="me"?"user":"npc"})),media:{normalPhoto:"data:image/jpeg;base64,/9j/2Q==",closePhoto:"data:image/jpeg;base64,/9j/4AA="}},core);
 assert.equal(result.report.validationError,null);assert.equal(result.state.stories.length,2);assert.equal(result.state.profiles[0].highlights.length,1);
 const [open,restricted]=result.state.stories;assert.equal(core.canSeeStory(result.state,open,"outsider"),true);assert.equal(core.canSeeStory(result.state,restricted,"friend"),true);assert.equal(core.canSeeStory(result.state,restricted,"newfriend"),false);assert.equal(core.canSeeStory(result.state,restricted,"outsider"),false);
 const screen=fs.readFileSync(path.join(__dirname,"echo-edition/screen/app.js"),"utf8"),i=screen.indexOf("function highlightCover("),j=screen.indexOf("function highlightEdit(",i);
 const cover=new Function("canSeeStory","sharedStoryPost",screen.slice(i,j)+"return highlightCover;")(core.canSeeStory,core.sharedStoryPost);
 const p=result.state.profiles[0],h=p.highlights[0];assert.equal(cover(result.state,p,h,"outsider"),open.images[0]);assert.equal(cover(result.state,p,h,"friend"),restricted.images[0]);
 assert.ok(result.report.issues.some(x=>x.id==="unknown"));assert.ok(result.report.issues.some(x=>x.id==="bad"));
});

test("offline chunk review preserves over 2 MB of history, UTF-8 and old snapshot on failure",()=>{
 const {prepareChunks,restoreChunks,reviewCommit,CHUNK_BYTES}=require("./private-extension/state-chunks-review.cjs");
 const state={revision:1,chats:[{id:"long",messages:Array.from({length:4000},(_,i)=>({id:"m"+i,text:"🖤 café 漢字 ".repeat(40)}))}],posts:[{id:"p1",savedBy:["me"]}]};
 assert.ok(Buffer.byteLength(JSON.stringify(state))>2000000);
 const files=new Map();let current=null,writes=0;
 const options={get:ref=>files.get(ref),put:(ref,body)=>{files.set(ref,body);writes++;},commit:m=>{current=m;}};
 const old=reviewCommit(state,options);assert.deepEqual(restoreChunks(old,options.get),state);assert.ok(old.parts.every(x=>x.bytes<=CHUNK_BYTES));
 const count=writes;reviewCommit(state,options);assert.equal(writes,count);
 const next={...state,revision:2,posts:[...state.posts,{id:"p2"}]},draft=prepareChunks(next);
 assert.throws(()=>reviewCommit(next,{...options,put:()=>{throw Error("Disk full");}}),/Disk full/);assert.equal(current.sha256,old.sha256);assert.deepEqual(restoreChunks(current,options.get),state);
 assert.throws(()=>restoreChunks(draft.manifest,()=>null),/Missing or corrupt/);
 assert.throws(()=>restoreChunks(old,ref=>files.get(ref)+"x"),/Missing or corrupt/);
 assert.throws(()=>restoreChunks({...old,parts:[...old.parts].reverse()},options.get),/checksum/);
 const tiny=prepareChunks({revision:3,text:"ñ🖤漢"},4);assert.deepEqual(restoreChunks(tiny.manifest,ref=>tiny.files.get(ref)),{revision:3,text:"ñ🖤漢"});
});

test("record pages isolate chat appends from unrelated stored history",()=>{
 const {pack,unpack,PAGE}=require("./private-extension/state-record-pages-review.cjs");
 const state={revision:1,profiles:[{id:"a",name:"Nela"}],posts:Array.from({length:75},(_,i)=>({id:"p"+i,text:"Photo 🖤"})),chats:[{id:"one",messages:Array.from({length:181},(_,i)=>({id:"m"+i,text:"Texto ñ 🖤 "+i})),title:"One"},{id:"two",messages:Array.from({length:125},(_,i)=>({id:"n"+i,text:"Other "+i})),title:"Two"}],stories:[]};
 const first=pack(state);assert.deepEqual(unpack(first.manifest,k=>first.files.get(k)),state);
 const next=structuredClone(state);next.revision++;next.chats[0].messages.push({id:"new",text:"Latest"});
 const second=pack(next);assert.deepEqual(unpack(second.manifest,k=>second.files.get(k)),next);
 const one=m=>m.sections.find(s=>s.id==="one"),two=m=>m.sections.find(s=>s.id==="two"),posts=m=>m.sections.find(s=>s.key==="posts");
 assert.deepEqual(one(first.manifest).pages.slice(0,3),one(second.manifest).pages.slice(0,3));
 assert.notDeepEqual(one(first.manifest).pages.at(-1),one(second.manifest).pages.at(-1));
 assert.deepEqual(two(first.manifest),two(second.manifest));assert.deepEqual(posts(first.manifest),posts(second.manifest));
 assert.equal([...second.files.keys()].filter(k=>!first.files.has(k)).length,2);
 const broken=structuredClone(second.manifest);broken.sections.find(s=>s.id==="one").count++;
 assert.throws(()=>unpack(broken,k=>second.files.get(k)),/Wrong page length/);
 assert.equal(PAGE,60);
});

test("record storage adapter verifies writes, refuses stale updates and leaves prior snapshot readable",()=>{
 const {INDEX,readSnapshot,saveSnapshot}=require("./private-extension/state-storage-adapter-review.cjs");
 const files=new Map(),io={get:k=>files.get(k)??null,put:(k,v)=>files.set(k,v),compareAndSwap:(k,old,next)=>{if((files.get(k)??null)!==old)return false;files.set(k,next);return true;}};
 const state={revision:1,chats:[{id:"one",messages:Array.from({length:1800},(_,i)=>({id:"m"+i,text:"ñ 🖤 ".repeat(150)}))}],posts:[{id:"p",text:"Photo"}]};
 const validate=s=>{assert.ok(Array.isArray(s.chats));};
 assert.ok(Buffer.byteLength(JSON.stringify(state))>2000000);
 assert.throws(()=>saveSnapshot({...io,compareAndSwap:undefined},state,0,validate),/Atomic index/);
 const first=saveSnapshot(io,state,0,validate);assert.deepEqual(readSnapshot(io),state);
 const old=files.get(INDEX),next=structuredClone(state);next.revision=2;next.chats[0].messages.push({id:"new",text:"Hello"});
 assert.throws(()=>saveSnapshot({...io,put:()=>{throw Error("Quota exceeded");}},next,1,validate),/Quota exceeded/);
 assert.equal(files.get(INDEX),old);assert.deepEqual(readSnapshot(io),state);
 assert.throws(()=>saveSnapshot({...io,compareAndSwap:()=>false},next,1,validate),/Revision conflict/);
 assert.equal(files.get(INDEX),old);assert.deepEqual(readSnapshot(io),state);
 const second=saveSnapshot(io,next,1,validate);assert.deepEqual(readSnapshot(io),next);assert.ok(second.bytes<first.bytes/10);
 assert.throws(()=>saveSnapshot(io,next,1,validate),/Revision conflict/);
 assert.deepEqual(readSnapshot(io,old),state);
});

test("private synthetic storage probe verifies >2 MB without touching universe and cleans failures",()=>{
 const {probe}=require("./private-extension/private-storage-probe.cjs");
 const files=new Map([["universe.json","original"]]),id="12345678-1234-1234-1234-123456789abc",calls=[];
 const io={get:(k,missing)=>{if(files.has(k))return files.get(k);if(missing)return null;throw Error("not found");},command:(args,body)=>{const [,op,k]=args;calls.push(k);assert.ok(k.startsWith("echo-storage-probe-"+id));if(op==="put")files.set(k,body);else if(op==="rm")files.delete(k);else throw Error("unexpected command");return {status:0};},makeId:()=>id,input:{confirm:"CHECK_SYNTHETIC_STORAGE"}};
 assert.throws(()=>probe({...io,input:{}}),/confirmation/);assert.equal(calls.length,0);
 const good=probe(io);assert.equal(good.verified,true);assert.equal(good.largestFileBytes,2200000);assert.deepEqual([...files],[["universe.json","original"]]);
 const bad=probe({...io,command:(args,body)=>{const r=io.command(args,body);if(args[1]==="put"&&args[2].endsWith("small.txt"))return {status:1};return r;}});
 assert.equal(bad.verified,false);assert.deepEqual(bad.cleanupPending,[]);assert.deepEqual([...files],[["universe.json","original"]]);
});

test("review-bound private staging supports large metadata and rejects missing video blocks before restore",()=>{
 const {assemble}=require("./migration-tools/assemble.cjs"),{prepareState,restoreFresh,digest}=require("./private-extension/private-restore.cjs"),core=require("./echo-edition/core.js"),root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-stage-"));
 try{
 const candidate=core.validate(core.empty());candidate.world="Pretty Violence";candidate.profiles.push({id:"a",name:"A",bio:"",type:"user"},{id:"b",name:"B",bio:"",type:"npc"});
 const body="data:video/mp4;base64,"+Buffer.concat([Buffer.from("0000ftyp0000"),Buffer.alloc(3100000)]).toString("base64"),ref=core.longVideoName(body,digest(body)),parts=core.longVideoParts(body),names=parts.map(x=>core.longVideoPartName(x,digest(x)));
 for(let i=0;i<parts.length;i++)fs.writeFileSync(path.join(root,names[i]),parts[i]);fs.writeFileSync(path.join(root,ref),core.longVideoManifest(ref,names));
 candidate.posts.push({id:"p",author:"a",text:"Video",at:1,source:"manual",images:[ref],likes:[],comments:[]});
 candidate.chats.push({id:"c",kind:"dm",title:"DM",context:"",members:["a","b"],ended:false,messages:Array.from({length:720},(_,i)=>({id:"m"+i,author:"a",text:"ñ🖤".repeat(950),at:i,source:"manual"}))});
 const report={issues:[{kind:"test",reason:"synthetic deferred"}],deferred:["test"]},sourceArchive={version:1,state:{characters:[{handle:"prettyviolence"}]}},opts={candidate,report,sourceArchive,blobRoot:root};
 const {audit}=assemble(opts);assert.equal(audit.ready,false);assert.throws(()=>assemble({...opts,review:{confirm:"ACCEPT_REVIEWED_PARTIAL_SNAPSHOT",fingerprint:"bad",notes:"review"}}),/review required/);
 const review={confirm:"ACCEPT_REVIEWED_PARTIAL_SNAPSHOT",fingerprint:audit.fingerprint,notes:"synthetic test only"};
 const staged=assemble({...opts,review});assert.equal(staged.audit.ready,true);assert.ok(core.stateManifest(staged.files.get(staged.audit.stage)));assert.ok(staged.files.has(ref));
 let dest=core.validate(core.empty()),writes=0;
 const input={stage:staged.audit.stage,confirm:"RESTORE_EMPTY_PRIVATE_INSTANCE"},options={core,readState:()=>structuredClone(dest),get:k=>staged.files.get(k),save:s=>{dest=structuredClone(s);writes++;},attachedIds:()=>new Set(),input};
 const block=names[0],old=staged.files.get(block);staged.files.set(block,"damaged");assert.throws(()=>restoreFresh(options),/corrupt/);assert.equal(writes,0);staged.files.set(block,old);
 assert.equal(restoreFresh(options).sha256,staged.audit.sha256);assert.equal(dest.chats[0].messages.length,720);assert.equal(dest.autonomy.enabled,false);assert.equal(writes,1);assert.throws(()=>restoreFresh(options),/empty destination/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("private export restricts source references, never forwards authorization to R2, and reports missing files",async()=>{
 const {exportRefs,objectUrl,allowedRedirect,download,exportMedia}=require("./migration-tools/export-private.cjs"),ref="/objects/r2/11111111-1111-1111-1111-111111111111",missing="/objects/uploads/22222222-2222-2222-2222-222222222222";
 const b={version:1,state:{characters:[{id:"a",handle:"prettyviolence",avatar:ref}],posts:[],messages:[],settings:{original:missing,unsafe:"https://evil.invalid/secret"}}};
 assert.deepEqual(exportRefs(b),[ref,missing]);assert.throws(()=>objectUrl("/objects/r2/../../private"));assert.equal(allowedRedirect("https://evil.invalid/?X-Amz-Signature=x"),false);
 const redirect="https://"+"a".repeat(32)+".r2.cloudflarestorage.com/bucket/object?X-Amz-Signature=x",calls=[];
 const fetchImpl=async(url,options)=>{calls.push({url,options});if(url===objectUrl(ref))return new Response(null,{status:302,headers:{location:redirect}});if(url===redirect)return new Response(new Uint8Array([1,2,3]),{headers:{"content-type":"image/jpeg"}});return new Response(null,{status:404});};
 const token=async()=>"synthetic-token",root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-local-export-"));try{const result=await exportMedia(b,path.join(root,"out"),{token,fetchImpl});assert.equal(result.downloaded.length,1);assert.equal(result.issues.length,1);assert.equal(result.complete,false);assert.equal(calls[0].options.headers.Authorization,"Bearer synthetic-token");assert.equal(calls[1].options.headers,undefined);assert.deepEqual(fs.readFileSync(path.join(root,"out",ref.slice("/objects/".length))),Buffer.from([1,2,3]));}finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("private action schemas avoid Kindroid-rejected keywords",()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-private-schema-"));try{const out=path.join(root,"private");require("./build-private.cjs").buildPrivate(out);const m=JSON.parse(fs.readFileSync(path.join(out,"kin.json"),"utf8"));function walk(v){if(!v||typeof v!=="object")return;for(const [k,x] of Object.entries(v)){assert.ok(!["pattern","format","$ref","$id"].includes(k),"Unsupported schema keyword: "+k);walk(x);}}for(const action of m.actions)walk(action.input);assert.equal(m.actions.find(a=>a.name==="private_archive_demo").input.properties.sha256.maxLength,64);}finally{fs.rmSync(root,{recursive:true,force:true});}});

test("batched private restore checks media, checkpoints and only saves after final verified step",()=>{
 const {restoreBatch,digest}=require("./private-extension/private-restore.cjs"),core=require("./echo-edition/core.js");
 const source=core.validate(core.empty());source.profiles.push({id:"me",name:"Owner",bio:"",type:"user"});
 const image="data:image/jpeg;base64,/9j/2Q==",ref=core.mediaKey(image,digest(image));
 source.posts.push({id:"post",author:"me",text:"Example",at:1000,source:"manual",images:[ref],likes:[],comments:[]});
 const candidate=prepareState(source,core),stage="restore-"+candidate.sha256+".json",input={stage,confirm:"RESTORE_EMPTY_PRIVATE_INSTANCE"};
 const files=new Map([[stage,candidate.json],[ref,"damaged"]]);let dest=core.validate(core.empty()),writes=0;
 const opts={core,input,get:(key,missing)=>{if(files.has(key))return files.get(key);if(missing)return null;throw Error("missing");},put:(key,body)=>files.set(key,body),readState:()=>structuredClone(dest),save:s=>{dest=structuredClone(s);writes++;},attachedIds:()=>new Set()};
 assert.throws(()=>restoreBatch(opts),/corrupt/);assert.equal(writes,0);
 files.set(ref,image);const first=restoreBatch(opts);assert.equal(first.restored,false);assert.equal(first.done,1);assert.equal(writes,0);
 const final=restoreBatch(opts);assert.equal(final.restored,true);assert.equal(final.sha256,candidate.sha256);assert.equal(writes,1);assert.equal(dest.autonomy.enabled,false);
 assert.equal(restoreBatch(opts).restored,true);assert.equal(writes,1);
 dest.revision++;assert.throws(()=>restoreBatch(opts),/empty destination/);
});

test("batched restore reports precise phase and does not advance on a damaged file",()=>{const {restoreBatch}=require("./private-extension/private-restore.cjs"),core=require("./echo-edition/core.js");let phase;assert.throws(()=>restoreBatch({core,input:{stage:"restore-"+"a".repeat(64)+".json",confirm:"RESTORE_EMPTY_PRIVATE_INSTANCE"},readState:()=>core.validate(core.empty()),get:()=>{throw Error("Unable to read private state");},onPhase:p=>phase=p}),/Unable to read/);assert.equal(phase,"snapshot index");});

test("fictional community uses public caption and tags with optional authorized visual evidence",async()=>{
 const {draftCommunity}=require("./private-extension/private-community.cjs"),core=require("./echo-edition/core.js");
 const photo="data:image/jpeg;base64,/9j/2Q==",s={revision:1,profiles:[{id:"me",name:"Artist",bio:"PRIVATE BIO"},{id:"tag",name:"Bandmate",handle:"bandmate"},{id:"npc",name:"Secondary",type:"npc",privateTextEnabled:true}],posts:[{id:"post",author:"me",text:"New song #rock",tags:["tag"],images:[photo],comments:[]}]};
 const env={ECHO_PRIVATE_APP_ENABLED:"true",ECHO_PRIVATE_APP_OWNER_ID:"owner",ECHO_PRIVATE_APP_UNIVERSE_ID:"world",ECHO_PRIVATE_APP_PROFILE_IDS:"npc",ECHO_PRIVATE_APP_ENDPOINT:"https://bridge.example.invalid/text",ECHO_PRIVATE_APP_TOKEN:"x".repeat(32)},calls=[];
 const generate=()=>async req=>{calls.push(req);return JSON.stringify({comments:[{handle:"rockfan23",text:"Love the new song!"}]});};
 const run=(override={})=>draftCommunity({postId:"post",actor:"me",count:1},{readState:()=>s,core,get:()=>{throw Error("unexpected read");},env,generate,...override});
 assert.equal((await run())[0].handle,"rockfan23");assert.equal(calls[0].media,undefined);assert.equal(calls[0].purpose,"community_comments");assert.match(calls[0].prompt,/bandmate/);assert.match(calls[0].prompt,/#rock/);assert.match(calls[0].prompt,/No visual evidence/);assert.doesNotMatch(calls[0].prompt,/PRIVATE BIO/);
 await run({env:{...env,ECHO_PRIVATE_APP_MEDIA_ENABLED:"true"}});assert.equal(calls[1].media.mimeType,"image/jpeg");assert.match(calls[1].prompt,/not proof of appearance/);
 s.profiles[0].privacy="private";await assert.rejects(run(),/unavailable/);assert.equal(calls.length,2);s.profiles[0].privacy="public";
 s.posts[0].commentsEnabled=false;await assert.rejects(run(),/unavailable/);assert.equal(calls.length,2);
});

test("private transport explicitly scopes fan drafts and rejects audio or generation output",async()=>{
 const {createSecondaryTransport}=require("./private-extension/secondary-transport.cjs"),calls=[];
 const transport=createSecondaryTransport({endpoint:"https://example.invalid/text",token:"x".repeat(40),fetchImpl:async(_,o)=>{calls.push(JSON.parse(o.body));return new Response(JSON.stringify({requestId:"r",profileId:"npc",text:"draft"}),{headers:{"content-type":"application/json"}});}});
 const req={ownerId:"owner",universeId:"world",profileId:"npc",requestId:"r",prompt:"fan draft",purpose:"community_comments"};
 await transport({...req,media:{mimeType:"image/jpeg",base64:"/9j/2Q=="}});assert.equal(calls[0].purpose,"community_comments");assert.equal(calls[0].media.mimeType,"image/jpeg");
 await assert.rejects(transport({...req,media:{mimeType:"audio/wav",base64:"QUJDRA=="}}));await assert.rejects(transport({...req,output:"photo"}));await assert.rejects(transport({...req,purpose:"unknown"}));assert.equal(calls.length,1);
 const {purpose,...ordinary}=req;await transport(ordinary);assert.equal(calls[1].purpose,undefined);
});


test("Kyrune private memo requires both opt-ins and saves a playable private recording without sending a chat",async()=>{
 const core={...require("./echo-edition/core.js"),inlineVisualOk:()=>true,audioMedia:()=>true};
 let s=core.validate(core.empty());
 const p={id:"npc-memo",type:"npc",name:"Memo NPC",bio:"",privateTextEnabled:true,privateGenerateVoice:true,privateVoiceId:"echo-m-02",privateRecallIds:["yes","linked"],privateAutoChannels:["allowed"]};
 s.profiles.push(p,{id:"other",type:"user",name:"Other",bio:""});
 Object.assign(s.autonomy,{enabled:true,background:true,voice_memo:true,characters:[p.id],channels:["allowed","denied"],interval:5});
 Object.assign(s.voiceAutonomy,{enabled:true,characters:[],limit:1});
 s.phone.push({id:"yes",author:p.id,kind:"memories",text:"APPROVED_MEMORY",at:1},{id:"no",author:p.id,kind:"memories",text:"DENIED_MEMORY",at:2},{id:"linked",author:p.id,kind:"memories",text:"LINKED_MEMORY",privateRecallPeer:"other",at:3},{id:"other-memory",author:"other",kind:"memories",text:"OTHER_MEMORY",at:4});
 s.chats.push({id:"allowed",kind:"group",members:[p.id,"other"],messages:[{author:"other",text:"APPROVED_CHAT",at:5}]},{id:"denied",kind:"group",members:[p.id,"other"],messages:[{author:"other",text:"DENIED_CHAT",at:6}]});
 const calls=[];
 const gen=createPrivateGeneration({readState:()=>structuredClone(s),save:n=>{s=structuredClone(n);},core,authorized:(_,id)=>id===p.id,voiceEnabled:true,generate:async q=>{calls.push(q);if(!q.output){assert.match(q.prompt,/APPROVED_MEMORY/);assert.match(q.prompt,/APPROVED_CHAT/);assert.doesNotMatch(q.prompt,/DENIED_MEMORY|LINKED_MEMORY|OTHER_MEMORY|DENIED_CHAT/);return "I want to remember this."; }assert.equal(q.output,"voice");assert.equal(q.voiceId,"echo-m-02");assert.equal(q.prompt,"I want to remember this.");return "data:audio/wav;base64,UklGRg==";},store:()=>"clip-ref"});
 assert.equal(gen.choose(s),undefined);
 s.voiceAutonomy.characters=[p.id];s.autonomy.background=false;assert.equal(gen.choose(s),undefined);s.autonomy.background=true;
 s.autonomy.voice_memo=false;assert.equal(gen.choose(s),undefined);s.autonomy.voice_memo=true;
 s.autonomy.rules=[{id:p.id,disabled:["voice_memo"],blockedPeers:[]}];assert.equal(gen.choose(s),undefined);s.autonomy.rules=[];
 assert.equal(gen.choose(s)?.kind,"memo");assert.equal(await gen.tick(),"Secondary media saved");
 assert.equal(calls.length,2);assert.notEqual(calls[0].requestId,calls[1].requestId);assert.equal(s.phone[0].kind,"voice_memo");assert.equal(s.phone[0].author,p.id);assert.equal(s.phone[0].audio,"clip-ref");assert.equal(s.phone[0].text,"I want to remember this.");assert.equal(s.chats[0].messages.length,1);assert.equal(s.receipts[0].kind,"voice_memo");assert.equal(s.receipts[0].status,"done");assert.equal(core.voiceAttempts(s).length,1);assert.equal(await gen.tick(),"No due secondary generation");
});
test("Kyrune memo SKIP never calls the voice provider",async()=>{
 const core=require("./echo-edition/core.js");let s=core.validate(core.empty());s.profiles.push({id:"npc",type:"npc",name:"NPC",bio:"",privateTextEnabled:true,privateGenerateVoice:true,privateVoiceId:"echo-f-01",privateRecallIds:["m"]});
 Object.assign(s.autonomy,{enabled:true,background:true,voice_memo:true,characters:["npc"]});Object.assign(s.voiceAutonomy,{enabled:true,characters:["npc"]});s.phone.push({id:"m",kind:"memories",author:"npc",text:"Memory",at:1});
 let calls=0;const gen=createPrivateGeneration({readState:()=>structuredClone(s),save:n=>{s=structuredClone(n);},core,authorized:()=>true,voiceEnabled:true,generate:async q=>{calls++;assert.equal(q.output,undefined);return "SKIP";},store:()=>{throw Error("Must not store");}});
 assert.equal(await gen.tick(),"Secondary generation failed or canceled; no retry");assert.equal(calls,1);assert.equal(s.phone.length,1);assert.equal(s.receipts[0].status,"failed");
});

test("public release refuses network endpoints, shared browser stores, hardcoded IDs and private canon",()=>{
 for(const body of ['fetch("https://example.invalid/collect")','navigator.sendBeacon("x")','localStorage.setItem("universe","x")','const record={ownerId:"private-owner-123456"}'])assert.throws(()=>assertPublicSource("main.js",body));
 assert.throws(()=>assertPublicSource("screen/app.js",'const worldTemplate={name:"Private world",places:[],aliases:{},seoulNames:[]};'));
 assert.doesNotThrow(()=>assertPublicSource("screen/style.css",'/* License https://example.invalid */ .icon{color:red}'));
 const m={run:{entry:"node main.js"},screens:[{entry:"screen/index.html"}],grants:["kin:read"],actions:[{by:["kin"]}]};assert.throws(()=>assertPublicManifest(m));
 const screen=fs.readFileSync(path.join(__dirname,"echo-edition/screen/index.html"),"utf8");
 assert.match(screen,/connect-src data: blob:;/);assert.match(screen,/form-action 'none'/);
});
test("two synthetic installations begin empty and can use identical record IDs without sharing data",()=>{
 const core=require("./echo-edition/core.js"),root=fs.mkdtempSync(path.join(os.tmpdir(),"echo-two-install-"));try{
 const dirs=["first","second"].map(x=>path.join(root,x));for(const dir of dirs)fs.mkdirSync(dir);
 const instances=dirs.map(()=>core.validate(core.empty()));
 for(const s of instances){assert.deepEqual(s.profiles,[]);assert.deepEqual(s.posts,[]);assert.deepEqual(s.chats,[]);assert.deepEqual(s.phone,[]);assert.deepEqual(s.journal,[]);assert.deepEqual(s.places,[]);assert.equal(s.autonomy.enabled,false);assert.equal(s.autonomy.background,false);}
 const cp=require("node:child_process"),app=path.join(__dirname,"echo-edition"),fake=path.join(root,"kin");
 fs.writeFileSync(fake,["#!/usr/bin/env node","const fs=require('node:fs'),path=require('node:path'),a=process.argv.slice(2),dir=process.env.ECHO_TEST_DIR;","if(a[0]==='files'){const p=path.join(dir,a[2]);if(a[1]==='get'){if(!fs.existsSync(p)){console.error('file not found');process.exit(1);}process.stdout.write(fs.readFileSync(p));}if(a[1]==='put')fs.writeFileSync(p,fs.readFileSync(0));if(a[1]==='rm')fs.rmSync(p,{force:true});}else if(a[0]==='end')console.log(JSON.stringify(a));"].join("\n"));fs.chmodSync(fake,0o755);
 const stage="stage-00000000-0000-4000-8000-000000000000.json";
 for(let i=0;i<dirs.length;i++){const s=instances[i],marker=i?"SECOND_ONLY":"FIRST_ONLY";s.revision=1;s.world=marker;s.profiles.push({id:"same-user",type:"user",name:marker,bio:""});s.journal.push({id:"same-entry",author:"same-user",text:marker,at:1,source:"manual"});core.validate(s);fs.writeFileSync(path.join(dirs[i],stage),JSON.stringify(s));const run=cp.spawnSync(process.execPath,["--require",path.join(app,"test-kin-preload.cjs"),path.join(app,"main.js")],{encoding:"utf8",input:JSON.stringify({trigger:"action",action:"commit_state",input:{stage,expected:0}}),env:{...process.env,ECHO_TEST_MOCK:fake,ECHO_TEST_DIR:dirs[i]},timeout:15000});assert.match(run.stdout,/Saved/);}
 const a=fs.readFileSync(path.join(dirs[0],"universe.json"),"utf8"),b=fs.readFileSync(path.join(dirs[1],"universe.json"),"utf8");assert.match(a,/FIRST_ONLY/);assert.doesNotMatch(a,/SECOND_ONLY/);assert.match(b,/SECOND_ONLY/);assert.doesNotMatch(b,/FIRST_ONLY/);
 const out=path.join(root,"public");buildPublic(out);for(const f of FILES){const body=fs.readFileSync(path.join(out,f),"utf8");assert.doesNotMatch(body,/FIRST_ONLY|SECOND_ONLY/);}
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});


test("Public web grant is exact, paired and requires confirmation for Kin actions",()=>{
 const m={run:{entry:"node main.js"},screens:[{entry:"screen/index.html"}],grants:["kin:read","net:api.tavily.com","secret:tavily@api.tavily.com"],actions:[{name:"kin_web_search",by:["kin"],confirm:true,reply:true}]};
 assert.doesNotThrow(()=>assertPublicManifest(m));
 assert.throws(()=>assertPublicManifest({...m,grants:["kin:read","net:api.tavily.com"]}));
 assert.throws(()=>assertPublicManifest({...m,actions:[{...m.actions[0],confirm:false}]}));
 assert.throws(()=>assertPublicManifest({...m,actions:[{...m.actions[0],name:"anything_else"}]}));
 assert.throws(()=>assertPublicSource("screen/app.js",'fetch("https://api.tavily.com/search")'));
 assert.throws(()=>assertPublicSource("main.js",'const key="{{secret:other}}"'));
 assert.doesNotThrow(()=>assertPublicSource("main.js",'fetch("https://api.tavily.com/search")'));
});



test("secondary delivery persists public web evidence and reply together and does not repeat a completed turn",async()=>{
 const env={ECHO_PRIVATE_APP_ENABLED:"true",ECHO_PRIVATE_APP_OWNER_ID:"o",ECHO_PRIVATE_APP_UNIVERSE_ID:"u",ECHO_PRIVATE_APP_PROFILE_IDS:"npc",ECHO_PRIVATE_APP_ENDPOINT:"https://example.invalid/text",ECHO_PRIVATE_APP_TOKEN:"x".repeat(40)};
 let s={revision:1,profiles:[{id:"npc",type:"npc",name:"Artist",bio:"Painter",privateTextEnabled:true},{id:"me",type:"user",name:"Me"}],chats:[{id:"chat",kind:"dm",members:["npc","me"],messages:[{id:"last",author:"me",text:"latest news"}]}],receipts:[{id:"r",author:"npc",channel:"chat",anchor:"last",kind:"chat",status:"pending",auto:false}],autonomy:{rules:[]},phone:[]};
 const core={MAX_CHAT:5000,chatAnchor:c=>c.messages.at(-1)?.id,conversationContext:()=> "current chat",dmRequestOpen:()=>true,webSearchRecord:(state,id,query,results,at)=>{state.phone.push({author:id,query,results,at});return true;}};
 let calls=0,lookups=0,saves=0;
 const bridge=createPrivateChat({env,core,readState:()=>structuredClone(s),save:next=>{s=structuredClone(next);saves++;},prepareWeb:async(state,c,id,plan)=>{lookups++;assert.equal(id,"npc");assert.equal(await plan("public query planner"),'{"search":true}');return {evidence:"Public source evidence",record:{query:"latest news",results:[],at:123}};},fetchImpl:async(_,o)=>{calls++;const p=JSON.parse(o.body);if(p.requestId==="r-web")assert.equal(p.prompt,"public query planner");else assert.match(p.prompt,/Public source evidence/);return new Response(JSON.stringify({requestId:p.requestId,profileId:"npc",text:p.requestId==="r-web"?'{"search":true}':"Here is the public update."}),{headers:{"content-type":"application/json"}});}});
 const p={kinId:"npc",channel:"chat",receipt:"r"};
 assert.equal(await bridge.deliver(p),"Turn saved");assert.equal(saves,1);assert.equal(s.phone.length,1);assert.equal(s.chats[0].messages.at(-1).text,"Here is the public update.");assert.equal(s.receipts[0].status,"done");assert.equal(await bridge.deliver(p),"Turn already saved");assert.equal(lookups,1);assert.equal(calls,2);
});
