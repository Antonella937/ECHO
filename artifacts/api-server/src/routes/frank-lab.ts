import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { z } from "zod";
import { requireAuth } from "../middlewares/requireAuth";

// Separate ephemeral test store. No universe, character, DM, memory, or autonomy imports.
type Profile = { id: string; name: string; description: string };
type Turn = { author: string; text: string };
type Session = { id: string; owner: string; channel: string; checkpoint: string; history: Turn[]; touched: number; busy: boolean };
const ids = ["lab-p1", "lab-p2", "lab-p3"] as const;
const ckpts = ["mm010", "a10", "a20"] as const;
const channelSchema = z.enum([...ids, "lab-group"] as const);
const checkpointSchema = z.enum(ckpts);
const createSchema = z.object({channel: channelSchema, checkpoint: checkpointSchema}).strict();
const turnSchema = z.object({speaker: z.enum(ids), text: z.string().trim().max(4000).default("")}).strict();
const profileSchema = z.object({id:z.enum(ids),name:z.string().min(1).max(80),description:z.string().max(400)});
const profilesSchema = z.object({profiles:z.array(profileSchema).length(3)});
const answerSchema = z.object({text:z.string().min(1).max(16000),checkpoint:checkpointSchema,speaker:z.enum(ids)});
const sessions = new Map<string, Session>();
const TTL = 6 * 60 * 60 * 1000;
const MAX_TURNS=48;
const MAX_SESSIONS=24;
let inferenceBusy = false;
const router: IRouter = Router();

function configuration() {
  if (process.env.ECHO_FRANK_LAB_ENABLED !== "true") return null;
  const owner=process.env.ECHO_FRANK_LAB_OWNER_ID?.trim();
  const secret=process.env.ECHO_FRANK_LAB_TOKEN;
  const origin=process.env.ECHO_FRANK_LAB_ORIGIN;
  if (!owner || !secret || secret.length<32 || !origin) return null;
  try {
    const u=new URL(origin);
    if (u.protocol!=="https:" || u.username || u.password || u.pathname!=="/" || u.search || u.hash) return null;
    return {owner,secret,origin:u.origin};
  } catch { return null; }
}
router.use("/frank-lab",requireAuth, (req,res,next) => {
  const c=configuration();
  if (!c || req.userId!==c.owner) {res.status(404).json({error:"FRANK_LAB_DISABLED"});return;}
  res.setHeader("Cache-Control","private, no-store");
  for (const [id,s] of sessions) if (!s.busy && Date.now()-s.touched>TTL) sessions.delete(id);
  next();
});
function publicSession(s:Session) {
  return {id:s.id,channel:s.channel,checkpoint:s.checkpoint,history:s.history,touched:s.touched,busy:s.busy};
}
async function worker(path:"/profiles"|"/generate",payload?:unknown):Promise<unknown> {
  const c=configuration();
  if (!c) throw new Error("DISABLED");
  const response=await fetch(c.origin+path,{method:payload===undefined?"GET":"POST",redirect:"error",signal:AbortSignal.timeout(90_000),
    headers:{Authorization:"Bearer "+c.secret,"Content-Type":"application/json"},body:payload===undefined?undefined:JSON.stringify(payload)});
  if (!response.ok) throw new Error("INFERENCE_UNAVAILABLE");
  const data=await response.text();
  if (data.length>64_000) throw new Error("INVALID_RESPONSE");
  return JSON.parse(data);
}
router.get("/frank-lab",async(req,res)=>{
  try {
    const data=profilesSchema.parse(await worker("/profiles"));
    if(new Set(data.profiles.map(p=>p.id)).size!==3) throw new Error("INVALID_PROFILES");
    res.json({profiles:data.profiles,sessions:[...sessions.values()].filter(s=>s.owner===req.userId).map(publicSession),checkpoints:ckpts,ephemeral:true});
  } catch {res.status(503).json({error:"FRANK_OFFLINE"});}
});
router.post("/frank-lab/sessions",(req,res)=>{
  const p=createSchema.safeParse(req.body);
  if(!p.success){res.status(400).json({error:"INVALID_LAB_SESSION"});return;}
  if([...sessions.values()].filter(s=>s.owner===req.userId).length>=MAX_SESSIONS){res.status(429).json({error:"LAB_SESSION_LIMIT"});return;}
  const s:Session={id:"frank-lab-"+randomUUID(),owner:req.userId!,channel:p.data.channel,checkpoint:p.data.checkpoint,history:[],touched:Date.now(),busy:false};
  sessions.set(s.id,s);res.status(201).json(publicSession(s));
});
router.delete("/frank-lab/sessions/:id",(req,res)=>{
  const s=sessions.get(String(req.params.id));
  if(!s || s.owner!==req.userId){res.status(404).json({error:"LAB_SESSION_NOT_FOUND"});return;}
  if(s.busy){res.status(409).json({error:"LAB_BUSY"});return;}
  sessions.delete(s.id);res.status(204).end();
});
router.post("/frank-lab/sessions/:id/turn",async(req,res)=>{
  const s=sessions.get(String(req.params.id));
  if(!s || s.owner!==req.userId){res.status(404).json({error:"LAB_SESSION_NOT_FOUND"});return;}
  const p=turnSchema.safeParse(req.body);
  if(!p.success || (s.channel!=="lab-group" && (s.channel!==p.data.speaker || !p.data.text)) || (!p.data.text && s.history.length===0)){
    res.status(400).json({error:"INVALID_LAB_TURN"});return;
  }
  if(s.busy || inferenceBusy){res.status(409).json({error:"LAB_BUSY"});return;}
  if(s.history.length+(p.data.text?2:1)>MAX_TURNS){res.status(429).json({error:"LAB_TURN_LIMIT"});return;}
  s.busy=true;inferenceBusy=true;
  try {
    const history=[...s.history,...(p.data.text?[{author:"user",text:p.data.text}]:[])];
    // Only the test conversation is sent. No ECHO identifiers or production data.
    const response=answerSchema.parse(await worker("/generate",{channel:s.channel,speaker:p.data.speaker,checkpoint:s.checkpoint,history}));
    if(response.checkpoint!==s.checkpoint || response.speaker!==p.data.speaker) throw new Error("INVALID_RESPONSE");
    s.history=[...history,{author:response.speaker,text:response.text}];s.touched=Date.now();s.busy=false;
    res.json(publicSession(s));
  } catch {res.status(503).json({error:"FRANK_OFFLINE_OR_GENERATION_FAILED"});}
  finally {s.busy=false;inferenceBusy=false;}
});
export default router;
