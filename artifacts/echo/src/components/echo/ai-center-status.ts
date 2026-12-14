export const engineIds = ['frank','music','images','video','gif'] as const;
export type EngineId = typeof engineIds[number];
type Engine = { configured: boolean; version: string | null };
type Balance = { floor_usd_micros: number; last_read: { balance_usd_micros: number; checked_at: number } | null; reason: string | null };
export type CenterStatus = {
  engines: Record<EngineId, Engine>;
  daily_reserved_usd_micros: number;
  monthly_reserved_usd_micros: number;
  daily_limit_usd_micros: number;
  monthly_limit_usd_micros: number;
  counts: Record<string, number>;
  dispatch_wait_reason: string | null;
  balance_protection: Balance | null;
};
function obj(v: unknown): Record<string,unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('INVALID_STATUS');
  return v as Record<string,unknown>;
}
function integer(v:unknown, signed=false):number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || (!signed && v<0)) throw Error('INVALID_STATUS');
  return v;
}
function reason(v:unknown):string|null {
  if (v==null) return null;
  if (typeof v!=='string'||!/^[A-Z_]{1,80}$/.test(v)) throw Error('INVALID_STATUS');
  return v;
}
export function parseCenterStatus(raw: unknown):CenterStatus {
  const r=obj(raw), engines=obj(r.engines);
  const entries=engineIds.map(id=>{
    const e=obj(engines[id]);
    if(typeof e.configured!=='boolean'||(e.version!==null&&(typeof e.version!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(e.version)))||e.configured!==(e.version!==null)) throw Error('INVALID_STATUS');
    return [id,{configured:e.configured,version:e.version}] as const;
  });
  const c=obj(r.counts);
  const counts=Object.fromEntries(['queued','submitting','running','uncertain','completed','failed','budget_denied','cancelled'].map(k=>[k,integer(c[k]??0)]));
  let balance:Balance|null=null;
  if(r.balance_protection!=null){
    const b=obj(r.balance_protection);
    let last:Balance['last_read']=null;
    if(b.last_read!=null){
      const s=obj(b.last_read);
      if(typeof s.checked_at!=='number'||!Number.isFinite(s.checked_at)||s.checked_at<0||s.checked_at>8.64e12)throw Error('INVALID_STATUS');
      last={balance_usd_micros:integer(s.balance_usd_micros,true),checked_at:s.checked_at};
    }
    balance={floor_usd_micros:integer(b.floor_usd_micros),last_read:last,reason:reason(b.reason)};
  }
  return {engines:Object.fromEntries(entries) as CenterStatus['engines'],
    daily_reserved_usd_micros:integer(r.daily_reserved_usd_micros),
    monthly_reserved_usd_micros:integer(r.monthly_reserved_usd_micros),
    daily_limit_usd_micros:integer(r.daily_limit_usd_micros),
    monthly_limit_usd_micros:integer(r.monthly_limit_usd_micros),
    counts,dispatch_wait_reason:reason(r.dispatch_wait_reason),balance_protection:balance};
}
export function reservationPercent(used:number, limit:number) {
  return limit>0?Math.max(0,Math.min(100,100*used/limit)):0;
}
