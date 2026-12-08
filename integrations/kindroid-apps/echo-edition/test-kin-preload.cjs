"use strict";
// Test-only preload: Windows cannot spawn an extensionless Unix shebang
// script. Launch the local synthetic fixture with Node on every OS instead.
// Never fall back to a real Kin command or forward account credentials.
const cp=require("node:child_process"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const mock=process.env.ECHO_TEST_MOCK;
if(!mock||!path.isAbsolute(mock)||path.basename(mock)!=="kin"||!fs.statSync(mock).isFile()||!fs.realpathSync(mock).startsWith(fs.realpathSync(os.tmpdir())+path.sep))throw Error("Local test fixture required");
const original=cp.spawnSync;
cp.spawnSync=function(command,args,options){
 if(command!=="kin")return original.call(this,command,args,options);
 const env={...(options?.env||process.env)};
 for(const key of Object.keys(env))if(/^KIN_/i.test(key))delete env[key];
 return original.call(this,process.execPath,[mock,...args],{...options,env});
};
