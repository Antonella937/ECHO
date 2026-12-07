import {useEffect,useState} from 'react';
import {customFetch} from '@workspace/api-client-react';
import {useLanguage} from '@/lib/i18n';

export function HybridChannelPanel({universeId,kind,channelId}:{universeId:string;kind:'group'|'scene';channelId:string}){
 const es=useLanguage()==='es';
 const [status,setStatus]=useState<{eligible:boolean;linked:boolean}|null>(null);
 const [link,setLink]=useState('');const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const query=`/api/ai-engine/hybrid-channel?universeId=${encodeURIComponent(universeId)}&kind=${kind}&channelId=${encodeURIComponent(channelId)}`;
 useEffect(()=>{let current=true;setStatus(null);setLink('');setConfirmed(false);setError('');
 if(universeId==='primary')void customFetch<{eligible:boolean;linked:boolean}>(query,{responseType:'json'}).then(r=>{if(current)setStatus(r);}).catch(()=>{});
 return()=>{current=false;};},[query,universeId]);
 if(!status?.eligible)return null;
 async function save(){
 const groupId=link.trim().match(/^(?:https:\/\/kindroid\.ai\/v2\/chat\/group\/)?([A-Za-z0-9_-]{10,120})\/?$/)?.[1];
 if(!groupId){setError(es?'Link de Kindroid inválido.':'Invalid Kindroid link.');return;}
 setBusy(true);setError('');
 try{await customFetch('/api/ai-engine/hybrid-channel',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,kind,channelId,groupId,confirmDedicatedGroup:true}),responseType:'json'});setStatus({eligible:true,linked:true});setLink('');}
 catch{setError(es?'No se pudo vincular. Debe ser un grupo nuevo, exclusivo y sin otro vínculo.':'Could not link. Use a fresh dedicated group with no other binding.');}finally{setBusy(false);}
 }
 return <div className="my-3 space-y-2 rounded-xl border border-border p-3">
 <p className="text-sm font-semibold">{es?'Canal mixto · Kindroid + Kyrune':'Mixed channel · Kindroid + Kyrune'}</p>
 {status.linked?<p className="text-xs text-muted-foreground">{es?'Puente vinculado. Texto y multimedia compartidos (observaciones de archivos); los turnos se coordinan desde ECHO. No cambies los participantes ni escribas directamente en el grupo remoto.':'Bridge linked. Shared text and media observations; ECHO coordinates turns. Do not change participants or write directly in the remote group.'}</p>:<>
 <p className="text-xs text-muted-foreground">{es?'Creá un grupo nuevo en Kindroid con exactamente los Kins de este canal (sin los personajes Kyrune), sin memoria compartida con chats privados. Pegá el enlace. ECHO transmite el texto y las observaciones de medios compartidos, nunca eventos privados.':'Create a fresh Kindroid group containing exactly this channel’s Kins (no Kyrune characters), with shared private-chat memory disabled. Paste the link. ECHO relays shared text and media observations, never private events.'}</p>
 <input value={link} onChange={e=>setLink(e.target.value)} placeholder="https://kindroid.ai/v2/chat/group/…" className="h-10 w-full rounded-xl border border-border bg-background px-2 text-sm"/>
 <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{es?'Confirmo grupo nuevo y exclusivo, participantes correctos y memoria privada separada.':'I confirm a new dedicated group, correct members, and separate private memory.'}</label>
 <button type="button" disabled={busy||!confirmed||!link.trim()} onClick={()=>void save()} className="h-10 w-full rounded-xl border border-border text-sm disabled:opacity-50">{es?'Vincular canal mixto':'Link mixed channel'}</button>
 </>}
 {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
 </div>;
}
