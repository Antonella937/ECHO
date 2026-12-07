import {Router} from 'express';
import {z} from 'zod';
import {db} from '@workspace/db';
import {sql} from 'drizzle-orm';
import {requireAuth} from '../middlewares/requireAuth';
import {supportsCharacterEngine} from '../ai-engine/character-engine';
import {sharedRoster,sharedChannel,type ChannelKind} from '../ai-engine/hybrid-shared-channel';

const scope=z.object({universeId:z.literal('primary').default('primary'),kind:z.enum(['group','scene']),channelId:z.string().min(1).max(160)}).strict();
const bind=scope.extend({groupId:z.string().regex(/^[A-Za-z0-9_-]{10,120}$/),confirmDedicatedGroup:z.literal(true)}).strict();
async function channel(ownerId:string,universeId:string,kind:ChannelKind,channelId:string){
 const rows=kind==='group'?await db.execute(sql`SELECT participant_ids,kindroid_group_id AS legacy_group FROM echo_group_conversations WHERE owner_id=${ownerId} AND universe_id=${universeId} AND id=${channelId}`)
 :await db.execute(sql`SELECT participant_ids,turn_settings->>'kindroidGroupId' AS legacy_group FROM echo_scenes WHERE owner_id=${ownerId} AND universe_id=${universeId} AND scene_id=${channelId} AND status='active'`);
 return rows.rows[0];
}
export const hybridSharedChannelRouter=Router();
hybridSharedChannelRouter.get('/ai-engine/hybrid-channel',requireAuth,async(req,res)=>{
 const p=scope.safeParse(req.query);if(!p.success){res.status(400).json({error:'INVALID_HYBRID_SCOPE'});return;}
 const ownerId=req.userId!,{universeId,kind,channelId}=p.data;
 if(!supportsCharacterEngine(ownerId,universeId)){res.status(403).json({error:'HYBRID_CHANNEL_UNAVAILABLE'});return;}
 try{const row=await channel(ownerId,universeId,kind,channelId);if(!row){res.status(404).json({error:'CHANNEL_NOT_FOUND'});return;}
 const roster=await sharedRoster(ownerId,universeId,row.participant_ids);
 const binding=await sharedChannel({ownerId,universeId,kind,channelId},row.participant_ids,row.legacy_group);
 res.set('Cache-Control','no-store');res.json({eligible:!!roster&&!row.legacy_group,linked:!!binding});
 }catch{res.status(503).json({error:'HYBRID_CHANNEL_UNAVAILABLE'});}
});
hybridSharedChannelRouter.put('/ai-engine/hybrid-channel',requireAuth,async(req,res)=>{
 const p=bind.safeParse(req.body);if(!p.success){res.status(400).json({error:'INVALID_HYBRID_BINDING'});return;}
 const ownerId=req.userId!,{universeId,kind,channelId,groupId}=p.data;
 if(!supportsCharacterEngine(ownerId,universeId)){res.status(403).json({error:'HYBRID_CHANNEL_UNAVAILABLE'});return;}
 try{
 const row=await channel(ownerId,universeId,kind,channelId);
 const roster=row&&!row.legacy_group?await sharedRoster(ownerId,universeId,row.participant_ids):null;
 if(!roster){res.status(409).json({error:'HYBRID_NEW_MIXED_CHANNEL_REQUIRED'});return;}
 const reserved=new Set(['lSQ59nGePEfy3nCb6Gnp','OtszoltSpfuwCBuUoQiM','UjQg67Gg2afzKO1lJBen','t98WkOKxO2zunh75audT','uzlDUKZ5MQMnR9sBHh6p']);
 const collect=(v:unknown)=>{if(typeof v==='string')reserved.add(v);else if(v&&typeof v==='object')Object.values(v).forEach(collect);};
 for(const key of ['ECHO_KINDROID_PEER_GROUPS_JSON','ECHO_KINDROID_GROUP_IDS_JSON','ECHO_KINDROID_SOCIAL_GROUP_IDS_JSON','ECHO_KINDROID_SOCIAL_GROUPS_BY_UNIVERSE_JSON']){const raw=process.env[key];if(raw)collect(JSON.parse(raw));}
 if(reserved.has(groupId)){res.status(409).json({error:'HYBRID_GROUP_ALREADY_USED'});return;}
 const existing=await sharedChannel({ownerId,universeId,kind,channelId},row.participant_ids,row.legacy_group);
 if(existing?.groupId===groupId){res.json({linked:true});return;}
 const used=await db.execute(sql`SELECT 1 FROM echo_group_conversations WHERE kindroid_group_id=${groupId}
 UNION ALL SELECT 1 FROM echo_scenes WHERE turn_settings->>'kindroidGroupId'=${groupId}
 UNION ALL SELECT 1 FROM echo_hybrid_peer_bridges WHERE kindroid_group_id=${groupId}
 UNION ALL SELECT 1 FROM echo_hybrid_shared_channels WHERE kindroid_group_id=${groupId} OR (owner_id=${ownerId} AND universe_id=${universeId} AND channel_kind=${kind} AND channel_id=${channelId})`);
 if(used.rows.length){res.status(409).json({error:'HYBRID_GROUP_ALREADY_USED'});return;}
 await db.execute(sql`INSERT INTO echo_hybrid_shared_channels(owner_id,universe_id,channel_kind,channel_id,kindroid_group_id,roster) VALUES(${ownerId},${universeId},${kind},${channelId},${groupId},${JSON.stringify(roster)}::jsonb)`);
 res.json({linked:true});
 }catch{res.status(503).json({error:'HYBRID_CHANNEL_BIND_FAILED'});}
});
