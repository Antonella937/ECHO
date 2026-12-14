import {useEffect,useState} from 'react';
import {Brain,Cpu,Music2,Image as ImageIcon,Film,FileVideo,ChevronDown,RefreshCw,ShieldCheck,Wallet,Database} from 'lucide-react';
import {customFetch} from '@workspace/api-client-react';
import {parseCenterStatus,reservationPercent,type CenterStatus} from './ai-center-status';

const engines=[
  {id:'frank',name:'Frank',icon:Brain,es:'Texto y contexto',en:'Text & context'},
  {id:'music',name:'Sound',icon:Music2,es:'Música',en:'Music'},
  {id:'images',name:'Vision',icon:ImageIcon,es:'Fotografías',en:'Images'},
  {id:'video',name:'Motion',icon:Film,es:'Vídeos',en:'Video'},
  {id:'gif',name:'GIF',icon:FileVideo,es:'Animaciones',en:'Animations'}
] as const;
const path='/api/ai-engine/gateway';
export function AiCenter({spanish}:{spanish:boolean}){
  const t=(es:string,en:string)=>spanish?es:en;
  const [allowed,setAllowed]=useState(false);
  const [open,setOpen]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [status,setStatus]=useState<CenterStatus|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [checked,setChecked]=useState<number|null>(null);
  // Server authorizes the current Clerk session. A non-owner sees no panel.
  useEffect(()=>{
    let live=true;
    const controller=new AbortController();
    customFetch<{allowed:boolean}>(path+'/access',{signal:controller.signal,cache:'no-store'})
      .then(value=>{if(live)setAllowed(value?.allowed===true);})
      .catch(()=>{if(live)setAllowed(false);});
    return ()=>{live=false;controller.abort();};
  },[]);
  useEffect(()=>{
    if(!allowed||!open)return;
    let live=true;
    const controller=new AbortController();
    setBusy(true);setError(false);setStatus(null);setChecked(null);
    customFetch<unknown>(path+'/status',{signal:controller.signal,cache:'no-store'})
      .then(value=>{if(live){setStatus(parseCenterStatus(value));setChecked(Date.now());}})
      .catch(()=>{if(live)setError(true);})
      .finally(()=>{if(live)setBusy(false);});
    return ()=>{live=false;controller.abort();};
  },[allowed,open,refresh]);
  if(!allowed)return null;
  const money=(micros:number)=>new Intl.NumberFormat(spanish?'es-AR':'en-US',{style:'currency',currency:'USD',currencyDisplay:'code',minimumFractionDigits:2,maximumFractionDigits:4}).format(micros/1e6);
  const budget=status?.balance_protection;
  const guardReason=budget?.reason;
  const dispatchReason=status?.dispatch_wait_reason;
  const explain=(reason:string)=>({
    BALANCE_PROTECTED:t('Saldo protegido','Balance protected'),
    BALANCE_UNCONFIRMED:t('Saldo sin confirmar','Balance unconfirmed'),
    WAITING_FOR_GPU_RELEASE:t('Esperando que se libere la GPU','Waiting for GPU release'),
    PROVIDER_HEALTH_UNCONFIRMED:t('Estado del proveedor sin confirmar','Provider health unconfirmed'),
    TARGET_BUSY:t('Motor ocupado','Engine busy')
  } as Record<string,string>)[reason]??t('Despacho en espera','Dispatch waiting');
  return <details className="group mt-4 overflow-hidden rounded-2xl border border-border bg-card/60 backdrop-blur-xl" data-testid="settings-ai-center" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
      <span className="flex items-center gap-3"><Cpu className="h-5 w-5 text-primary" aria-hidden="true"/> ECHO AI Center</span>
      <ChevronDown className="h-5 w-5 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true"/>
    </summary>
    {open&&<div className="space-y-3 border-t border-border p-3">
      <div className="flex items-center justify-between gap-3">
        <div><p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">{t('Infraestructura privada','Private infrastructure')}</p><p className="mt-1 text-xs text-muted-foreground">{t('Solo consulta · sin activar GPU','Read only · no GPU activation')}</p></div>
        <button type="button" aria-label={t('Actualizar estado','Refresh status')} disabled={busy} onClick={()=>setRefresh(n=>n+1)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-secondary/40 disabled:opacity-50"><RefreshCw className={'h-4 w-4 '+(busy?'animate-spin':'')}/></button>
      </div>
      {busy&&<p role="status" className="rounded-xl bg-secondary/30 p-3 text-xs">{t('Consultando Gateway…','Checking Gateway…')}</p>}
      {error&&<p role="alert" className="rounded-xl border border-border p-3 text-xs text-muted-foreground">{t('No se pudo consultar el Gateway. No hay datos confirmados.','Gateway unavailable. No confirmed data.')}</p>}
      <div className="overflow-hidden rounded-2xl border border-border bg-background/30">
        {engines.map(({id,name,icon:Icon,es,en})=>{
          const e=status?.engines[id];
          return <div key={id} className="flex min-h-16 items-center gap-3 border-b border-border/50 p-3 last:border-0">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" aria-hidden="true"/></span>
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{name}</p><p className="truncate text-xs text-muted-foreground">{t(es,en)}{e?.version?' · '+e.version:''}</p></div>
            <span className="max-w-[42%] text-right text-[11px] text-muted-foreground">{e?e.configured?t('Registrado','Registered'):t('Sin registrar','Not registered'):t('Sin datos','Unknown')}</span>
          </div>;
        })}
      </div>
      {status&&<>
        <div className="grid grid-cols-2 gap-2">
          {[[t('En cola','Queued'),status.counts.queued],[t('En proceso','In progress'),status.counts.running+status.counts.submitting],[t('Sin confirmar','Unconfirmed'),status.counts.uncertain],[t('Completados','Completed'),status.counts.completed]].map(([label,value])=><div key={label} className="rounded-xl border border-border bg-background/30 p-3"><p className="text-[11px] text-muted-foreground">{label}</p><p className="text-xl font-semibold tabular-nums">{value}</p></div>)}
        </div>
        {(guardReason||dispatchReason)&&<p role="status" className="rounded-xl border border-border p-3 text-xs">{[guardReason,dispatchReason].filter((x):x is string=>Boolean(x)).map(explain).join(' · ')}</p>}
        <div className="space-y-3 rounded-2xl border border-border bg-background/30 p-3">
          <p className="flex items-center gap-2 text-sm font-semibold"><Wallet className="h-4 w-4 text-primary"/>{t('Presupuesto','Budget')}</p>
          {[[t('Diario','Daily'),status.daily_reserved_usd_micros,status.daily_limit_usd_micros],[t('Mensual','Monthly'),status.monthly_reserved_usd_micros,status.monthly_limit_usd_micros]].map(([label,used,limit])=><div key={label}><div className="flex justify-between gap-2 text-xs"><span>{label}</span><span className="text-right tabular-nums">{money(Number(used))} / {money(Number(limit))}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{width:reservationPercent(Number(used),Number(limit))+'%'}}/></div></div>)}
          <p className="text-[11px] text-muted-foreground">{t('Reservas estimadas del Gateway (UTC), no facturación real.','Estimated Gateway reservations (UTC), not actual billing.')}</p>
          <div className="border-t border-border pt-2 text-xs"><span className="font-semibold">{t('Saldo protegido: ','Protected balance: ')}</span>{budget?money(budget.floor_usd_micros):t('Sin configurar','Not configured')}</div>
          <div className="text-xs"><span className="font-semibold">{t('Último saldo consultado: ','Last balance reading: ')}</span>{budget?.last_read?money(budget.last_read.balance_usd_micros):t('Sin lectura','No reading')}</div>
          {budget?.last_read&&<p className="text-[11px] text-muted-foreground">{new Date(budget.last_read.checked_at*1000).toLocaleString(spanish?'es-AR':'en-US')} · {t('No es saldo en tiempo real','Not a live balance')}</p>}
        </div>
      </>}
      <div className="space-y-2 rounded-2xl border border-border p-3 text-xs text-muted-foreground">
        <p className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 shrink-0 text-primary"/>{t('Acceso exclusivo de administración','Owner-only access')}</p>
        <p className="flex items-center gap-2"><Database className="h-4 w-4 shrink-0 text-primary"/>{t('Transferencias y respaldos: sin verificación en esta pantalla','Transfers and backups: not verified by this screen')}</p>
        {checked&&<p>{t('Estado consultado: ','Status checked: ')}{new Date(checked).toLocaleTimeString(spanish?'es-AR':'en-US')}</p>}
      </div>
    </div>}
  </details>;
}
