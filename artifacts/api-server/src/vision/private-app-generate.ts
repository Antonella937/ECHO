import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import ffmpeg from "@ffmpeg-installer/ffmpeg";
import { generateCharacterImage } from "../lib/imageGenerationService";
import { spendCredits, refundCredits } from "../lib/creditWallet";
import { fetchStored } from "../routes/supabase-storage";
import { narrateSceneTurn, getVoiceOwnerControls } from "../autonomy/voice-adapter";
import { validMediaHeader } from "../lib/mediaSafety";
const run=promisify(execFile);
export async function generatePrivateAttachment(input:{ownerId:string;universeId:string;characterId:string;requestId:string;kind:"photo"|"voice";prompt:string;voiceId?:string}){
 if(process.env.ECHO_PRIVATE_APP_GENERATION_ENABLED!=="true")throw Error("Generation disabled");
 if(input.kind==="voice"){
  if(process.env.ECHO_PRIVATE_APP_VOICE_GENERATION_ENABLED!=="true"||!/^echo-[fm]-0[1-5]$/.test(input.voiceId||"")||input.prompt.length>500)throw Error("Voice disabled");
  const controls=await getVoiceOwnerControls(input.ownerId);
  if(!controls?.ownerEnabled||controls.preference==="off")throw Error("Voice budget disabled");
  const audio=await narrateSceneTurn({ownerId:input.ownerId,universeId:input.universeId,characterId:input.characterId,basicVoiceId:input.voiceId,text:input.prompt});
  if(!audio||audio.bytes.length>3000000||!["audio/wav","audio/mpeg"].includes(audio.mimeType)||!validMediaHeader(audio.bytes,audio.mimeType))throw Error("Invalid generated audio");
  return "data:"+audio.mimeType+";base64,"+audio.bytes.toString("base64");
 }
 if(process.env.ECHO_PRIVATE_APP_PHOTO_GENERATION_ENABLED!=="true"||input.prompt.length>2000)throw Error("Photo disabled");
 // The existing service still enforces paid-provider activation, owner access,
 // monthly reservation and provider safety checks. No remote reference URLs.
 const charge=await spendCredits(input.ownerId,"photo",1,input.requestId);
 if(!charge.charged)throw Error("Photo credits unavailable");
 let result:Awaited<ReturnType<typeof generateCharacterImage>>;
 try{result=await generateCharacterImage({ownerId:input.ownerId,universeId:input.universeId,characterId:input.characterId,preparedPrompt:input.prompt,style:"natural",referencePaths:[]});}
 catch(error){await refundCredits(input.ownerId,input.requestId);throw error;}
 // A successful provider request is not refunded just because export fails.
 const response=await fetchStored(result.objectPath);
 if(!response.ok||!response.body)throw Error("Generated image unavailable");
 const reader=response.body.getReader();const chunks:Buffer[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>15*1024*1024)throw Error("Generated image too large");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 const dir=await mkdtemp(join(tmpdir(),"echo-private-generated-"));
 try{
  const source=join(dir,"image");await writeFile(source,Buffer.concat(chunks),{mode:0o600});
  const {stdout}=await run(ffmpeg.path,["-nostdin","-v","error","-threads","1","-protocol_whitelist","file,pipe","-i",source,"-vf","scale=640:640:force_original_aspect_ratio=decrease","-frames:v","1","-q:v","8","-f","image2pipe","-vcodec","mjpeg","pipe:1"],{encoding:"buffer",timeout:15000,maxBuffer:1024*1024});
  const data="data:image/jpeg;base64,"+stdout.toString("base64");
  if(data.length>300000||!validMediaHeader(stdout,"image/jpeg"))throw Error("Generated image export invalid");
  return data;
 }finally{await rm(dir,{recursive:true,force:true}).catch(()=>{});}
}
