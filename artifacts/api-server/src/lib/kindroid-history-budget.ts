import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";

// All history readers share the same Kindroid API account. Limit polling to
// at most 480 calls per day from this gate, below the documented 600/day cap.
// A persistent lease survives rolling deployments and concurrent instances.
const leaseName="kindroid-history-api-budget-v1";
export async function claimKindroidHistoryRead():Promise<boolean>{
  const result=await db.execute(sql`INSERT INTO echo_ai_autonomy_worker_leases(name,token,expires_at,updated_at)
    VALUES (${leaseName},${randomUUID()},now()+interval '3 minutes',now())
    ON CONFLICT(name) DO UPDATE SET token=EXCLUDED.token,expires_at=EXCLUDED.expires_at,updated_at=now()
    WHERE echo_ai_autonomy_worker_leases.expires_at<=now() RETURNING name`);
  return result.rows.length>0;
}
export async function backoffKindroidHistory(response:Response):Promise<void>{
  if(response.status!==429)return;
  const header=response.headers.get("retry-after");
  const seconds=header && /^\d+$/.test(header.trim())?Number(header):NaN;
  const date=header&&!Number.isFinite(seconds)?Date.parse(header):NaN;
  const delay=Number.isFinite(seconds)?seconds*1000:Number.isFinite(date)?date-Date.now():30*60_000;
  const until=new Date(Date.now()+Math.max(30*60_000,Math.min(delay,24*60*60_000)));
  await db.execute(sql`UPDATE echo_ai_autonomy_worker_leases SET expires_at=GREATEST(expires_at,${until}),updated_at=now()
    WHERE name=${leaseName}`);
}
