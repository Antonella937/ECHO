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

const bridgeScope=z.object({universeId:z.literal('primary').default('primary'),characterId:z.string().min(1).max(120)}).strict();
const bridgeInput=bridgeScope.extend({kindroidCharacterId:z.string().min(1).max(120),kindroidGroupId:z.string().regex(/^[A-Za-z0-9_-]{10,120}$/),confirmDedicatedGroup:z.literal(true)}).strict();
characterEngineRouter.get('/ai-engine/hybrid-peer',requireAuth,async(req,res)=>{
 const p=bridgeScope.safeParse(req.query);if(!p.success){res.status(400).json({error:'INVALID_BRIDGE_SCOPE'});return;}
 const owner=req.userId!,{universeId,characterId}=p.data;
 if(!supportsCharacterEngine(owner,universeId)){res.status(403).json({error:'ENGINE_OVERRIDE_UNAVAILABLE'});return;}
 try{
  if(await characterEngine(owner,universeId,characterId)!=='kyrune'){res.status(409).json({error:'KYRUNE_CHARACTER_REQUIRED'});return;}
  const peers=await db.execute(sql`SELECT c->>'id' AS id,c->>'name' AS name, b.kindroid_group_id IS NOT NULL AS linked
    FROM echo_universes u CROSS JOIN LATERAL jsonb_array_elements(u.state->'characters') c
    JOIN echo_kindroid_character_links k ON k.owner_id=u.owner_id AND k.universe_id=u.universe_id AND k.character_id=c->>'id' AND k.enabled=true
    LEFT JOIN echo_hybrid_peer_bridges b ON b.owner_id=u.owner_id AND b.universe_id=u.universe_id AND b.kindroid_character_id=k.character_id AND b.kyrune_character_id=${characterId} AND b.kin_id=k.kin_id
    WHERE u.owner_id=${owner} AND u.universe_id=${universeId} AND u.archived_at IS NULL AND u.deleted_at IS NULL AND coalesce(c->>'archived','false')<>'true'`);
  res.set('Cache-Control','no-store');res.json({peers:peers.rows});
 }catch{res.status(503).json({error:'HYBRID_BRIDGE_UNAVAILABLE'});}
});
characterEngineRouter.put('/ai-engine/hybrid-peer',requireAuth,async(req,res)=>{
 const p=bridgeInput.safeParse(req.body);if(!p.success){res.status(400).json({error:'INVALID_BRIDGE_INPUT'});return;}
 const owner=req.userId!,{universeId,characterId,kindroidCharacterId,kindroidGroupId}=p.data;
 if(!supportsCharacterEngine(owner,universeId)){res.status(403).json({error:'ENGINE_OVERRIDE_UNAVAILABLE'});return;}
 try{
  if(await characterEngine(owner,universeId,characterId)!=='kyrune'||await characterEngine(owner,universeId,kindroidCharacterId)!=='kindroid'){res.status(409).json({error:'HYBRID_ENGINE_MISMATCH'});return;}
  // Known legacy groups and environment-routed groups must never be reused.
  const reserved=new Set(['lSQ59nGePEfy3nCb6Gnp','OtszoltSpfuwCBuUoQiM','UjQg67Gg2afzKO1lJBen','t98WkOKxO2zunh75audT','uzlDUKZ5MQMnR9sBHh6p']);
  const collect=(v:unknown)=>{if(typeof v==='string')reserved.add(v);else if(v&&typeof v==='object')Object.values(v).forEach(collect);};
  for(const key of ['ECHO_KINDROID_PEER_GROUPS_JSON','ECHO_KINDROID_GROUP_IDS_JSON','ECHO_KINDROID_SOCIAL_GROUP_IDS_JSON','ECHO_KINDROID_SOCIAL_GROUPS_BY_UNIVERSE_JSON']){
   const raw=process.env[key];if(raw)try{collect(JSON.parse(raw));}catch{throw new Error('INVALID_GROUP_CONFIGURATION');}
  }
  if(reserved.has(kindroidGroupId)){res.status(409).json({error:'HYBRID_GROUP_ALREADY_USED'});return;}
  const result=await db.transaction(async tx=>{
   const valid=await tx.execute(sql`SELECT 1 FROM echo_universes u WHERE owner_id=${owner} AND universe_id=${universeId} AND archived_at IS NULL AND deleted_at IS NULL
     AND u.state->>'primaryCharacterId' NOT IN (${characterId},${kindroidCharacterId})
     AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'characters') c WHERE c->>'id'=${characterId} AND coalesce(c->>'archived','false')<>'true')
     AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.state->'characters') c WHERE c->>'id'=${kindroidCharacterId} AND coalesce(c->>'archived','false')<>'true') FOR UPDATE`);
   if(!valid.rows.length)return 'missing';
   const k=await tx.execute(sql`SELECT kin_id FROM echo_kindroid_character_links WHERE owner_id=${owner} AND universe_id=${universeId} AND character_id=${kindroidCharacterId} AND enabled=true FOR UPDATE`);
   if(typeof k.rows[0]?.kin_id!=='string')return 'missing';
   const a=await tx.execute(sql`SELECT 1 FROM echo_character_engine_overrides e WHERE owner_id=${owner} AND universe_id=${universeId} AND character_id=${characterId} AND engine='kyrune'
     AND NOT EXISTS(SELECT 1 FROM echo_kindroid_character_links l WHERE l.owner_id=e.owner_id AND l.universe_id=e.universe_id AND l.character_id=e.character_id AND l.enabled=true)`);
   if(!a.rows.length)return 'missing';
   const used=await tx.execute(sql`SELECT 1 FROM echo_group_conversations WHERE kindroid_group_id=${kindroidGroupId}
     UNION ALL SELECT 1 FROM echo_scenes WHERE turn_settings->>'kindroidGroupId'=${kindroidGroupId}
     UNION ALL SELECT 1 FROM echo_hybrid_peer_bridges WHERE kindroid_group_id=${kindroidGroupId}
     UNION ALL SELECT 1 FROM echo_hybrid_shared_channels WHERE kindroid_group_id=${kindroidGroupId}`);
   const old=await tx.execute(sql`SELECT kindroid_group_id,kin_id FROM echo_hybrid_peer_bridges WHERE owner_id=${owner} AND universe_id=${universeId} AND kindroid_character_id=${kindroidCharacterId} AND kyrune_character_id=${characterId}`);
   if(old.rows[0]?.kindroid_group_id===kindroidGroupId&&old.rows[0]?.kin_id===k.rows[0].kin_id)return 'saved';
   if(used.rows.length||old.rows.length)return 'used';
   await tx.execute(sql`INSERT INTO echo_hybrid_peer_bridges(owner_id,universe_id,kindroid_character_id,kyrune_character_id,kindroid_group_id,kin_id) VALUES(${owner},${universeId},${kindroidCharacterId},${characterId},${kindroidGroupId},${k.rows[0].kin_id})`);
   return 'saved';
  });
  if(result!=='saved'){res.status(409).json({error:result==='used'?'HYBRID_GROUP_ALREADY_USED':'HYBRID_ENGINE_MISMATCH'});return;}
  res.json({linked:true});
 }catch{res.status(503).json({error:'HYBRID_BRIDGE_UNAVAILABLE'});}
});
