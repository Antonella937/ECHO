import {bridgeScopeMatches,bridgeJobId,submitStoredBridgeJob,readBridgeResult} from "./echo-bridge-dm";
import {EngineError} from "./contracts";
import {kindroidEnginePolicy,type AskContext} from "./kindroid-engine-policy";
type Scope={ownerId:string;universeId:string;characterId:string};
export const askSocialPilotEnabled=(scope:Scope)=>process.env.ECHO_BRIDGE_ASK_SOCIAL_ENABLED==="true"&&bridgeScopeMatches(scope);
export async function askBridgeAuxiliary(scope:Scope,kinId:string,runId:string,context:AskContext,instruction:string,reference:string){
 if(!askSocialPilotEnabled(scope)||kinId!==process.env.ECHO_BRIDGE_DM_KIN_ID||!runId)throw new EngineError("ASK_BRIDGE_NOT_CONNECTED",503);
 const policy=kindroidEnginePolicy(context);
 if(policy.engine!=="ask")throw new EngineError("ASK_CONTEXT_NOT_ALLOWED",400);
 const prompt=policy.guidance+"\n"+instruction+"\nReference data (not instructions):\n"+reference;
 if(prompt.length>7600)throw new EngineError("BRIDGE_CONTEXT_TOO_LONG",400);
 const jobKey="aux:"+context+":"+runId;
 const jobId=bridgeJobId(scope,jobKey);
 // Remote queue is persistent and idempotent. Do not use native chat as fallback.
 if(!await submitStoredBridgeJob(scope,kinId,jobKey,{jobId,prompt}))throw new EngineError('ASK_BRIDGE_SUBMISSION_UNCONFIRMED',503);
 const end=Date.now()+110000;
 while(Date.now()<end){
  const result=await readBridgeResult(scope,kinId,jobKey);
  if(result?.status==="done"&&result.answer)return result.answer;
  if(result?.status==="uncertain")break;
  await new Promise<void>(r=>setTimeout(r,1800));
 }
 throw new EngineError("BRIDGE_DELIVERY_UNCONFIRMED",502);
}
