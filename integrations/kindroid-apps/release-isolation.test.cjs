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
