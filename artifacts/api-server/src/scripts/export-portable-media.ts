/**
 * Explicit read-only export. Run with source DB and read-only storage credentials
 * in a trusted shell, and ECHO_EXPORT_DIR set to a new private absolute directory.
 * No deletion, database mutation, overwrite, or public URL logging.
 */
import {pool} from "@workspace/db";
import {configuredR2,signR2Request} from "../lib/cloudflareR2";
import {localMediaLocation,writeLocalMedia} from "../lib/localMediaStorage";
import {mediaLimits} from "../lib/mediaSafety";
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {isAbsolute,join} from "node:path";
import {createHash} from "node:crypto";

async function source(path:string){
 if(path.startsWith("/objects/r2/")){
  const cfg=configuredR2();if(!cfg)throw Error("R2_NOT_CONFIGURED");
  return fetch(signR2Request(cfg,"GET",path.slice(9)),{signal:AbortSignal.timeout(60000)});
 }
 const base=process.env.SUPABASE_URL?.replace(/\/$/,""),key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!base||!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base)||!key)throw Error("LEGACY_STORAGE_NOT_CONFIGURED");
 return fetch(base+"/storage/v1/object/echo-media/"+path.slice(9),{headers:{Authorization:"Bearer "+key,apikey:key},signal:AbortSignal.timeout(60000)});
}
async function bounded(response:Response,max:number){
 const reader=response.body?.getReader();if(!reader)throw Error("EMPTY_BODY");
 const chunks:Buffer[]=[];let count=0;
 try{for(;;){const part=await reader.read();if(part.done)break;count+=part.value.byteLength;if(count>max)throw Error("MEDIA_LIMIT");chunks.push(Buffer.from(part.value));}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return Buffer.concat(chunks,count);
}
async function main(){
 const root=process.env.ECHO_EXPORT_DIR;
 if(!root||!isAbsolute(root)||root==="/")throw Error("EXPORT_DIRECTORY_REQUIRED");
 await mkdir(root,{recursive:false,mode:0o700}); // no accidental overwrite
 const objects=join(root,"objects");await mkdir(objects,{mode:0o700});
 const rows=await pool.query<{object_path:string}>("SELECT DISTINCT object_path FROM echo_media ORDER BY object_path");
 const manifest:{path:string;status:string;size?:number;mime?:string;sha256?:string}[]=[];
 for(const {object_path:path} of rows.rows){
  try{
   localMediaLocation(objects,path);
   const response=await source(path);
   if(!response.ok){await response.body?.cancel();manifest.push({path,status:response.status===404?"missing":"unavailable"});continue;}
   const mime=(response.headers.get("content-type")??"").split(";")[0]!.trim().toLowerCase();
   if(!Object.hasOwn(mediaLimits,mime)){await response.body?.cancel();throw Error("UNSUPPORTED_MEDIA");}
   const bytes=await bounded(response,mediaLimits[mime]!*1024*1024);
   await writeLocalMedia(objects,path,bytes,mime);
   const saved=await readFile(join(localMediaLocation(objects,path),"body"));
   const sha256=createHash("sha256").update(bytes).digest("hex");
   if(createHash("sha256").update(saved).digest("hex")!==sha256)throw Error("VERIFY_FAILED");
   manifest.push({path,status:"verified",size:saved.length,mime,sha256});
  }catch{manifest.push({path,status:"unavailable"});}
  await writeFile(join(root,"manifest.tmp"),JSON.stringify({complete:false,expected:rows.rows.length,objects:manifest},null,2),{mode:0o600});
  await rename(join(root,"manifest.tmp"),join(root,"manifest.json"));
 }
 const complete=manifest.length===rows.rows.length&&manifest.every(m=>m.status==="verified");
 await writeFile(join(root,"manifest.tmp"),JSON.stringify({complete,expected:rows.rows.length,objects:manifest},null,2),{mode:0o600});
 await rename(join(root,"manifest.tmp"),join(root,"manifest.json"));
 console.log(JSON.stringify({complete,expected:rows.rows.length,verified:manifest.filter(m=>m.status==="verified").length,bytes:manifest.reduce((n,m)=>n+(m.size??0),0)}));
 if(!complete)process.exitCode=2;
}
main().catch(()=>{console.error("PORTABLE_EXPORT_FAILED");process.exitCode=1;}).finally(()=>pool.end());
