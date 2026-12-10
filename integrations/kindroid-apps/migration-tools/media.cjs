"use strict";
// Offline private media staging. No network, credentials, native generation or app writes.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto"),{spawnSync}=require("node:child_process"),core=require("../echo-edition/core.js");
const hash=v=>createHash("sha256").update(v).digest("hex"),arr=v=>Array.isArray(v)?v:[],own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function inventory(bundle){
 if(bundle?.version!==1||!Array.isArray(bundle.state?.characters)||!bundle.state.characters.some(c=>c.handle==="prettyviolence"))throw Error("Wrong source universe");
 const s=bundle.state,refs=new Map();
 function add(ref,kind,id){if(typeof ref!=="string"||!ref)return;let item=refs.get(ref);if(!item){item={ref,uses:[]};refs.set(ref,item);}item.uses.push({kind,id});}
 function attachments(list,kind,id){for(const a of arr(list))add(typeof a==="string"?a:a?.url,kind,id);}
 for(const c of s.characters)add(c.avatar,"avatar",c.id);
 for(const e of arr(s.posts)){add(e.image,"post",e.id);attachments(e.media,"carousel",e.id);}
 for(const e of arr(s.stories))add(e.image,"story",e.id);
 for(const e of arr(s.highlights))add(e.coverImage,"highlight",e.id);
 for(const e of arr(s.messages))attachments(e.attachments,"dm",e.id);
 for(const e of arr(bundle.groups)){add(e.avatar,"group-avatar",e.id);add(e.wallpaper_url,"group-wallpaper",e.id);}
 for(const e of arr(bundle.groupMessages))attachments(e.attachments,"group-message",e.id);
 for(const e of arr(bundle.gallery))add(e.media_ref,"gallery",e.id);
 for(const e of arr(bundle.musicTracks)){add(e.audio_path,"music-audio",e.id);add(e.cover_path,"music-cover",e.id);for(const url of Object.values(e.dna_portraits||{}))add(url,"music-dna",e.id);for(const url of arr(e.track_details?.officialVideoPaths))add(url,"music-video",e.id);}
 for(const e of arr(bundle.musicArtists))add(e.logo_path,"music-logo",e.artist_key);
 return [...refs.values()].sort((a,b)=>a.ref.localeCompare(b.ref));
}
function relativeSource(ref,overrides={}){
 if(own(overrides,ref))return overrides[ref];
 const m=/^\/objects\/(r2|uploads)\/([A-Za-z0-9][A-Za-z0-9._-]{0,199})$/.exec(ref);
 return m?m[1]+"/"+m[2]:null;
}
function sourceFile(root,rel){
 if(typeof rel!=="string"||!rel||rel.includes("\\")||rel.split("/").some(x=>!x||x==="."||x==="..")||path.isAbsolute(rel))throw Error("Invalid local source path");
 const real=fs.realpathSync(path.resolve(root,rel)),relative=path.relative(root,real);
 if(!relative||relative===".."||relative.startsWith(".."+path.sep)||path.isAbsolute(relative))throw Error("Source escapes private export");
 const stat=fs.statSync(real);if(!stat.isFile()||stat.size===0||stat.size>120000000)throw Error("Missing or oversized source file");
 return real;
}
function kindOf(b){
 if(b.length>=4&&b[0]===255&&b[1]===216&&b.at(-2)===255&&b.at(-1)===217)return "jpg";
 if(b.length>=8&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return "png";
 if(b.length>=12&&b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP")return "webp";
 if(b.length>=14&&/^GIF8[79]a$/.test(b.toString("ascii",0,6))&&b.at(-1)===59)return "gif";
 if(b.length>=12&&b.toString("ascii",4,8)==="ftyp")return "mp4";
 if(b.length>=12&&b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WAVE")return "wav";
 if(b.length>=4&&(b.toString("ascii",0,3)==="ID3"||b[0]===255&&(b[1]&224)===224))return "mp3";
 return null;
}
const mime={jpg:"image/jpeg",gif:"image/gif",mp4:"video/mp4",wav:"audio/wav",mp3:"audio/mpeg"};
const dataUri=(b,kind)=>"data:"+mime[kind]+";base64,"+b.toString("base64");
function probe(file){
 const r=spawnSync("ffprobe",["-v","error","-protocol_whitelist","file,pipe","-show_entries","format=duration:stream=codec_type,width,height","-of","json",file],{encoding:"utf8",timeout:30000,maxBuffer:1000000});
 if(r.error||r.status!==0)throw Error("Local ffprobe validation unavailable");
 try{return JSON.parse(r.stdout);}catch{throw Error("Invalid media metadata");}
}
function encodeStill(file){
 // Never mutate originals; only create a bounded display derivative, with original aspect ratio.
 const info=probe(file),v=info.streams?.find(x=>x.codec_type==="video");
 if(!v||!Number.isSafeInteger(v.width)||!Number.isSafeInteger(v.height)||v.width<1||v.height<1||v.width*v.height>40000000)throw Error("Image dimensions unsupported");
 for(const quality of [3,5,8,12,18,24]){
  const r=spawnSync("ffmpeg",["-nostdin","-v","error","-protocol_whitelist","file,pipe","-i",file,"-frames:v","1","-vf","scale=w='min(1080,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease","-q:v",String(quality),"-f","image2pipe","-vcodec","mjpeg","pipe:1"],{timeout:30000,maxBuffer:3000000});
  if(r.error||r.status!==0)throw Error("Local image conversion failed");
  if(kindOf(r.stdout)==="jpg"){const data=dataUri(r.stdout,"jpg");if(core.inlineImageOk(data))return data;}
 }
 throw Error("Image remains above app limit; original retained");
}
function prepareAsset(file,{convertImages=false}={}){
 const b=fs.readFileSync(file),kind=kindOf(b),originalSha256=hash(b);if(!kind)throw Error("Unsupported media signature");
 let data,derivative=false,long=false;
 if(["jpg","png","webp"].includes(kind)){
  if(kind==="jpg"&&core.inlineImageOk(dataUri(b,"jpg")))data=dataUri(b,"jpg");
  else if(convertImages){data=encodeStill(file);derivative=true;}
  else throw Error("Still image needs optional local JPEG conversion");
 }else{
  if(kind==="mp4"){const info=probe(file),duration=Number(info.format?.duration);if(!info.streams?.some(x=>x.codec_type==="video")||!Number.isFinite(duration)||duration<=0||duration>600||b.length>30000000)throw Error("Video exceeds provisional full-video limit (30 MB / 10 minutes) or cannot be validated; original retained");long=b.length>3000000||duration>60;}
  else if(b.length>3000000)throw Error("Original exceeds 3 MB motion/audio limit; no truncation");
  data=dataUri(b,kind);
 }
 if(long){const ref=core.longVideoName(data,hash(data)),parts=core.longVideoParts(data),names=parts.map(x=>core.longVideoPartName(x,hash(x)));return {ref,data,kind,originalSha256,originalBytes:b.length,derivative,files:[...parts.map((body,i)=>({name:names[i],body})),{name:ref,body:core.longVideoManifest(ref,names)}]};}
 if(!core.inlineVisualOk(data))throw Error("Media does not satisfy current app format");
 const ref=core.mediaKey(data,hash(data));
 return {ref,data,kind,originalSha256,originalBytes:b.length,derivative};
}
function prepareMusicAsset(file){
 const bytes=fs.readFileSync(file),kind=kindOf(bytes);
 if(!["mp3","wav"].includes(kind)||bytes.length>12000000)throw Error("Original music exceeds 12 MB limit or has unsupported encoding; retained without truncation");
 const files=[],parts=[];
 for(let offset=0;offset<bytes.length;offset+=2900000){const body=dataUri(bytes.subarray(offset,offset+2900000),kind);if(!core.inlineVisualOk(body))throw Error("Invalid music part");const name=core.mediaKey(body,hash(body));parts.push(name);files.push({name,body});}
 return {parts,files,kind,originalSha256:hash(bytes),originalBytes:bytes.length,derivative:false};
}
function pack(bundle,sourceRoot,out,{overrides={},convertImages=false}={}){
 const refs=inventory(bundle),root=fs.realpathSync(sourceRoot);
 if(!fs.statSync(root).isDirectory())throw Error("Source export must be a directory");
 fs.mkdirSync(out,{mode:0o700});const blobs=path.join(out,"blobs");fs.mkdirSync(blobs,{mode:0o700});
 const media=Object.create(null),musicParts=Object.create(null),report={readyToUpload:false,sourceRefs:refs.length,sourceUses:refs.reduce((n,x)=>n+x.uses.length,0),assets:[],issues:[]},written=new Set();
 for(const item of refs){
  try{
   const rel=relativeSource(item.ref,overrides);if(!rel)throw Error("Source reference needs explicit local mapping");
   const file=sourceFile(root,rel),isMusic=item.uses.some(u=>u.kind==="music-audio"),asset=isMusic?prepareMusicAsset(file):prepareAsset(file,{convertImages});
   for(const piece of asset.files||[{name:asset.ref,body:asset.data}]){
    if(written.has(piece.name))continue;const dst=path.join(blobs,piece.name);fs.writeFileSync(dst,piece.body,{mode:0o600,flag:"wx"});
    if(fs.readFileSync(dst,"utf8")!==piece.body)throw Error("Staged blob failed integrity check");written.add(piece.name);
   }
   if(isMusic)musicParts[item.ref]=asset.parts;else media[item.ref]=asset.ref;const {data,files,...meta}=asset;report.assets.push({...item,...meta});
  }catch(e){report.issues.push({...item,reason:e.code==="ENOENT"?"Source file not exported":e.message});}
 }
 report.preparedRefs=Object.keys(media).length+Object.keys(musicParts).length;report.uniqueBlobs=written.size;report.unresolvedRefs=report.issues.length;
 for(const [name,body] of [["media-map.json",media],["music-parts.json",musicParts],["media-report.json",report]])fs.writeFileSync(path.join(out,name),JSON.stringify(body,null,2),{mode:0o600,flag:"wx"});
 return {media,musicParts,report};
}
module.exports={inventory,relativeSource,sourceFile,kindOf,prepareAsset,prepareMusicAsset,pack};
if(require.main===module){
 const [action,input,source,out,options]=process.argv.slice(2);
 if(!input||!["plan","pack"].includes(action))throw Error("Usage: media.cjs plan private-source.json | pack private-source.json private-export-dir NEW-output-dir [private-media-options.json]");
 const bundle=JSON.parse(fs.readFileSync(input,"utf8"));
 if(action==="plan"){const refs=inventory(bundle);console.log(JSON.stringify({refs:refs.length,uses:refs.reduce((n,x)=>n+x.uses.length,0)}));}
 else{if(!source||!out)throw Error("Missing private export/output directories");const opts=options?JSON.parse(fs.readFileSync(options,"utf8")):{};const {report}=pack(bundle,source,out,opts);console.log(JSON.stringify({prepared:report.preparedRefs,unique:report.uniqueBlobs,unresolved:report.unresolvedRefs}));console.log("PRIVATE STAGING ONLY; no app upload");}
}
