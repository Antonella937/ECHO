import { db } from '@workspace/db';
import { sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { EngineError, unknownUsage, type TextProvider } from './contracts';
import { characterEngine } from './character-engine';
import { sendKindroidSocialGroupContext, withGroupLock } from './kindroid-social-group';
import { kindroidPeerGroupProvider } from './kindroid';

type PeerTurn={ownerId:string;universeId:string;kindroidId:string;kyruneId:string;kinId:string;incomingId:string;incomingAt:string;senderName:string;recipientName:string;text:string};
export function hybridPeerPayload(senderName:string,recipientName:string,text:string){
  const header='[ECHO private conversation relay; this is NOT a message from the human owner.]\n'+
    'Sender: '+JSON.stringify(senderName)+'; recipient: '+JSON.stringify(recipientName)+'. Reply only as the recipient to the attributed message.\n';
  const room=1500-header.length-40;
  if(room<100||!text.trim())throw new EngineError('HYBRID_PEER_TEXT_REQUIRED',400);
  const parts:string[]=[];let remaining=text;
  while(remaining.length){let n=Math.min(room,remaining.length);if(n<remaining.length&&/[\uD800-\uDBFF]/.test(remaining[n-1]!))n--;
    parts.push(remaining.slice(0,n));remaining=remaining.slice(n);}
  return parts.map((part,i)=>header+'[Part '+(i+1)+'/'+parts.length+']\n'+part);
}
export function hybridPeerProvider(turn:PeerTurn):TextProvider{
 return {name:'kindroid',async complete(input){
  if(await characterEngine(turn.ownerId,turn.universeId,turn.kindroidId)!=='kindroid'||
     await characterEngine(turn.ownerId,turn.universeId,turn.kyruneId)!=='kyrune')throw new EngineError('HYBRID_ENGINE_CHANGED',409);
  const mapping=await db.execute(sql`SELECT kindroid_group_id,created_at FROM echo_hybrid_peer_bridges
    WHERE owner_id=${turn.ownerId} AND universe_id=${turn.universeId} AND kindroid_character_id=${turn.kindroidId}
      AND kyrune_character_id=${turn.kyruneId} AND kin_id=${turn.kinId}`);
  const groupId=mapping.rows[0]?.kindroid_group_id;
  if(typeof groupId!=='string')throw new EngineError('HYBRID_PEER_GROUP_REQUIRED',409);
  if(Date.parse(turn.incomingAt)<new Date(String(mapping.rows[0]?.created_at)).getTime())throw new EngineError('HYBRID_PEER_PRE_BINDING_MESSAGE',409);
  const permission=await db.execute(sql`SELECT 1 FROM echo_character_dm_permissions a JOIN echo_character_dm_permissions b USING(owner_id,universe_id)
    WHERE a.owner_id=${turn.ownerId} AND a.universe_id=${turn.universeId} AND a.character_id=${turn.kindroidId} AND b.character_id=${turn.kyruneId}
      AND a.enabled=true AND b.enabled=true AND a.allowed_peer_ids ? b.character_id AND b.allowed_peer_ids ? a.character_id
      AND NOT EXISTS(SELECT 1 FROM echo_character_blocks x WHERE x.blocker_owner_id=a.owner_id AND x.blocked_owner_id=a.owner_id
        AND x.blocker_universe_id=a.universe_id AND x.blocked_universe_id=a.universe_id
        AND ((x.blocker_character_id=a.character_id AND x.blocked_character_id=b.character_id) OR (x.blocker_character_id=b.character_id AND x.blocked_character_id=a.character_id)))`);
  if(!permission.rows.length)throw new EngineError('HYBRID_PEER_NOT_ALLOWED',403);
  const payloads=hybridPeerPayload(turn.senderName,turn.recipientName,turn.text);
  const hash=createHash('sha256').update(JSON.stringify(payloads)).digest('hex');
  return withGroupLock(groupId,async()=>{
   const action=await db.transaction(async tx=>{
    const lock=await tx.execute(sql`SELECT 1 FROM echo_hybrid_peer_bridges WHERE kindroid_group_id=${groupId} AND kin_id=${turn.kinId} FOR UPDATE`);
    if(!lock.rows.length)throw new EngineError('HYBRID_PEER_GROUP_REQUIRED',409);
    const existing=await tx.execute(sql`SELECT status,payload_hash,reply_text,updated_at FROM echo_hybrid_peer_receipts WHERE kindroid_group_id=${groupId} AND incoming_id=${turn.incomingId}`);
    const row=existing.rows[0];
    if(row&&row.payload_hash!==hash)throw new EngineError('HYBRID_PEER_PAYLOAD_CHANGED',409);
    if(row?.status==='completed')return {stage:'cached',reply:String(row.reply_text)};
    // A prior ambiguous network outcome must not be blindly replayed.
    const other=await tx.execute(sql`SELECT 1 FROM echo_hybrid_peer_receipts WHERE kindroid_group_id=${groupId} AND incoming_id<>${turn.incomingId} AND status<>'completed' LIMIT 1`);
    if(other.rows.length)throw new EngineError('HYBRID_PEER_PREVIOUS_TURN_UNRESOLVED',409);
    if(row&&(!['context_rate_limited','reply_rate_limited','context_sent'].includes(String(row.status))||
       (String(row.status).endsWith('rate_limited')&&Date.now()-new Date(String(row.updated_at)).getTime()<60_000)))throw new EngineError('HYBRID_PEER_TURN_PENDING',409);
    const stage=row?.status==='reply_rate_limited'||row?.status==='context_sent'?'generating':'sending';
    await tx.execute(sql`INSERT INTO echo_hybrid_peer_receipts(kindroid_group_id,incoming_id,payload_hash,status)
     VALUES(${groupId},${turn.incomingId},${hash},${stage}) ON CONFLICT(kindroid_group_id,incoming_id)
     DO UPDATE SET status=${stage},updated_at=now()`);
    return {stage,reply:''};
   });
   const result=(reply:string)=>{const text=JSON.stringify({action:'draft',situation:'dm',text:reply,reaction:null,galleryPhotoId:null,reason:'Kindroid hybrid peer reply',suggestedDelayMinutes:0,contextSections:[]});input.validate?.(text);return {text,model:'kindroid',usage:unknownUsage(),attempts:[]};};
   if(action.stage==='cached')return result(action.reply);
   const mark=async(status:string,reply:string|null=null)=>{await db.execute(sql`UPDATE echo_hybrid_peer_receipts SET status=${status},reply_text=${reply},updated_at=now() WHERE kindroid_group_id=${groupId} AND incoming_id=${turn.incomingId}`);};
   if(action.stage==='sending'){
     let accepted=0;
     try{for(const payload of payloads){await sendKindroidSocialGroupContext(groupId,payload);accepted++;}}
     catch(error){await mark(accepted===0&&error instanceof EngineError&&error.code==='KINDROID_RATE_LIMITED'?'context_rate_limited':'ambiguous');throw error;}
     await mark('generating');
   }
   let reply:string;
   try{
     const completion=await kindroidPeerGroupProvider(groupId,turn.kinId,turn.kindroidId,fetch,true).complete({...input,validate:undefined});
     const parsed=JSON.parse(completion.text);
     if(typeof parsed.text!=='string'||!parsed.text.trim())throw new EngineError('HYBRID_PEER_EMPTY_REPLY',502);
     reply=parsed.text;
   }catch(error){await mark(error instanceof EngineError&&error.code==='KINDROID_RATE_LIMITED'?'reply_rate_limited':'ambiguous');throw error;}
   // Persist before engine validation; a stale ECHO revision can safely reuse the original reply.
   await mark('completed',reply);
   return result(reply);
  });
 }};
}
