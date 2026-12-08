"use strict";
// Build only the standalone, native-Kindroid distribution. Never copy a working
// installation, an entire repository, local state, fixtures or private overlays.
const fs=require("node:fs"),path=require("node:path");
const ROOT=path.join(__dirname,"echo-edition");
const FILES=Object.freeze(["kin.json","main.js","core.js","screen/index.html","screen/app.js","screen/style.css"]);
const GRANTS=new Set(["kin:read","kin:picture","kin:voice"]);
const MANIFEST_KEYS=new Set(["kin","name","purpose","run","screens","actions","grants","triggers"]);
function assertPublicManifest(m){
 if(!m||typeof m!=="object"||Array.isArray(m)||Object.keys(m).some(k=>!MANIFEST_KEYS.has(k)))throw Error("Unexpected public manifest field");
 if(!Array.isArray(m.grants)||m.grants.some(g=>!GRANTS.has(g)))throw Error("Non-native permission in public build");
 if(m.run?.entry!=="node main.js"||m.screens?.length!==1||m.screens[0].entry!=="screen/index.html")throw Error("Unexpected public entry point");
}
function assertPublicSource(name,body){
 // Defense in depth, not a replacement for code review and two-install tests.
 if(/\b(?:kyrune|openrouter|pretty violence|private-provider|private-overlay)\b/i.test(body))throw Error("Private integration marker in "+name);
 if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:sk-or-v1-|kn_|sk_live_)[A-Za-z0-9_-]{16,}/.test(body))throw Error("Possible credential in "+name);
 if(name==="kin.json")assertPublicManifest(JSON.parse(body));
}
function buildPublic(destination,source=ROOT){
 const out=path.resolve(destination),base=fs.realpathSync(source);
 if(out===base||out.startsWith(base+path.sep)||base.startsWith(out+path.sep))throw Error("Output must be separate from source");
 // Validate every input before creating output. Require regular files; never follow symlinks.
 const entries=FILES.map(name=>{
  const file=path.join(base,name),stat=fs.lstatSync(file);
  if(!stat.isFile()||fs.realpathSync(file)!==file)throw Error("Unsafe source file: "+name);
  const body=fs.readFileSync(file,"utf8");assertPublicSource(name,body);return [name,body];
 });
 fs.mkdirSync(out,{mode:0o700}); // Existing destination is rejected; never overwrite or mix packages.
 try{for(const [name,body] of entries){const file=path.join(out,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,body,{flag:"wx"});}}
 catch(e){fs.rmSync(out,{recursive:true,force:true});throw e;}
 return [...FILES];
}
if(require.main===module){if(process.argv.length!==3)throw Error("Usage: node build-public.cjs NEW_OUTPUT_DIRECTORY");console.log(buildPublic(process.argv[2]).join("\n"));}
module.exports={buildPublic,assertPublicManifest,assertPublicSource,FILES};
