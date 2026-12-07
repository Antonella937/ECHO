import { useUser } from '@clerk/react';
import { getActiveUniverseId } from '@/store/persistence';
import { useEffect, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { useLanguage } from '@/lib/i18n';

type LinkState = {kinId:string;enabled:boolean;socialContextEnabled:boolean};
const words:Record<string,[string,string,string,string,string,string,string]> = {
 es:['Motor de respuestas · Kindroid','Kin ID del personaje','Usar Kindroid para responder DM','Guardar conexión','Conexión guardada','No se pudo guardar','Solo afecta a los DM. Las publicaciones y demás funciones siguen usando ECHO.'],
 en:['Reply engine · Kindroid','Character Kin ID','Use Kindroid for DM replies','Save connection','Connection saved','Could not save','Only affects DMs. Posts and other features continue using ECHO.'],
};

function HybridPeerPanel({characterId,universeId,es}:{characterId:string;universeId:string;es:boolean}){
 const [peers,setPeers]=useState<Array<{id:string;name:string;linked:boolean}>>([]);
 const [peer,setPeer]=useState('');const [link,setLink]=useState('');const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');
 const query=`/api/ai-engine/hybrid-peer?characterId=${encodeURIComponent(characterId)}&universeId=${encodeURIComponent(universeId)}`;
 useEffect(()=>{let active=true;void customFetch<{peers:typeof peers}>(query,{responseType:'json'}).then(r=>{if(active)setPeers(r.peers)}).catch(()=>{if(active)setMessage(es?'No se pudieron cargar los personajes.':'Could not load characters.');});return()=>{active=false;};},[query,es]);
 async function save(){
  if(busy||!confirmed||!peer)return;
  const id=link.trim().match(/^(?:https:\/\/kindroid\.ai\/v2\/chat\/group\/)?([A-Za-z0-9_-]{10,120})\/?$/)?.[1];
  if(!id){setMessage(es?'Link de grupo inválido.':'Invalid group link.');return;}
  setBusy(true);setMessage('');
  try{await customFetch('/api/ai-engine/hybrid-peer',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,characterId,kindroidCharacterId:peer,kindroidGroupId:id,confirmDedicatedGroup:true}),responseType:'json'});
    setPeers(v=>v.map(p=>p.id===peer?{...p,linked:true}:p));setLink('');setConfirmed(false);setMessage(es?'Puente guardado. Activá los permisos bilaterales de DM.':'Bridge saved. Enable bilateral DM permissions.');
  }catch{setMessage(es?'No se pudo vincular. Usá un grupo nuevo y exclusivo para esta pareja.':'Could not link. Use a new dedicated group for this pair.');}finally{setBusy(false);}
 }
 return <div className="mt-4 space-y-2 rounded-xl border border-border p-3">
 <p className="text-sm font-semibold">{es?'DM mixto con Kindroid':'Mixed Kindroid DM'}</p>
 <p className="text-xs text-muted-foreground">{es?'Creá un grupo nuevo en Kindroid con solo el Kin elegido, sin memoria compartida con chats privados. ECHO le transmite los mensajes del personaje Kyrune identificados por nombre. No uses un grupo existente.':'Create a fresh Kindroid group containing only the chosen Kin, with private-chat memory sharing disabled. ECHO relays attributed Kyrune messages. Do not reuse an existing group.'}</p>
 <select value={peer} onChange={e=>{setPeer(e.target.value);setConfirmed(false);}} className="h-10 w-full rounded-xl border border-border bg-background px-2 text-sm"><option value="">{es?'Elegí un personaje Kindroid':'Choose a Kindroid character'}</option>{peers.map(p=><option key={p.id} value={p.id} disabled={p.linked}>{p.name}{p.linked?' ✓':''}</option>)}</select>
 <input value={link} onChange={e=>setLink(e.target.value)} placeholder="https://kindroid.ai/v2/chat/group/…" className="h-10 w-full rounded-xl border border-border bg-background px-2 text-sm"/>
 <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{es?'Confirmo que es un grupo nuevo, exclusivo y con el Kin correcto; sin memoria compartida con DMs.':'I confirm a fresh dedicated group, correct Kin and no shared DM memory.'}</label>
 <button type="button" disabled={busy||!peer||!link.trim()||!confirmed} onClick={()=>void save()} className="h-10 w-full rounded-xl border border-border text-sm disabled:opacity-50">{es?'Vincular puente privado':'Link private bridge'}</button>
 {message&&<p role="status" className="text-xs">{message}</p>}
 </div>;
}

export function KindroidLinkPanel({characterId}:{characterId:string}) {
 const language=useLanguage();
 const {user}=useUser();
 const universeId=user?.id?getActiveUniverseId(user.id):'primary';
 const t=words[language]??words.en;
 const [data,setData]=useState<LinkState>({kinId:'',enabled:false,socialContextEnabled:false});
 const [busy,setBusy]=useState(false);
 const [engine,setEngine]=useState<'kindroid'|'kyrune'|'default'|null>(null);
 const [engineBusy,setEngineBusy]=useState(false);
 const [status,setStatus]=useState('');
 const [checking,setChecking]=useState(false);
 const [checkingHistory,setCheckingHistory]=useState(false);
 useEffect(()=>{setData({kinId:'',enabled:false,socialContextEnabled:false});setStatus('');setEngine(null);},[characterId,universeId]);
 useEffect(()=>{
   if(universeId!=='primary')return;
   let active=true;
   void customFetch<{engine:'kindroid'|'kyrune'|'default'}>(`/api/ai-engine/character-engine?characterId=${encodeURIComponent(characterId)}&universeId=${encodeURIComponent(universeId)}`,{responseType:'json'}).then(v=>{if(active)setEngine(v.engine);}).catch(()=>{});
   return ()=>{active=false;};
 },[characterId,universeId]);
 async function changeEngine(next:'kyrune'|'default'){
   if(engineBusy||busy||checking||checkingHistory)return;
   const detach=next==='kyrune'&&engine==='kindroid';
   if(detach&&!window.confirm(language==='es'?'¿Desactivar esta conexión de Kindroid y usar Kyrune? El personaje, sus mensajes y el Kin ID guardado se conservan.':'Disable this Kindroid link and use Kyrune? The character, messages and saved Kin ID are preserved.'))return;
   setEngineBusy(true);setStatus('');
   try{
     const result=await customFetch<{engine:'kindroid'|'kyrune'|'default'}>('/api/ai-engine/character-engine',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({characterId,universeId,engine:next,detachKindroid:detach}),responseType:'json'});
     setEngine(result.engine);
     if(detach)setData(v=>({...v,enabled:false}));
     setStatus(language==='es'?'Motor guardado.':'Engine saved.');
   }catch{setStatus(language==='es'?'No se pudo cambiar el motor.':'Could not change engine.');}finally{setEngineBusy(false);}
 }
 useEffect(()=>{
   let active=true;
   void customFetch<LinkState>(`/api/characters/kindroid-link?characterId=${encodeURIComponent(characterId)}&universeId=${encodeURIComponent(universeId)}`,{responseType:'json'})
     .then(v=>{if(active)setData(v);}).catch(()=>{if(active)setStatus('Unavailable');});
   return ()=>{active=false;};
 },[characterId,universeId]);
 async function save(){
   if(!data.kinId.trim()||busy||engineBusy)return;
   setBusy(true);setStatus('');
   try{
     await customFetch('/api/characters/kindroid-link',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({characterId,universeId,kinId:data.kinId.trim(),enabled:data.enabled,socialContextEnabled:data.socialContextEnabled}),responseType:'json'});
     if(engine!==null&&data.enabled)setEngine('kindroid');
     else if(engine!==null){const v=await customFetch<{engine:'kindroid'|'kyrune'|'default'}>(`/api/ai-engine/character-engine?characterId=${encodeURIComponent(characterId)}&universeId=${encodeURIComponent(universeId)}`,{responseType:'json'}).catch(()=>null);if(v)setEngine(v.engine);}
     setStatus(t[4]);
   }catch{setStatus(t[5]);}finally{setBusy(false);}
 }
 async function checkConnection(){
   if(busy||checking||!data.enabled)return;
   setChecking(true);setStatus('');
   try{
     const result=await customFetch<{reachable:boolean;status:number;category:string}>(
       `/api/characters/kindroid-link/check?characterId=${encodeURIComponent(characterId)}&universeId=${encodeURIComponent(universeId)}`,
       {responseType:'json'}
     );
     setStatus(result.reachable
       ? (language==='es'?'Conexión confirmada: Kindroid reconoce este personaje.':'Connection confirmed: Kindroid recognizes this character.')
       : `Kindroid HTTP ${result.status}: ${result.category}. ${language==='es'?'No se enviaron mensajes.':'No messages were sent.'}`);
   }catch{
     setStatus(language==='es'?'No se pudo comprobar la conexión. No se enviaron mensajes.':'Could not check connection. No messages were sent.');
   }finally{setChecking(false);}
 }
 async function checkLatestDm(){
   if(busy||checking||checkingHistory||!data.enabled)return;
   setCheckingHistory(true);setStatus('');
   try{
     const result=await customFetch<{historyReadable?:boolean;delivery?:string;reason?:string;providerStatus?:number}>(
       `/api/characters/kindroid-link/retry-history-check?characterId=${encodeURIComponent(characterId)}&universeId=${encodeURIComponent(universeId)}`,
       {responseType:'json'}
     );
     const es=language==='es';
     const message=result.delivery==='found'
       ? (es?'El último DM aparece en el historial reciente de Kindroid.':'The latest DM appears in recent Kindroid history.')
       : result.reason==='PROVIDER_HTTP_ERROR'
         ? (es?`Kindroid rechazó la consulta del historial (HTTP ${result.providerStatus ?? '?'}).`:`Kindroid rejected the history lookup (HTTP ${result.providerStatus ?? '?'}).`)
         : result.reason==='UNSUPPORTED_HISTORY_FORMAT'
           ? (es?'Kindroid respondió, pero ECHO no reconoce el formato del historial.':'Kindroid responded, but ECHO cannot recognize the history format.')
           : result.reason==='NOT_FOUND_IN_RECENT_HISTORY'
             ? (es?'El último DM no aparece entre los mensajes recientes consultados; eso no demuestra que no se haya entregado.':'The latest DM was not found in the recent messages checked; this does not prove non-delivery.')
             : (es?'No se pudo confirmar la entrega del último DM.':'Could not confirm delivery of the latest DM.');
     setStatus(`${message} ${es?'No se reenvió nada.':'Nothing was resent.'}`);
   }catch{
     setStatus(language==='es'?'No se pudo consultar el historial de Kindroid. No se enviaron mensajes.':'Could not check Kindroid history. No messages were sent.');
   }finally{setCheckingHistory(false);}
 }
 async function disconnect(){
   if(busy||engineBusy||!data.kinId.trim())return;
   setBusy(true);setStatus('');
   try{
     const result=await customFetch<LinkState>('/api/characters/kindroid-link',{
       method:'DELETE',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({characterId,universeId}),responseType:'json'
     });
     setData(result);
     if(engine!==null){const v=await customFetch<{engine:'kindroid'|'kyrune'|'default'}>(`/api/ai-engine/character-engine?characterId=${encodeURIComponent(characterId)}&universeId=${encodeURIComponent(universeId)}`,{responseType:'json'}).catch(()=>null);if(v)setEngine(v.engine);}
     setStatus(language==='es'?'Kindroid desvinculado. El personaje de ECHO sigue intacto.':
       language==='pt'?'Kindroid desvinculado. O personagem do ECHO foi preservado.':
       language==='fr'?'Kindroid dissocié. Le personnage ECHO est conservé.':
       language==='de'?'Kindroid getrennt. Der ECHO-Charakter bleibt erhalten.':
       language==='it'?'Kindroid scollegato. Il personaggio ECHO rimane intatto.':
       language==='ko'?'Kindroid 연결 해제 완료. ECHO 캐릭터는 유지됩니다.':
       language==='ja'?'Kindroidの連携を解除しました。ECHOのキャラクターは保持されます。':
       language==='zh'?'已解除 Kindroid 绑定，ECHO 角色保持不变。':
       'Kindroid disconnected. Your ECHO character is unchanged.');
   }catch{setStatus(t[5]);}finally{setBusy(false);}
 }
 return <details className="mt-5 rounded-2xl border border-border bg-card/40" data-testid="kindroid-link-panel">
   <summary className="cursor-pointer px-4 py-4 text-sm font-semibold">{engine!==null?(language==='es'?'Motor de IA del personaje':'Character AI engine'):t[0]}</summary>
   <div className="border-t border-border p-4">
     {engine!==null&&<div className="mb-4 space-y-2 rounded-xl border border-border p-3">
       <p className="text-sm font-semibold">{language==='es'?'Motor activo':'Active engine'}: {engine==='kyrune'?'Kyrune Mini':engine==='kindroid'?'Kindroid':(language==='es'?'Sin asignación':'Unassigned')}</p>
       <button type="button" disabled={engineBusy||busy||checking||checkingHistory||engine==='kyrune'} onClick={()=>void changeEngine('kyrune')} className="h-10 w-full rounded-xl border border-border text-sm font-semibold disabled:opacity-50">{language==='es'?'Usar Kyrune Mini':'Use Kyrune Mini'}</button>
       {engine==='kyrune'&&<button type="button" disabled={engineBusy||busy} onClick={()=>void changeEngine('default')} className="h-10 w-full rounded-xl border border-border text-sm">{language==='es'?'Quitar asignación Kyrune':'Remove Kyrune assignment'}</button>}
       <p className="text-xs text-muted-foreground">{language==='es'?'Kyrune usa la personalidad y el historial de ECHO para DM y texto social. Los chats grupales y escenas mixtas aún requieren vinculación adicional. Para volver a Kindroid, verificá y activá una conexión válida abajo.':'Kyrune uses ECHO personality and history for DMs and social text. Mixed groups and scenes still require additional bridging. To return to Kindroid, verify and enable a valid link below.'}</p>
     </div>}
     {engine==='kyrune'&&<HybridPeerPanel key={characterId} characterId={characterId} universeId={universeId} es={language==='es'}/>}
     <label htmlFor="kindroid-kin-id" className="mb-2 block text-sm">{t[1]}</label>
     <input id="kindroid-kin-id" value={data.kinId} onChange={e=>{setData(v=>({...v,kinId:e.target.value}));setStatus('');}}
       autoComplete="off" spellCheck={false} className="h-12 w-full rounded-xl border border-border bg-background px-3 text-sm" />
     <label className="mt-4 flex items-center gap-3 text-sm">
       <input type="checkbox" checked={data.enabled} onChange={e=>{setData(v=>({...v,enabled:e.target.checked}));setStatus('');}} />
       {t[2]}
     </label>
     <label className="mt-4 flex items-center gap-3 text-sm">
       <input type="checkbox" checked={data.socialContextEnabled} onChange={e=>{setData(v=>({...v,socialContextEnabled:e.target.checked}));setStatus('');}} />
       {language==='es'?'Compartir contexto social visible de ECHO con Kindroid':'Share visible ECHO social context with Kindroid'}
     </label>
     <p className="mt-2 text-xs text-muted-foreground">{language==='es'?'Incluye publicaciones y comentarios visibles para este personaje en las solicitudes de DM. Kindroid puede conservarlos en su historial. No incluye DM privados de terceros ni modifica su personalidad.':'Includes actor-visible posts and comments in DM requests. Kindroid may retain them in its history. Does not include third-party private DMs or change its persona.'}</p>
     <p className="mt-3 text-xs text-muted-foreground">{t[6]}</p>
     <button type="button" disabled={busy||!data.kinId.trim()} onClick={save}
       className="mt-4 h-11 w-full rounded-xl bg-primary font-semibold text-primary-foreground disabled:opacity-50">{t[3]}</button>
     {data.kinId.trim()&&<button type="button" disabled={busy||checking||!data.enabled} onClick={checkConnection}
       className="mt-3 h-11 w-full rounded-xl border border-border text-sm font-semibold disabled:opacity-50">
       {checking?(language==='es'?'Comprobando…':'Checking…'):(language==='es'?'Comprobar conexión (sin enviar DM)':'Check connection (no DM sent)')}
     </button>}
     {data.kinId.trim()&&data.enabled&&<button type="button" disabled={busy||checking||checkingHistory} onClick={checkLatestDm}
       className="mt-3 h-11 w-full rounded-xl border border-border text-sm font-semibold disabled:opacity-50">
       {checkingHistory?(language==='es'?'Revisando historial…':'Checking history…'):(language==='es'?'Comprobar entrega del último DM (sin reenviar)':'Check latest DM delivery (no resend)')}
     </button>}
     {data.kinId.trim()&&<button type="button" disabled={busy||checking||checkingHistory} onClick={disconnect}
       className="mt-3 h-11 w-full rounded-xl border border-destructive/50 text-sm font-semibold text-destructive disabled:opacity-50">
       {language==='es'?'Desvincular Kindroid (conservar personaje)':language==='pt'?'Desvincular Kindroid (manter personagem)':language==='fr'?'Dissocier Kindroid (conserver le personnage)':language==='de'?'Kindroid trennen (Charakter behalten)':language==='it'?'Scollega Kindroid (mantieni personaggio)':language==='ko'?'Kindroid 연결 해제 (캐릭터 유지)':language==='ja'?'Kindroidの連携解除（キャラクターは保持）':language==='zh'?'解除 Kindroid 绑定（保留角色）':'Disconnect Kindroid (keep character)'}
     </button>}
     {status&&<p role="status" className="mt-2 text-xs">{status}</p>}
   </div>
 </details>;
}
