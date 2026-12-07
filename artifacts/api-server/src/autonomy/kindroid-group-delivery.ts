import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { sendKindroidSocialGroupContext } from "../ai-engine/kindroid-social-group";

// Preserve all characters, including newlines and surrogate pairs. Each piece is
// a continuation of one ECHO message; no generation occurs until all are sent.
export function splitKindroidGroupMessage(text:string):string[] {
  if(text.length<=1500)return [text];
  const chunks:string[]=[];
  let remaining=text;
  while(remaining.length){
    let end=Math.min(remaining.length,1370);
    if(end<remaining.length){
      const newline=remaining.lastIndexOf("\n",end-1);
      if(newline>end/2)end=newline+1;
      else if(/[\uD800-\uDBFF]/.test(remaining[end-1]!))end--;
    }
    chunks.push(remaining.slice(0,end));
    remaining=remaining.slice(end);
  }
  return chunks;
}
const deliveryKey=(groupId:string,messageId:string,index:number)=>"kindroid-group-part:"+createHash("sha256").update(JSON.stringify([groupId,messageId,index])).digest("hex");
export async function deliverLongKindroidGroupMessage(ownerId:string,universeId:string,groupId:string,messageId:string,providerGroupId:string,actorId:string,text:string):Promise<boolean>{
  const chunks=splitKindroidGroupMessage(text);
  for(const [index,chunk] of chunks.entries()){
    const key=deliveryKey(groupId,messageId,index);
    const prior=await db.execute(sql`SELECT status FROM echo_ai_autonomy_runs WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${key}`);
    if(prior.rows[0]?.status==="group_part_sent")continue;
    const claim=await db.execute(sql`INSERT INTO echo_ai_autonomy_runs
       (owner_id,universe_id,character_id,idempotency_key,status,situation,target_id,source_revision,attempt_count,created_at,updated_at)
       VALUES(${ownerId},${universeId},${actorId},${key},'group_part_dispatching','group_dm',${messageId},(SELECT revision FROM echo_universes WHERE owner_id=${ownerId} AND universe_id=${universeId}),1,now(),now())
       ON CONFLICT(owner_id,universe_id,idempotency_key) DO UPDATE SET status='group_part_dispatching',attempt_count=echo_ai_autonomy_runs.attempt_count+1,updated_at=now()
       WHERE echo_ai_autonomy_runs.status='group_part_rate_limited' AND echo_ai_autonomy_runs.attempt_count<5
       AND echo_ai_autonomy_runs.updated_at<now()-interval '2 minutes' RETURNING id`);
    if(!claim.rows.length)return false;
    try{
      const payload=chunks.length===1?chunk:`[Part ${index+1}/${chunks.length} of my same message; read all parts together.]\n`+chunk;
      await sendKindroidSocialGroupContext(providerGroupId,payload);
    }catch(error){
      const code=error instanceof Error?error.message:"UNKNOWN";
      await db.execute(sql`UPDATE echo_ai_autonomy_runs SET status=${code==="KINDROID_RATE_LIMITED"?"group_part_rate_limited":"group_part_ambiguous"},last_error_code=${code==="KINDROID_RATE_LIMITED"?code:"GROUP_DELIVERY_UNCONFIRMED"},updated_at=now() WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${key}`);
      return false;
    }
    await db.execute(sql`UPDATE echo_ai_autonomy_runs SET status='group_part_sent',last_error_code=NULL,finished_at=now(),updated_at=now() WHERE owner_id=${ownerId} AND universe_id=${universeId} AND idempotency_key=${key}`);
  }
  return true;
}
