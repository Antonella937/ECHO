"use strict";
// Local owner-operated export only; no server deployment, no secret logging, no generation.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto"),{inventory}=require("./media.cjs");
const API="https://echo-private-beta-api.onrender.com",FRONT="https://echo-3o2.pages.dev";
const validRef=v=>typeof v==="string"&&/^\/objects\/(?:r2|uploads)\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
function exportRefs(bundle){
 const refs=new Set(inventory(bundle).map(x=>x.ref).filter(validRef));
 function visit(v){if(validRef(v))refs.add(v);else if(Array.isArray(v))v.forEach(visit);else if(v&&typeof v==="object")Object.values(v).forEach(visit);}
 visit(bundle);return [...refs].sort();
}
function objectUrl(ref){if(!validRef(ref))throw Error("Invalid object reference");return API+"/api/storage/"+ref.slice(1);}
function allowedRedirect(location){const u=new URL(location);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&/^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/i.test(u.hostname)&&u.searchParams.has("X-Amz-Signature");}
async function download(ref,{token,fetchImpl=fetch,maxBytes=120000000}){
 const url=objectUrl(ref);let r=await fetchImpl(url,{headers:{Authorization:"Bearer "+await token()},redirect:"manual",signal:AbortSignal.timeout(150000)});
 if([301,302,303,307,308].includes(r.status)){const dest=r.headers.get("location");if(!dest||!allowedRedirect(dest))throw Error("Unexpected storage redirect");r=await fetchImpl(dest,{redirect:"error",signal:AbortSignal.timeout(150000)});}
 if(r.status!==200)throw Error("HTTP "+r.status);
 if(!r.body||Number(r.headers.get("content-length"))>maxBytes)throw Error("Missing or oversized object");
 const type=(r.headers.get("content-type")||"").split(";")[0].toLowerCase();if(!/^(?:image\/|audio\/|video\/|application\/octet-stream$)/.test(type))throw Error("Unexpected object content type");
 const chunks=[];let size=0;for await(const chunk of r.body){size+=chunk.length;if(size>maxBytes)throw Error("Object exceeds local export limit");chunks.push(Buffer.from(chunk));}
 if(!size)throw Error("Empty object");return {bytes:Buffer.concat(chunks),type};
}
async function exportMedia(bundle,out,{token,fetchImpl=fetch}={}){
 if(typeof token!=="function")throw Error("Local authenticated token provider required");
 const refs=exportRefs(bundle);fs.mkdirSync(out,{mode:0o700});for(const dir of ["r2","uploads"])fs.mkdirSync(path.join(out,dir),{mode:0o700});
 const report={requested:refs.length,downloaded:[],issues:[]};
 for(const ref of refs){
  try{const {bytes,type}=await download(ref,{token,fetchImpl}),file=path.join(out,ref.slice("/objects/".length));fs.writeFileSync(file,bytes,{mode:0o600,flag:"wx"});const sha=createHash("sha256").update(bytes).digest("hex");if(createHash("sha256").update(fs.readFileSync(file)).digest("hex")!==sha)throw Error("Local readback mismatch");report.downloaded.push({ref,bytes:bytes.length,type,sha256:sha});}
  catch(e){const reason=/^(HTTP \d+|Unexpected storage redirect|Missing or oversized object|Unexpected object content type|Object exceeds local export limit|Empty object|Local readback mismatch)$/.test(e.message)?e.message:"Local download or session failed";report.issues.push({ref,reason});if(reason==="HTTP 401"||reason==="HTTP 403")break;}
 }
 report.complete=report.downloaded.length===report.requested;fs.writeFileSync(path.join(out,"download-report.json"),JSON.stringify(report,null,2),{mode:0o600,flag:"wx"});return report;
}
async function metadata(out){
 // Connection string stays in local process environment; never print or store it.
 if(!process.env.DATABASE_URL)throw Error("Set DATABASE_URL locally from the owner Neon connection; do not send it to chat");
 const {Client}=require("pg"),db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();
 try{await db.query("BEGIN READ ONLY");const query=fs.readFileSync(path.join(__dirname,"extract-source.sql"),"utf8"),res=await db.query(query);if(res.rows.length!==1||!res.rows[0].private_bundle)throw Error("Expected exactly one source bundle");const b=res.rows[0].private_bundle;exportRefs(b);fs.writeFileSync(out,JSON.stringify(b),{mode:0o600,flag:"wx"});await db.query("ROLLBACK");console.log("Private metadata saved locally.");}finally{await db.end();}
}
async function browserMedia(input,out){
 const {chromium}=require("playwright"),bundle=JSON.parse(fs.readFileSync(input,"utf8"));exportRefs(bundle);
 // User signs in directly on the actual ECHO frontend, in a temporary local browser session.
 const browser=await chromium.launch({headless:false,channel:"msedge"});
 try{const page=await browser.newPage();await page.goto(FRONT);console.log("Sign in to your own ECHO account in the opened browser. No password is read by this script.");
 await page.waitForFunction(origin=>location.origin===origin&&!!window.Clerk?.session,FRONT,{timeout:300000});
 const token=async()=>{const t=await page.evaluate(async origin=>location.origin===origin?await window.Clerk?.session?.getToken():null,FRONT);if(typeof t!=="string"||!t)throw Error("Local ECHO session unavailable");return t;};
 const r=await exportMedia(bundle,out,{token});console.log(JSON.stringify({requested:r.requested,downloaded:r.downloaded.length,issues:r.issues.length,complete:r.complete}));
 }finally{await browser.close();}
}
module.exports={exportRefs,objectUrl,allowedRedirect,download,exportMedia};
if(require.main===module){const [mode,a,b]=process.argv.slice(2);(mode==="metadata"&&a?metadata(a):mode==="media"&&a&&b?browserMedia(a,b):Promise.reject(Error("Usage: export-private.cjs metadata NEW-source.json | media source.json NEW-export-directory"))).catch(()=>{console.error("Private export stopped. Inspect local connection/session/dependencies; no credentials or data were printed.");process.exitCode=1;});}
