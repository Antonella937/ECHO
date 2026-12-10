import {useEffect,useState} from "react";
import {customFetch} from "@workspace/api-client-react";
import {useSocial} from "@/store/social-store";
import {CharacterAvatar} from "./avatar";
import {Sheet} from "./sheet";
import {useLanguage} from "@/lib/i18n";
type Note={actorId:string;text:string;at:number};
export function InboxNotes(){
 const {universeId,me,state}=useSocial();
 return <NoteRail key={universeId+":"+me.id} universeId={universeId} actorId={me.id} characters={state.characters}/>;
}
function NoteRail({universeId,actorId,characters}:{universeId:string;actorId:string;characters:ReturnType<typeof useSocial>["state"]["characters"]}){
 const es=useLanguage()==="es";
 const [notes,setNotes]=useState<Note[]>([]),[open,setOpen]=useState<string|null>(null),[draft,setDraft]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const scope={universeId,actorId};
 const [auto,setAuto]=useState<{enabled:boolean;available:boolean}|null>(null);
 useEffect(()=>{let active=true;setAuto(null);void customFetch<{enabled:boolean;available:boolean}>("/api/dm/inbox-notes/autonomy?"+new URLSearchParams(scope),{method:"GET",responseType:"json",cache:"no-store"}).then(r=>{if(active)setAuto(r);}).catch(()=>{});return()=>{active=false;};},[universeId,actorId]);
 const toggleAuto=async(enabled:boolean)=>{if(busy)return;setBusy(true);setError("");try{const r=await customFetch<{enabled:boolean;available:boolean}>("/api/dm/inbox-notes/autonomy",{method:"PUT",responseType:"json",headers:{"Content-Type":"application/json"},body:JSON.stringify({...scope,enabled})});setAuto(r);}catch{setError(es?"No se pudo guardar la autonomía.":"Could not save autonomy.");}finally{setBusy(false);}};
 useEffect(()=>{let active=true;const load=()=>customFetch<{notes:Note[]}>( "/api/dm/inbox-notes?"+new URLSearchParams(scope),{method:"GET",responseType:"json",cache:"no-store"}).then(r=>{if(active)setNotes(r.notes);}).catch(()=>{});void load();const timer=window.setInterval(load,60000);return()=>{active=false;clearInterval(timer);};},[universeId,actorId]);
 const visible=notes.filter(n=>n.at>Date.now()-86400000);
 const own=visible.find(n=>n.actorId===actorId);
 const save=async(text:string)=>{if(busy)return;setBusy(true);setError("");try{const r=await customFetch<{note:Omit<Note,"actorId">|null}>("/api/dm/inbox-notes",{method:"PUT",responseType:"json",headers:{"Content-Type":"application/json"},body:JSON.stringify({...scope,text})});setNotes(old=>[...old.filter(n=>n.actorId!==actorId),...(r.note?[{actorId,...r.note}]:[])]);setOpen(null);}catch{setError(es?"No se pudo guardar la nota.":"Could not save note.");}finally{setBusy(false);}};
 const selected=visible.find(n=>n.actorId===open);
 return <><div className="echo-inbox-notes" aria-label={es?"Notas de mensajes":"Inbox notes"}>{[actorId,...visible.filter(n=>n.actorId!==actorId).map(n=>n.actorId)].map(id=>{const person=characters.find(c=>c.id===id&&!c.archived);if(!person)return null;const n=visible.find(v=>v.actorId===id);return <button key={id} type="button" className="echo-inbox-note" onClick={()=>{setError("");setDraft(id===actorId?own?.text??"":"");setOpen(id);}}><span className="echo-inbox-note-bubble">{n?.text??(es?"Dejá una nota…":"Leave a note…")}</span><CharacterAvatar character={person} size={52}/><span className="echo-inbox-note-label">{id===actorId?(es?"Tu nota":"Your note"):person.name}</span></button>;})}</div>
 <Sheet open={open!==null} onClose={()=>{if(!busy)setOpen(null);}} title={open===actorId?(es?"Tu nota":"Your note"):(characters.find(c=>c.id===open)?.name??"")} >
 {open===actorId?<div className="space-y-3"><textarea value={draft} onChange={e=>setDraft(e.target.value)} maxLength={60} rows={3} className="w-full resize-none rounded-xl border border-border bg-background p-3 text-base" placeholder={es?"¿Qué estás pensando?":"What's on your mind?"}/><p className="text-xs text-muted-foreground">{draft.length}/60 · {es?"Visible para seguidores mutuos durante 24 horas.":"Visible to mutual followers for 24 hours."}</p>{auto&&<label className="flex items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm"><span>{es?"Notas autónomas":"Autonomous notes"}<span className="block text-xs text-muted-foreground">{es?"Reutiliza captions cortos de publicaciones autónomas.":"Reuses short autonomous post captions."}{!auto.available&&(es?" · Aún no activado en el servidor.":" · Not yet enabled on server.")}</span></span><input type="checkbox" checked={auto.enabled} disabled={busy} onChange={e=>void toggleAuto(e.target.checked)}/></label>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}<button type="button" disabled={busy||!draft.trim()} onClick={()=>void save(draft)} className="w-full rounded-xl bg-primary p-3 text-primary-foreground disabled:opacity-50">{es?"Compartir nota":"Share note"}</button>{own&&<button type="button" disabled={busy} onClick={()=>void save("")} className="w-full p-2 text-sm text-destructive">{es?"Eliminar nota":"Delete note"}</button>}</div>:<p className="whitespace-pre-wrap p-3 text-center">{selected?.text}</p>}
 </Sheet></>;
}
