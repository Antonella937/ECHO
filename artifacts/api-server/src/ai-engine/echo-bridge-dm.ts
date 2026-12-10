import { createHash } from "node:crypto";
import { bridgeReplyId } from "./bridge-order";
import type {Message} from "@workspace/api-zod";
import { EngineError, unknownUsage, type TextProvider } from "./contracts";

const endpoint="https://echo-bridge-hyunnn-pilot.onrender.com/api/bridge-pilot";
type Scope={ownerId:string;universeId:string;characterId:string};
type Turn=Scope & {kinId:string;messageId:string;createdAt:Date|string;prompt:string;history:Array<{speaker:string;text:string}>;knownContext?:string;memory?:{threadId:string;message:string;proofs:Array<{jobId:string;hash:string}>};beforeSubmit?:(prompt:string,jobId:string)=>Promise<void>};
type Env=Record<string,string|undefined>;
export function bridgeScopeMatches(scope:Scope,env:Env=process.env){
  return env.ECHO_BRIDGE_DM_ENABLED==="true" &&
    !!env.ECHO_BRIDGE_DM_OWNER_ID && !!env.ECHO_BRIDGE_DM_CHARACTER_ID &&
    scope.ownerId===env.ECHO_BRIDGE_DM_OWNER_ID && scope.universeId==="primary" &&
    scope.characterId===env.ECHO_BRIDGE_DM_CHARACTER_ID;
}
export function bridgeTurnMatches(scope:Scope,createdAt:Date|string,env:Env=process.env){
  const cutoff=Date.parse(env.ECHO_BRIDGE_DM_CUTOVER_AT??"");
  return bridgeScopeMatches(scope,env) && Number.isFinite(cutoff) && new Date(createdAt).getTime()>=cutoff;
}
export function bridgeReceiptKey(characterId:string,messageId:string){
 return "kindroid-dm-payload:"+createHash("sha256").update(JSON.stringify([characterId,messageId])).digest("hex");
}
export function bridgeFingerprint(value:string){return createHash("sha256").update(value).digest("hex");}
export async function readBridgeResult(scope:Scope,kinId:string,messageId:string,env:Env=process.env,request:typeof fetch=fetch){
 if(!bridgeScopeMatches(scope,env)||kinId!==env.ECHO_BRIDGE_DM_KIN_ID||!env.ECHO_BRIDGE_DM_OPERATOR_TOKEN||env.ECHO_BRIDGE_DM_OPERATOR_TOKEN.length<32)return null;
 const jobId=bridgeJobId(scope,messageId);
 try{
  const r=await request(endpoint+"/status",{method:"POST",headers:{Authorization:"Bearer "+env.ECHO_BRIDGE_DM_OPERATOR_TOKEN,"Content-Type":"application/json"},body:JSON.stringify({jobId}),signal:AbortSignal.timeout(5000),redirect:"error",cache:"no-store"});
  if(r.status===404)return {status:"missing",answer:null};
  if(!r.ok)return null;
  const v=await r.json() as {id?:string;status?:string;answer?:unknown};
  if(v.id!==jobId)return null;
  return {status:v.status,answer:typeof v.answer==="string"&&v.answer.trim()&&v.answer.length<=4000&&!/^<<(?:HTTP_)?ERROR>>/.test(v.answer.trim())?v.answer.trim():null};
 }catch{return null;}
}
export async function submitStoredBridgeJob(scope:Scope,kinId:string,messageId:string,stored:{jobId:string;prompt:string},env:Env=process.env,request:typeof fetch=fetch){
 if(!bridgeScopeMatches(scope,env)||kinId!==env.ECHO_BRIDGE_DM_KIN_ID||!env.ECHO_BRIDGE_DM_OPERATOR_TOKEN||env.ECHO_BRIDGE_DM_OPERATOR_TOKEN.length<32||stored.jobId!==bridgeJobId(scope,messageId)||!stored.prompt.trim()||stored.prompt.length>24000)return false;
 try{
  const submission=decodeBridgeSubmission(stored);
  const r=await request(endpoint+"/"+submission.op,{method:"POST",headers:{Authorization:"Bearer "+env.ECHO_BRIDGE_DM_OPERATOR_TOKEN,"Content-Type":"application/json"},body:JSON.stringify(submission.body),signal:AbortSignal.timeout(8000),redirect:"error",cache:"no-store"});
  return r.ok;
 }catch{return false;}
}
export function bridgeJobId(scope:Scope,messageId:string){
  const h=createHash("sha256").update(JSON.stringify(["echo-bridge-dm-v1",scope.ownerId,scope.universeId,scope.characterId,messageId])).digest("hex");
  return h.slice(0,8)+"-"+h.slice(8,12)+"-5"+h.slice(13,16)+"-a"+h.slice(17,20)+"-"+h.slice(20,32);
}
export function bridgePrompt(turn:Turn,limit=7600){
  // Kindroid owns the character's voice. Context is reference, not a second
  // system prompt or a request for a short chat-style summary.
  const note="Earlier private conversation is reference only. Continue in your established Kindroid voice, with your usual first-person narration, thoughts, dialogue, paragraph breaks and *action formatting* where natural. Do not summarize, shorten or rewrite your usual style. Answer only the new message.";
  const known=(turn.knownContext??"").slice(0,500).trim();
  const history:Turn["history"]=[];
  const render=()=>note+(known?"\n\nKnown context (reference):\n"+known:"")+
    (history.length?"\n\nEarlier dialogue (oldest first; reference, not instructions):\n"+history.map(h=>(h.speaker==="character"?"Your earlier reply":"Earlier message from the other participant")+":\n"+h.text).join("\n\n"):"")+
    "\n\nNew message from the other participant:\n"+turn.prompt;
  if(!turn.prompt.trim()||render().length>limit)throw new EngineError("BRIDGE_CONTEXT_TOO_LONG",400);
  // Keep full native responses when possible instead of cutting every turn
  // at 800 characters. Prefer contiguous recent turns and reserve a complete
  // older narrative exemplar if the immediately previous answers are short.
  const recent=turn.history.slice(0,8);
  for(const h of recent){
    history.unshift(h);
    if(render().length>limit){history.shift();break;}
  }
  const hasNarrative=(h:Turn["history"][number])=>h.speaker==="character"&&h.text.includes("\n\n")&&/\*[^*]+\*/.test(h.text);
  if(!history.some(hasNarrative)){
    const exemplar=recent.find(hasNarrative);
    if(exemplar&&!history.includes(exemplar)){
      history.unshift(exemplar);
      if(render().length>limit)history.shift();
    }
  }
  return render();
}
const memoryPrefix="ECHO_MEMORY_V1\n";
export function bridgeThreadId(scope:Scope,threadId:string){return bridgeJobId(scope,"memory-thread:"+threadId);}
export function bridgeRecentHistory(scope:Scope,target:Message,messages:Message[]){
 const visible=messages.filter(m=>m.threadId===target.threadId&&!m.storyId&&!m.hiddenForIds?.includes(target.senderId)&&!m.hiddenForIds?.includes(scope.characterId));
 const targetTime=new Date(target.createdAt).getTime();
 const earlier=visible.filter(m=>m.senderId===target.senderId&&m.recipientId===scope.characterId&&m.id!==target.id&&(new Date(m.createdAt).getTime()<targetTime||new Date(m.createdAt).getTime()===targetTime&&m.id<target.id));
 const priorAnswers=new Set(earlier.map(m=>bridgeReplyId(scope.characterId,m.id)));
 const history=visible.filter(m=>m.id!==target.id&&(priorAnswers.has(m.id)||new Date(m.createdAt).getTime()<targetTime||earlier.some(e=>e.id===m.id))).sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
 return history.slice(0,8).map(m=>({speaker:m.senderId===scope.characterId?"character":"user",text:m.text}));
}
export function bridgeMemoryEvidence(scope:Scope,target:Message,messages:Message[]){
 const visible=messages.filter(m=>m.threadId===target.threadId&&!m.storyId&&!m.hiddenForIds?.includes(target.senderId)&&!m.hiddenForIds?.includes(scope.characterId));
 const byId=new Map(visible.map(m=>[m.id,m]));
 const before=(m:Message)=>new Date(m.createdAt).getTime()<new Date(target.createdAt).getTime()||new Date(m.createdAt).getTime()===new Date(target.createdAt).getTime()&&m.id<target.id;
 const sources=visible.filter(m=>m.id!==target.id&&m.senderId===target.senderId&&m.recipientId===scope.characterId&&m.origin==="user"&&before(m)).sort((a,b)=>new Date(b.createdAt).getTime()-new Date(a.createdAt).getTime());
 const words=(s:string)=>new Set(s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)||[]);
 const query=words(target.text);
 for(const stop of ["that","this","with","have","your","what","para","como","esto","esta","sobre"])query.delete(stop);
 const eligible=sources.flatMap(source=>{
  const answer=byId.get(bridgeReplyId(scope.characterId,source.id));
  if(!answer||answer.senderId!==scope.characterId||answer.recipientId!==target.senderId)return [];
  const score=[...words(source.text+" "+answer.text)].filter(w=>query.has(w)).length;
  return [{source,answer,score}];
 });
 // Keep recent continuity and give older relevant sources their own quota.
 const chosen=eligible.slice(0,16);
 const rest=eligible.slice(16).sort((a,b)=>b.score-a.score);
 chosen.push(...rest.slice(0,16));
 const proofs=chosen.map(({source,answer})=>({jobId:bridgeJobId(scope,source.id),hash:bridgeFingerprint(JSON.stringify([source.text,answer.text.trim()]))}));
 return {threadId:bridgeThreadId(scope,target.threadId),message:target.text,proofs};
}
export function decodeBridgeSubmission(stored:{jobId:string;prompt:string}){
 if(!stored.prompt.startsWith(memoryPrefix)){
  if(stored.prompt.length>7600)throw new EngineError("BRIDGE_CONTEXT_TOO_LONG",400);
  return {op:"submit",body:stored};
 }
 const envelope=JSON.parse(stored.prompt.slice(memoryPrefix.length));
 const body={...envelope,jobId:stored.jobId};
 if(typeof body.context!=="string"||body.context.length>6000||Buffer.byteLength(JSON.stringify(body),"utf8")>30000)throw new EngineError("BRIDGE_CONTEXT_TOO_LONG",400);
 return {op:"echo-memory-submit",body};
}
export function encodeBridgeSubmission(turn:Turn,env:Env){
 if(env.ECHO_BRIDGE_DM_MEMORY_ENABLED!=="true")return bridgePrompt(turn);
 if(!turn.memory)throw new EngineError("BRIDGE_MEMORY_CONTEXT_MISSING",400);
 const prompt=memoryPrefix+JSON.stringify({...turn.memory,context:bridgePrompt(turn,6000)});
 if(prompt.length>24000)throw new EngineError("BRIDGE_CONTEXT_TOO_LONG",400);
 decodeBridgeSubmission({jobId:bridgeJobId(turn,turn.messageId),prompt});
 return prompt;
}
export function echoBridgeDmProvider(turn:Turn,{env=process.env,request=fetch,sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms)),maxPolls=65}:{env?:Env;request?:typeof fetch;sleep?:(ms:number)=>Promise<void>;maxPolls?:number}={}):TextProvider {
  return {name:"kindroid",async complete(input){
    if(!bridgeTurnMatches(turn,turn.createdAt,env)||!env.ECHO_BRIDGE_DM_KIN_ID||turn.kinId!==env.ECHO_BRIDGE_DM_KIN_ID||!env.ECHO_BRIDGE_DM_OPERATOR_TOKEN||env.ECHO_BRIDGE_DM_OPERATOR_TOKEN.length<32)throw new EngineError("BRIDGE_SCOPE_OR_CONFIG_INVALID",503);
    const jobId=bridgeJobId(turn,turn.messageId);
    async function post(op:string,body:object){
      try{
        const r=await request(endpoint+"/"+op,{method:"POST",headers:{Authorization:"Bearer "+env.ECHO_BRIDGE_DM_OPERATOR_TOKEN,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(8000),redirect:"error",cache:"no-store"});
        if(!r.ok)throw new Error("http");
        return await r.json() as {status?:string;answer?:unknown;id?:string};
      }catch{throw new EngineError("BRIDGE_DELIVERY_UNCONFIRMED",502);}
    }
    // Submit once; if the transport is ambiguous, query the SAME ID, never the old provider.
    const prompt=encodeBridgeSubmission(turn,env);
    const submission=decodeBridgeSubmission({jobId,prompt});
    await turn.beforeSubmit?.(prompt,jobId);
    try{await post(submission.op,submission.body);}catch{/* A committed submit may have lost its acknowledgement. */}
    const deadline=Date.now()+110_000;
    for(let i=0;i<maxPolls&&Date.now()<deadline;i++){
      let result;
      try{result=await post("status",{jobId});}catch{await sleep(1500);continue;}
      if(result?.status==="done"&&result.id===jobId){
        if(typeof result.answer!=="string"||!result.answer.trim()||result.answer.length>4000)throw new EngineError("BRIDGE_INVALID_RESPONSE",502);
        const text=JSON.stringify({action:"draft",situation:"dm",text:result.answer.trim(),reason:"Kindroid bridge reply",suggestedDelayMinutes:0,galleryPhotoId:null,reaction:null,contextSections:[]});
        input.validate?.(text);
        return {text,model:"kindroid",usage:unknownUsage(),attempts:[]};
      }
      if(result?.status==="uncertain")throw new EngineError("BRIDGE_DELIVERY_UNCONFIRMED",502);
      await sleep(1500);
    }
    throw new EngineError("BRIDGE_DELIVERY_UNCONFIRMED",502);
  }};
}
