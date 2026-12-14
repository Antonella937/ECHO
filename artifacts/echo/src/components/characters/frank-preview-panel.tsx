import { useEffect,useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { useLanguage } from '@/lib/i18n';

type TrialStatus={enabled:boolean;configured?:boolean;recipientId?:string;recipientName?:string};
type Preview={reply:string;model:'frank-a10';preview:true;executed:false;recallMethod:'semantic'|'keyword'|'none'};

export function FrankPreviewPanel({universeId,characterId}:{universeId:string;characterId:string}){
 const es=useLanguage()==='es';
 const [status,setStatus]=useState<TrialStatus|null>(null);
 const [query,setQuery]=useState('');
 const [result,setResult]=useState<Preview|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const path='/api/ai-engine/frank-preview';
 useEffect(()=>{
   let current=true;
   const params=new URLSearchParams({universeId,characterId});
   void customFetch<TrialStatus>(path+'?'+params.toString(),{responseType:'json'})
    .then(r=>{if(current)setStatus(r);}).catch(()=>{});
   return()=>{current=false;};
 },[universeId,characterId]);
 if(!status?.enabled)return null;
 async function preview(){
   if(busy||!status?.configured||!status.recipientId||!query.trim())return;
   setBusy(true);setError('');setResult(null);
   try{
     const r=await customFetch<Preview>(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
       universeId,characterId,recipientId:status.recipientId,query:query.trim(),
     }),responseType:'json'});
     if(r.model!=='frank-a10'||r.executed!==false||r.preview!==true||typeof r.reply!=='string')throw Error('invalid preview');
     setResult(r);
   }catch{setError(es?'Frank no está disponible en este momento. No se envió ningún mensaje.':'Frank is currently unavailable. No message was sent.');}
   finally{setBusy(false);}
 }
 return <section className="mt-4 space-y-3 rounded-2xl border border-border bg-background/60 p-3" data-testid="frank-preview-panel">
   <header><h3 className="text-sm font-semibold">Frank V1 · {es?'Laboratorio':'Lab'}</h3>
   <p className="text-xs text-muted-foreground">{es?'Probá el motor sin cambiar el proveedor habitual, ni escribir en el historial.':'Try the engine without changing the usual provider or writing to history.'}</p></header>
   <div className="rounded-xl bg-secondary/40 p-3 text-xs">
     {es?'Conversación de prueba con':'Trial conversation with'} <strong>{status.recipientName}</strong>
     <p className="mt-1 text-muted-foreground">{status.configured?(es?'Servicio configurado; disponibilidad al consultar.':'Service configured; availability checked on request.'):(es?'Servicio todavía no configurado.':'Service not configured yet.')}</p>
   </div>
   <label className="block text-xs">{es?'Mensaje de prueba':'Test message'}
     <textarea value={query} onChange={e=>{setQuery(e.target.value);setResult(null);}} disabled={busy} maxLength={4000} rows={3}
       className="mt-1 w-full resize-y rounded-xl border border-border bg-background p-3 text-sm" />
   </label>
   <button type="button" onClick={()=>void preview()} disabled={busy||!status.configured||!query.trim()} className="min-h-11 w-full rounded-xl bg-primary px-3 text-sm text-primary-foreground disabled:opacity-50">
     {busy?(es?'Frank está pensando…':'Frank is thinking…'):(es?'Probar con Frank':'Try Frank')}
   </button>
   {error&&<p role="alert" className="text-xs text-muted-foreground">{error}</p>}
   {result&&<div className="space-y-2 rounded-xl border border-border p-3" aria-live="polite">
     <p className="text-xs font-semibold">Frank A10</p>
     <p className="whitespace-pre-wrap break-words text-sm">{result.reply}</p>
     <p className="text-xs text-muted-foreground">{es?'Memoria':'Memory'}: {result.recallMethod==='semantic'?'E5':result.recallMethod==='keyword'?(es?'Palabras clave':'Keywords'):(es?'Sin recuperación':'No recall')} · {es?'No enviado':'Not sent'}</p>
   </div>}
 </section>;
}
