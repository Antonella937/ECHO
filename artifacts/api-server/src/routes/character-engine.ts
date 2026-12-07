import { Router } from 'express';
import { z } from 'zod';
import { db } from '@workspace/db';
import { sql } from 'drizzle-orm';
import { requireAuth } from '../middlewares/requireAuth';
import { characterEngine, supportsCharacterEngine } from '../ai-engine/character-engine';

const scope=z.object({universeId:z.string().min(1).max(120).default('primary'),characterId:z.string().min(1).max(120)}).strict();
const change=scope.extend({engine:z.enum(['kyrune','default']),detachKindroid:z.boolean().default(false)}).strict();
export const characterEngineRouter=Router();
characterEngineRouter.get('/ai-engine/character-engine',requireAuth,async(req,res)=>{
  const p=scope.safeParse(req.query);
  if(!p.success){res.status(400).json({error:'INVALID_ENGINE_SCOPE'});return;}
  const owner=req.userId!,{universeId,characterId}=p.data;
  if(!supportsCharacterEngine(owner,universeId)){res.status(403).json({error:'ENGINE_OVERRIDE_UNAVAILABLE'});return;}
  try{
    const found=await db.execute(sql`SELECT 1 FROM echo_universes u WHERE u.owner_id=${owner} AND u.universe_id=${universeId}
      AND u.archived_at IS NULL AND u.deleted_at IS NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'characters') c
      WHERE c->>'id'=${characterId} AND c->>'id'<>u.state->>'primaryCharacterId' AND c->>'archived' IS DISTINCT FROM 'true')`);
    if(!found.rows.length){res.status(404).json({error:'CHARACTER_NOT_AVAILABLE'});return;}
    res.json({engine:await characterEngine(owner,universeId,characterId)});
  }catch{res.status(503).json({error:'ENGINE_OVERRIDE_UNAVAILABLE'});}
});
characterEngineRouter.put('/ai-engine/character-engine',requireAuth,async(req,res)=>{
  const p=change.safeParse(req.body);
  if(!p.success){res.status(400).json({error:'INVALID_ENGINE_CHANGE'});return;}
  const owner=req.userId!,{universeId,characterId,engine,detachKindroid}=p.data;
  if(!supportsCharacterEngine(owner,universeId)){res.status(403).json({error:'ENGINE_OVERRIDE_UNAVAILABLE'});return;}
  try{
    const result=await db.transaction(async tx=>{
      const found=await tx.execute(sql`SELECT 1 FROM echo_universes u WHERE u.owner_id=${owner} AND u.universe_id=${universeId}
        AND u.archived_at IS NULL AND u.deleted_at IS NULL AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'characters') c
        WHERE c->>'id'=${characterId} AND c->>'id'<>u.state->>'primaryCharacterId' AND c->>'archived' IS DISTINCT FROM 'true') FOR UPDATE`);
      if(!found.rows.length)return 'missing';
      const linked=await tx.execute(sql`SELECT enabled FROM echo_kindroid_character_links WHERE owner_id=${owner} AND universe_id=${universeId} AND character_id=${characterId} FOR UPDATE`);
      if(engine==='kyrune'&&linked.rows[0]?.enabled===true&&!detachKindroid)return 'linked';
      if(engine==='kyrune'){
        // Keep the old mapping, histories and memories. Never delete a Kin.
        if(detachKindroid)await tx.execute(sql`UPDATE echo_kindroid_character_links SET enabled=false,updated_at=now()
          WHERE owner_id=${owner} AND universe_id=${universeId} AND character_id=${characterId} AND enabled=true`);
        await tx.execute(sql`INSERT INTO echo_character_engine_overrides(owner_id,universe_id,character_id,engine)
          VALUES(${owner},${universeId},${characterId},'kyrune')
          ON CONFLICT(owner_id,universe_id,character_id) DO UPDATE SET engine='kyrune',updated_at=now()`);
      }else{
        await tx.execute(sql`DELETE FROM echo_character_engine_overrides WHERE owner_id=${owner} AND universe_id=${universeId} AND character_id=${characterId}`);
        // Do not silently re-enable a deleted/reused remote slot.
      }
      return 'saved';
    });
    if(result==='missing'){res.status(404).json({error:'CHARACTER_NOT_AVAILABLE'});return;}
    if(result==='linked'){res.status(409).json({error:'CONFIRM_KINDROID_DETACH'});return;}
    res.json({engine:await characterEngine(owner,universeId,characterId)});
  }catch{res.status(503).json({error:'ENGINE_OVERRIDE_UNAVAILABLE'});}
});
