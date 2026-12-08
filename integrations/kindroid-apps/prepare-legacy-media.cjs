"use strict";
// Offline conversion only. No provider calls, URLs, or writes to the checkout.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawnSync}=require("node:child_process"),{createHash}=require("node:crypto");
const core=require("./echo-edition/core.js");
const MAX=3000000,MAX_SOURCE=256*1024*1024;
const sha=b=>createHash("sha256").update(b).digest("hex");
const data=(mime,b)=>"data:"+mime+";base64,"+b.toString("base64");
function run(command,args){const r=spawnSync(command,args,{encoding:"utf8",timeout:180000,maxBuffer:1024*1024,windowsHide:true});if(r.error||r.status!==0)throw Error(command+" could not process local media");return r.stdout;}
function probe(file){const r=JSON.parse(run("ffprobe",["-v","error","-protocol_whitelist","file,pipe","-show_format","-show_streams","-of","json",file]));return {duration:Number(r.format?.duration),video:r.streams?.some(x=>x.codec_type==="video"&&x.disposition?.attached_pic!==1),audio:r.streams?.some(x=>x.codec_type==="audio"),format:r.format?.format_name||""};}
function compatible(mime,bytes){const b=bytes;return mime==="image/jpeg"?b[0]===255&&b[1]===216:mime==="image/gif"?/^GIF8[79]a/.test(b.toString("ascii",0,6)):mime==="video/mp4"?b.toString("ascii",4,8)==="ftyp":mime==="audio/wav"?b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WAVE":mime==="audio/mpeg"?(b.toString("ascii",0,3)==="ID3"||b[0]===255&&(b[1]&224)===224):false;}
function encode(mime,bytes){if(!compatible(mime,bytes))throw Error("Unrecognized media signature");const value=data(mime,bytes);if(!core.inlineVisualOk(value))throw Error("Destination file size exceeded");return value;}
function durationOk(before,after){return Number.isFinite(before)&&before>0&&Number.isFinite(after)&&Math.abs(after-before)<=Math.max(0.35,before*0.005);}
function prepareOne(file,kind,dir){
 const original=fs.readFileSync(file),mime={photo:"image/jpeg",gif:"image/gif",video:"video/mp4",song:"audio/mpeg",podcast:"audio/mpeg",voice:"audio/mpeg"}[kind];
 if(!mime)throw Error("Unknown media kind");
 const before=probe(file);
 if(kind==="gif"){if(!before.video||!before.format.includes("gif"))throw Error("Invalid GIF");return {value:encode(mime,original),conversion:"original",duration:before.duration};}
 if(kind==="video"&&(!before.video||!Number.isFinite(before.duration)||before.duration<=0))throw Error("Invalid video duration");
 if(kind==="video"&&(before.duration>60||original.length>MAX)){
  if(!compatible("video/mp4",original)||!before.format.includes("mp4"))throw Error("Full video must be an MP4");
  if(original.length>48000000)throw Error("Full video exceeds provisional 48 MB private playback limit; retain original");
  const parts=[];for(let i=0;i<original.length;i+=MAX)parts.push(data("video/mp4",original.subarray(i,i+MAX)));
  return {value:{kind:"full-mp4",bytes:original.length,sha256:sha(original),parts},conversion:"original MP4 split byte-for-byte for private playback",duration:before.duration};
 }
 if(["song","podcast","voice"].includes(kind)&&(!before.audio||!Number.isFinite(before.duration)||before.duration<=0||before.duration>1800))throw Error("Audio duration unsupported");
 try{if((kind!=="photo"||before.video)&&(!["song","podcast","voice"].includes(kind)||before.audio))return {value:encode(mime,original),conversion:"original",duration:before.duration};}catch{}
 const output=path.join(dir,kind==="photo"?"photo.jpg":kind==="video"?"video.mp4":"audio.mp3");
 const base=["-nostdin","-v","error","-y","-threads","1","-protocol_whitelist","file,pipe","-i",file,"-map_metadata","-1"];
 if(kind==="photo"){
  if(!before.video)throw Error("Invalid image");
  for(const quality of ["5","9","14"]){run("ffmpeg",[...base,"-vf","scale=1080:1080:force_original_aspect_ratio=decrease","-frames:v","1","-q:v",quality,output]);try{return {value:encode(mime,fs.readFileSync(output)),conversion:"JPEG derivative"};}catch{}}
  throw Error("Image remains too large");
 }
 if(kind==="video"){
  // Never trim. Preserve soundtrack if present, verify output duration.
  for(const height of [720,480,360]){
   const bitrate=Math.max(120,Math.min(1200,Math.floor(2700000*8/before.duration/1000)-(before.audio?96:0)-40));
   run("ffmpeg",[...base,"-map","0:v:0","-map","0:a:0?","-vf","scale=-2:"+height,"-c:v","libx264","-pix_fmt","yuv420p","-b:v",bitrate+"k","-maxrate",bitrate+"k","-bufsize",bitrate*2+"k","-c:a","aac","-b:a","80k","-movflags","+faststart",output]);
   const after=probe(output);if(!durationOk(before.duration,after.duration)||!after.video||before.audio&&!after.audio)throw Error("Video duration or soundtrack changed");
   try{return {value:encode(mime,fs.readFileSync(output)),conversion:"compressed complete MP4",duration:after.duration};}catch{}
  }
  throw Error("Complete video cannot fit; preserve original");
 }
 const max=kind==="song"?MAX*5:MAX;
 const bitrate=Math.min(128,Math.floor(max*8/before.duration/1000)-8);
 if(bitrate<48)throw Error("Complete audio cannot fit at minimum quality");
 run("ffmpeg",[...base,"-map","0:a:0","-vn","-c:a","libmp3lame","-b:a",bitrate+"k",output]);
 const after=probe(output),bytes=fs.readFileSync(output);
 if(!durationOk(before.duration,after.duration)||!after.audio||bytes.length>max)throw Error("Audio duration or size incompatible");
 if(bytes.length<=MAX)return {value:encode(mime,bytes),conversion:"complete MP3 derivative",duration:after.duration};
 // Song playback concatenates parts byte-for-byte before decoding. Never use
 // these arbitrary byte chunks for sequential podcast playback.
 if(kind!=="song")throw Error("Episode requires independently playable segments");
 const parts=[];for(let i=0;i<bytes.length;i+=MAX){const part=data(mime,bytes.subarray(i,i+MAX));if(!core.inlineVisualOk(part))throw Error("Invalid audio part");parts.push(part);}
 return {value:parts,conversion:"complete MP3 derivative split for concatenated playback",duration:after.duration};
}
function prepareMedia(manifest,root,out){
 root=fs.realpathSync(root);out=path.resolve(out);
 const repo=path.resolve(__dirname,"../.."),parent=fs.realpathSync(path.dirname(out));
 if(parent===repo||parent.startsWith(repo+path.sep)||fs.existsSync(out))throw Error("Use a new directory outside the checkout");
 if(!Array.isArray(manifest)||manifest.length>1000||new Set(manifest.map(x=>x.ref)).size!==manifest.length)throw Error("Invalid media manifest");
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"echo-media-")),media=Object.create(null),report=[];
 let bytesTotal=0;
 try{
  for(const entry of manifest){
   const {ref,file,kind}=entry;
   if(typeof ref!=="string"||!ref||ref.length>2048||typeof file!=="string"||path.isAbsolute(file)||file.split(/[\\/]/).includes(".."))throw Error("Invalid local mapping");
   try{
    const candidate=path.resolve(root,file),real=fs.realpathSync(candidate),st=fs.lstatSync(candidate);
    if(!real.startsWith(root+path.sep)||!st.isFile()||st.isSymbolicLink()||!st.size||st.size>MAX_SOURCE)throw Error("Invalid source file");
    const originalSha256=sha(fs.readFileSync(real));const converted=prepareOne(real,kind,tmp);
    const value=converted.value;const size=Array.isArray(value)?value.reduce((n,s)=>n+s.length,0):value?.kind==="full-mp4"?value.parts.reduce((n,s)=>n+s.length,0):value.length;
    if(bytesTotal+size>256*1024*1024)throw Error("Bundle size limit reached");
    bytesTotal+=size;media[ref]=converted.value;
    report.push({ref,status:"prepared",originalSha256,originalBytes:st.size,conversion:converted.conversion,duration:converted.duration??null});
   }catch(e){report.push({ref,status:"review",reason:e.message});}
  }
  fs.mkdirSync(out,{mode:0o700});try{fs.writeFileSync(path.join(out,"media.json"),JSON.stringify(media),{mode:0o600,flag:"wx"});fs.writeFileSync(path.join(out,"report.json"),JSON.stringify({ready:report.every(r=>r.status==="prepared"),entries:report,originalsUnchanged:true},null,2),{mode:0o600,flag:"wx"});}catch(e){fs.rmSync(out,{recursive:true,force:true});throw e;}
  return report;
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
if(require.main===module){if(process.argv.length!==5)throw Error("Usage: node prepare-legacy-media.cjs MANIFEST_JSON LOCAL_ORIGINALS NEW_PRIVATE_DIR");const report=prepareMedia(JSON.parse(fs.readFileSync(process.argv[2],"utf8")),process.argv[3],process.argv[4]);console.log(JSON.stringify({prepared:report.filter(r=>r.status==="prepared").length,review:report.filter(r=>r.status==="review").length}));}
module.exports={prepareMedia,prepareOne,durationOk,compatible};
