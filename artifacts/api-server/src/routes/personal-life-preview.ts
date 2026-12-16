import {Router} from "express";
import {z} from "zod";
import {readUniverse} from "../lib/universeRepository";
import {requireAuth} from "../middlewares/requireAuth";
import {resolvePhoneIdentity, analyzePhoneLife, selectLifeSources, lifeCandidateStillCurrent, type ConversationMessage, type PhoneIdentity} from "../ai-engine/personal-life-pilot";

const id=z.string().min(1).max(120);
const configuration=z.object({ownerId:id,universeId:id,canonicalId:id,profileIds:z.array(id).length(2)}).strict();
const request=z.object({universeId:id,characterId:id}).strict();
type Profile={id:string;archived?:boolean;name?:string;occupation?:string;configuration?:{personality?:unknown;routine?:unknown;voice?:{outputLanguage?:string}}};
type World={characters?:Profile[];primaryCharacterId?:string;settings?:{autonomyPaused?:boolean};messages?:Array<Omit<ConversationMessage,"createdAt">&{createdAt:string|Date;historyOnly?:boolean}>};
type Infer=(system:string,context:string)=>Promise<unknown>;
function config(){
 if(process.env.ECHO_FRANK_PERSONAL_LIFE_PILOT!=="preview")return;
 try {const q=configuration.safeParse(JSON.parse(process.env.ECHO_FRANK_PERSONAL_LIFE_SCOPE??"null"));return q.success?q.data:undefined;} catch{return;}
}
function snapshot(world:World,identity:PhoneIdentity){
 const account=world.characters?.find(c=>c.id===identity.canonicalId&&!c.archived);
 if(!account||identity.profileIds.includes(world.primaryCharacterId??""))throw Error("PILOT_IDENTITY_INVALID");
 const messages=(world.messages??[]).filter(m=>!m.historyOnly&&(typeof m.createdAt==="string"||m.createdAt instanceof Date)).map(m=>({...m,createdAt:m.createdAt instanceof Date?m.createdAt.toISOString():m.createdAt}));
 return {account,messages};
}
/** Mount only on the owner's authenticated private API. This intentionally
 * reads no other universes, makes no DB writes and never calls Kindroid.
 * An explicit local provider is passed by the deployment composition root. */
export function personalLifePreviewRouter(infer:Infer){
 const router=Router();let running=false;let lastAttempt=0;
 router.get("/character-phone/personal-life/identity",requireAuth,async(req,res)=>{
  const q=request.safeParse(req.query),scope=config();
  if(!q.success){res.sendStatus(400);return;}
  if(!scope||scope.ownerId!==req.userId||scope.universeId!==q.data.universeId||!scope.profileIds.includes(q.data.characterId)){res.sendStatus(404);return;}
  try {
   const u=await readUniverse(scope.ownerId,scope.universeId),world=u.state as World|null;
   if(!world){res.sendStatus(404);return;}
   const identity=resolvePhoneIdentity(q.data.characterId,(world.characters??[]).filter(c=>!c.archived).map(c=>c.id),[{canonicalId:scope.canonicalId,profileIds:scope.profileIds}]);
   snapshot(world,identity);
   res.setHeader("Cache-Control","private, no-store");res.json(identity);
  }catch{res.sendStatus(409);}
 });
 router.post("/character-phone/personal-life/preview",requireAuth,async(req,res)=>{
  const q=request.safeParse(req.body),scope=config();
  if(!q.success){res.sendStatus(400);return;}
  if(!scope||scope.ownerId!==req.userId||scope.universeId!==q.data.universeId||!scope.profileIds.includes(q.data.characterId)){res.sendStatus(404);return;}
  if(running||Date.now()-lastAttempt<60000){res.sendStatus(429);return;}
  running=true;
  try {
   const first=await readUniverse(scope.ownerId,scope.universeId),world=first.state as World|null;
   if(!world||world.settings?.autonomyPaused===true){res.sendStatus(409);return;}
   const identity=resolvePhoneIdentity(q.data.characterId,(world.characters??[]).filter(c=>!c.archived).map(c=>c.id),[{canonicalId:scope.canonicalId,profileIds:scope.profileIds}]);
   const {account,messages}=snapshot(world,identity);
   const now=new Date();lastAttempt=Date.now();
   const candidates=await analyzePhoneLife({scope:{ownerId:scope.ownerId,universeId:scope.universeId,characterId:identity.canonicalId},identity,messages,now,enabled:true,personality:JSON.stringify({name:account.name,occupation:account.occupation,personality:account.configuration?.personality,routine:account.configuration?.routine,language:account.configuration?.voice?.outputLanguage}),infer});
   const latest=await readUniverse(scope.ownerId,scope.universeId),fresh=latest.state as World|null;
   if(!fresh||fresh.settings?.autonomyPaused===true||latest.revision!==first.revision||JSON.stringify(config())!==JSON.stringify(scope)){res.sendStatus(409);return;}
   const current=selectLifeSources(identity,snapshot(fresh,identity).messages,now,200);
   if(candidates.some(c=>!lifeCandidateStillCurrent(c,current))){res.sendStatus(409);return;}
   res.setHeader("Cache-Control","private, no-store");res.json({identity,candidates,mode:"preview",persisted:false});
  }catch{res.status(503).json({error:"PERSONAL_LIFE_PREVIEW_UNAVAILABLE"});}
  finally{running=false;}
 });
 return router;
}
