"use strict";
// Server-only bridge contract. The owner configures an HTTPS endpoint and its
// scoped credential in the private runtime, never in the public app or state.
// The remote endpoint must authenticate, scope the profile, and enforce
// durable idempotency before requesting the secondary model.
function createSecondaryTransport({endpoint,token,fetchImpl=globalThis.fetch,timeoutMs=65000}){
 const url=new URL(endpoint);
 if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||typeof token!=="string"||(token!=="{{secret:echobridge}}"&&(token.length<32||/\s/.test(token)))||typeof fetchImpl!=="function"||!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>180000)throw Error("Invalid private transport configuration");
 const id=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
 return async ({ownerId,universeId,profileId,requestId,prompt,media,output,voiceId,purpose})=>{
  if(![ownerId,universeId,profileId,requestId].every(id)||typeof prompt!=="string"||!prompt.trim()||prompt.length>24000)throw Error("Invalid private request");
  if(media!==undefined&&(!["image/jpeg","image/gif","video/mp4","audio/wav","audio/mpeg"].includes(media?.mimeType)||typeof media.base64!=="string"||media.base64.length>4000000||!/^[A-Za-z0-9+/]+={0,2}$/.test(media.base64)))throw Error("Invalid private media");
  if(output!==undefined&&(!['photo','voice'].includes(output)||media||output==='photo'&&(prompt.length>2000||voiceId)||output==='voice'&&(prompt.length>500||!/^echo-[fm]-0[1-5]$/.test(voiceId||''))))throw Error('Invalid private generation');
  if(purpose!==undefined&&(purpose!=="community_comments"||output||voiceId||media?.mimeType.startsWith("audio/")))throw Error("Invalid private purpose");
  if(!output&&voiceId)throw Error('Invalid voice selection');
  let response;
  try{
   response=await fetchImpl(url.href,{method:"POST",redirect:"error",signal:AbortSignal.timeout(timeoutMs),headers:{"Content-Type":"application/json","Accept":"application/json","Authorization":"Bearer "+token,"Idempotency-Key":requestId},body:JSON.stringify({version:1,ownerId,universeId,profileId,requestId,prompt,...(purpose?{purpose}:{}),...(media?{media}:{}),...(output?{output,...(voiceId?{voiceId}:{})}:{})})});
  }catch{throw Error("Private text request unavailable; do not retry automatically");}
  if(!response.ok)throw Error("Private text request rejected");
  if(!response.headers.get("content-type")?.toLowerCase().includes("application/json"))throw Error("Invalid private response");
  const reader=response.body?.getReader();if(!reader)throw Error("Empty private response");
  const decoder=new TextDecoder("utf-8",{fatal:true});let body="",size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>(output?4100000:128000)){await reader.cancel();throw Error("Private response too large");}body+=decoder.decode(value,{stream:true});}body+=decoder.decode();}
  catch{throw Error("Invalid private response body");}
  let result;try{result=JSON.parse(body);}catch{throw Error("Invalid private response");}
  if(result?.requestId!==requestId||result?.profileId!==profileId||typeof result.text!=="string"||!result.text.trim()||result.text.length>(output?4000100:24000))throw Error("Invalid private response");
  if(output&&!((output==='photo'?/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/:/^data:audio\/(?:wav|mpeg);base64,[A-Za-z0-9+/]+={0,2}$/).test(result.text)))throw Error('Invalid generated media response');
  return result.text;
 };
}
async function checkSecondary({endpoint,token,ownerId,universeId,fetchImpl=globalThis.fetch}){
 createSecondaryTransport({endpoint,token,fetchImpl});
 if(![ownerId,universeId].every(v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(v)))throw Error("Invalid private scope");
 const response=await fetchImpl(new URL(endpoint).href,{method:"GET",redirect:"error",signal:AbortSignal.timeout(12000),headers:{Accept:"application/json",Authorization:"Bearer "+token,"X-Echo-Owner":ownerId,"X-Echo-Universe":universeId}});
 if(!response.ok||!response.headers.get("content-type")?.includes("application/json")){await response.body?.cancel();throw Error("Bridge readiness rejected");}
 const reader=response.body?.getReader();if(!reader)throw Error("Empty readiness response");
 let total=0,body="";const decoder=new TextDecoder("utf-8",{fatal:true});
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>4096)throw Error("Readiness response too large");body+=decoder.decode(value,{stream:true});}body+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
 const result=JSON.parse(body),keys=["schemaReady","textConfigured","mediaEnabled","audioEnabled","generationEnabled"];
 if(result?.version!==1||result.authenticated!==true||result.providerCalls!==0||keys.some(k=>typeof result[k]!=="boolean"))throw Error("Invalid readiness response");
 return {authenticated:true,...Object.fromEntries(keys.map(k=>[k,result[k]]))};
}
module.exports={createSecondaryTransport,checkSecondary};
