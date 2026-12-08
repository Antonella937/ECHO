"use strict";
const test=require("node:test"), assert=require("node:assert/strict"), fs=require("node:fs"), os=require("node:os"), path=require("node:path"), cp=require("node:child_process");
const dir=__dirname;
test("manifest and sample are standalone and private",()=>{
 const m=JSON.parse(fs.readFileSync(path.join(dir,"kin.json")));assert.deepEqual(m.grants,["kin:read","kin:picture"]);assert.equal(m.triggers,undefined);assert.equal(m.run.entry,"node main.js");
 for(const s of m.screens)assert.ok(fs.existsSync(path.join(dir,s.entry)));
 const d=JSON.parse(fs.readFileSync(path.join(dir,"sample/universe.json")));assert.equal(d.version,1);assert.ok(d.posts.every(p=>d.profiles.some(a=>a.id===p.author)));
});
function run(input, fail=false){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"echo-test-"));try{
 const fake=path.join(temp,"kin"), log=path.join(temp,"calls");
 fs.writeFileSync(fake,"#!/usr/bin/env node\nconst fs=require('node:fs');const a=process.argv.slice(2);fs.appendFileSync(process.env.ECHO_TEST_LOG,JSON.stringify(a)+'\\n');if(a[0]==='ask'){if(process.env.ECHO_TEST_FAIL==='yes')process.exit(1);console.log('A fictional draft.');}");fs.chmodSync(fake,0o755);
 const r=cp.spawnSync(process.execPath,[path.join(dir,"main.js")],{encoding:"utf8",input:JSON.stringify(input),env:{...process.env,PATH:temp+path.delimiter+process.env.PATH,ECHO_TEST_LOG:log,ECHO_TEST_FAIL:fail?"yes":"no"},timeout:15000});assert.equal(r.status,0,r.stderr);return fs.readFileSync(log,"utf8").trim().split("\n").map(JSON.parse);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
const request={trigger:"action",action:"draft_post",input:{kinId:"fictional-kin-2",kind:"post",context:"A rehearsal."}};
test("asks only selected Kin and returns reviewable draft",()=>{const calls=run(request);assert.equal(calls.length,2);assert.equal(calls[0][0],"ask");assert.deepEqual(calls[0].slice(-2),["--kin","fictional-kin-2"]);assert.deepEqual(calls[1],["end","A fictional draft."]);});
test("failure and invalid input fail closed",()=>{assert.equal(run(request,true)[1][1],"--failed");const bad=run({...request,input:{...request.input,kinId:"--other"}});assert.equal(bad.length,1);assert.equal(bad[0][1],"--failed");});
