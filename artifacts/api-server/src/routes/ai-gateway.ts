import {Router} from 'express';
import {z} from 'zod';
import {requireAuth} from '../middlewares/requireAuth';
import {gatewayClient} from '../ai-engine/gateway-client';

const router=Router();
const request=gatewayClient();
const id=z.string().regex(/^[a-f0-9]{32}$/);
const key=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
router.use('/ai-engine/gateway',requireAuth,(req,res,next)=>{
  if(process.env.ECHO_AI_GATEWAY_ENABLED!=='true'||!process.env.ECHO_AI_GATEWAY_OWNER||
    req.userId!==process.env.ECHO_AI_GATEWAY_OWNER){res.status(404).json({error:'NOT_FOUND'});return;}
  next();
});
router.get('/ai-engine/gateway/access',(_req,res)=>{res.set('Cache-Control','no-store');res.json({allowed:true});});
router.get('/ai-engine/gateway/status',async(_req,res)=>{
  res.set('Cache-Control','no-store');
  try{const r=await request('/v1/status');res.status(r.status===200?200:503).json(r.status===200?r.data:{error:'GATEWAY_UNAVAILABLE'});}
  catch{res.status(503).json({error:'GATEWAY_UNAVAILABLE'});}
});
// This is intentionally synthetic only. No browser-provided prompt or character context.
router.post('/ai-engine/gateway/smoke',async(req,res)=>{
  if(process.env.ECHO_AI_GATEWAY_SMOKE_ENABLED!=='true'){res.status(404).json({error:'NOT_FOUND'});return;}
  const parsed=z.object({idempotencyKey:key}).strict().safeParse(req.body);
  if(!parsed.success){res.status(400).json({error:'INVALID_REQUEST'});return;}
  try{
    const r=await request('/v1/jobs',{owner:req.userId!,idempotency_key:'smoke-'+parsed.data.idempotencyKey,engine:'frank',
      payload:{model:'frank-a10',stream:false,max_tokens:64,messages:[
        {role:'system',content:'Fictional rehearsal was moved from Thursday to Friday at 8 PM. Answer in plain dialogue only.'},
        {role:'user',content:'When is rehearsal now?'}]}});
    res.status(r.status===202?202:r.status===400?400:503).json(r.data);
  }catch{res.status(503).json({error:'GATEWAY_SUBMISSION_UNCONFIRMED'});}
});
router.get('/ai-engine/gateway/jobs/:id',async(req,res)=>{
  const parsed=id.safeParse(req.params.id);
  if(!parsed.success){res.status(400).json({error:'INVALID_JOB'});return;}
  try{
    const r=await request('/v1/jobs/get',{owner:req.userId!,id:parsed.data});
    res.status(r.status===200?200:r.status===404?404:503).json(r.data);
  }catch{res.status(503).json({error:'GATEWAY_UNAVAILABLE'});}
});
router.post('/ai-engine/gateway/jobs/:id/cancel',async(req,res)=>{
  const parsed=id.safeParse(req.params.id);
  if(!parsed.success){res.status(400).json({error:'INVALID_JOB'});return;}
  try{
    const r=await request('/v1/jobs/cancel',{owner:req.userId!,id:parsed.data});
    res.status(r.status===200?200:503).json(r.data);
  }catch{res.status(503).json({error:'GATEWAY_UNAVAILABLE'});}
});
export const aiGatewayRouter=router;
