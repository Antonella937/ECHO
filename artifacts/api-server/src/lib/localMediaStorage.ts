import {createReadStream} from "node:fs";
import {mkdir,stat,readFile,mkdtemp,writeFile,rename,rm} from "node:fs/promises";
import {resolve,isAbsolute,join} from "node:path";
import {Readable} from "node:stream";
import {createHash} from "node:crypto";
import {mediaLimits,validMediaHeader,byteRange} from "./mediaSafety";

const validPath=/^\/objects\/(uploads|r2)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const localMediaEnabled=()=>process.env.ECHO_STORAGE_PROVIDER==="local";
export function localMediaLocation(root:string,path:string){
 if(!isAbsolute(root)||!validPath.test(path))throw Error("LOCAL_MEDIA_INVALID_PATH");
 return resolve(root,path.slice("/objects/".length));
}
function root(){
 const value=process.env.ECHO_LOCAL_MEDIA_ROOT;
 if(!value||!isAbsolute(value))throw Error("LOCAL_MEDIA_ROOT_REQUIRED");
 return value;
}
export async function writeLocalMedia(rootDir:string,path:string,bytes:Buffer,mime:string){
 if(!Object.hasOwn(mediaLimits,mime)||!bytes.length||bytes.length>mediaLimits[mime]!*1024*1024||!validMediaHeader(bytes.subarray(0,64),mime))throw Error("LOCAL_MEDIA_INVALID");
 const target=localMediaLocation(rootDir,path),parent=resolve(target,"..");
 await mkdir(parent,{recursive:true,mode:0o700});
 // Files and metadata become visible together; the object is immutable.
 const temporary=await mkdtemp(join(parent,".tmp-"));
 try{
  await writeFile(join(temporary,"body"),bytes,{mode:0o600,flag:"wx"});
  await writeFile(join(temporary,"meta.json"),JSON.stringify({mime,size:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")}),{mode:0o600,flag:"wx"});
  await rename(temporary,target);
 }finally{await rm(temporary,{recursive:true,force:true});}
}
export async function readLocalMedia(rootDir:string,path:string,range?:string):Promise<Response>{
 const folder=localMediaLocation(rootDir,path);
 try{
  const meta=JSON.parse(await readFile(join(folder,"meta.json"),"utf8")) as {mime:string;size:number;sha256:string};
  const file=join(folder,"body"),info=await stat(file);
  if(!info.isFile()||!Object.hasOwn(mediaLimits,meta.mime)||!Number.isSafeInteger(meta.size)||meta.size!==info.size||meta.size<1||meta.size>mediaLimits[meta.mime]!*1024*1024)throw Error("LOCAL_MEDIA_CORRUPT");
  const headers=new Headers({"content-type":meta.mime,"accept-ranges":"bytes"});
  const portion=byteRange(range,meta.size);
  if(portion==="invalid"){headers.set("content-range","bytes */"+meta.size);return new Response(null,{status:416,headers});}
  headers.set("content-length",String(portion?portion.end-portion.start+1:meta.size));
  if(portion)headers.set("content-range", "bytes "+portion.start+"-"+portion.end+"/"+meta.size);
  const stream=createReadStream(file,portion??{});
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>,{status:portion?206:200,headers});
 }catch(e){
  if((e as NodeJS.ErrnoException).code==="ENOENT")return new Response(null,{status:404});
  throw e;
 }
}
export function fetchLocalMedia(path:string,range?:string){return readLocalMedia(root(),path,range);}
export function saveLocalMedia(path:string,bytes:Buffer,mime:string){return writeLocalMedia(root(),path,bytes,mime);}
