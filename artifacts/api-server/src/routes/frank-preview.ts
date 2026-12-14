import { Router } from 'express';
import { z } from 'zod';
import { SaveUniverseBody } from '@workspace/api-zod';
import { requireAuth } from '../middlewares/requireAuth';
import { readUniverse } from '../lib/universeRepository';
import { buildCharacterContext } from '../ai-engine/context';
import { runFrankTrialWithJournal } from '../ai-engine/frank-trial-journal';
import { DEFAULT_DM_CONVERSATION_PREFERENCES } from '../ai-engine/dm-conversation-preferences';
import { localCompletion } from '../ai-engine/local-completion';

const scope=z.string().min(1).max(120);
const requestSchema=z.object({universeId:scope,characterId:scope,recipientId:scope,query:z.string().trim().min(1).max(4000)}).strict();
let generate:ReturnType<typeof localCompletion>|undefined;
export const frankPreviewRouter=Router();
frankPreviewRouter.post('/ai-engine/frank-preview',requireAuth,async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  const p=requestSchema.safeParse(req.body);
  if(!p.success){res.status(400).json({error:'INVALID_FRANK_PREVIEW'});return;}
  const owner=req.userId!,{universeId,characterId,recipientId,query}=p.data;
  const allowed=()=>process.env.ECHO_FRANK_TRIAL_ENABLED==='true'&&
    owner===process.env.ECHO_FRANK_TRIAL_OWNER&&universeId===process.env.ECHO_FRANK_TRIAL_UNIVERSE&&
    characterId===process.env.ECHO_FRANK_TRIAL_CHARACTER&&recipientId===process.env.ECHO_FRANK_TRIAL_RECIPIENT&&characterId!==recipientId;
  if(!allowed()){res.status(403).json({error:'FRANK_TRIAL_NOT_ALLOWED'});return;}
  try{
    const snapshot=await readUniverse(owner,universeId);
    const parsed=SaveUniverseBody.safeParse({state:snapshot.state,expectedRevision:snapshot.revision});
    if(!parsed.success){res.status(404).json({error:'FRANK_TRIAL_UNIVERSE_UNAVAILABLE'});return;}
    const state=parsed.data.state;
    if(!state.characters.some(c=>c.id===characterId&&!c.archived)||!state.characters.some(c=>c.id===recipientId&&!c.archived)){
      res.status(404).json({error:'FRANK_TRIAL_CHARACTER_UNAVAILABLE'});return;
    }
    generate??=localCompletion({url:process.env.ECHO_FRANK_COMPLETIONS_URL,model:process.env.ECHO_FRANK_MODEL,maxTokens:512});
    const result=await runFrankTrialWithJournal({
      scope:{ownerId:owner,universeId,characterId},channel:'dm',mode:'preview',query,
      preferences:DEFAULT_DM_CONVERSATION_PREFERENCES,media:{kind:'none'},
    },{
      allowed:async()=>allowed(),
      readCharacterContext:async()=>buildCharacterContext(state,{characterId,universeId,situation:'dm',recipientId}).serialized,
      generate,
    });
    res.json(result);
  }catch(error){
    const busy=error instanceof Error&&error.message==='LOCAL_MODEL_BUSY';
    res.status(busy?429:503).json({error:busy?'FRANK_PREVIEW_BUSY':'FRANK_PREVIEW_UNAVAILABLE',executed:false});
  }
});
