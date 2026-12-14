import { useEffect, useState } from "react";
import { Link } from "wouter";
import { customFetch } from "@workspace/api-client-react";
import { FlaskConical, ArrowLeft, RefreshCw, Send } from "lucide-react";

type Profile={id:string;name:string;description:string};
type Turn={author:string;text:string};
type Session={id:string;channel:string;checkpoint:string;history:Turn[];touched:number;busy:boolean};
type Lab={profiles:Profile[];sessions:Session[];checkpoints:string[];ephemeral:boolean};
const request=<T,>(path:string,method="GET",data?:unknown)=>customFetch<T>("/api/frank-lab"+path,{method,responseType:"json",...(data===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(data)})});
export default function FrankLabPage(){
 const [lab,setLab]=useState<Lab|null>(null),[session,setSession]=useState<Session|null>(null);
 const [channel,setChannel]=useState("lab-p1"),[checkpoint,setCheckpoint]=useState("mm010"),[speaker,setSpeaker]=useState("lab-p1"),[draft,setDraft]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function refresh(){setBusy(true);setError("");try{const data=await request<Lab>("");setLab(data);setSession(old=>old?data.sessions.find(s=>s.id===old.id)??null:null);}catch{setError("Frank no está conectado o el laboratorio no está habilitado para esta cuenta.");}finally{setBusy(false);}}
 useEffect(()=>{void refresh();},[]);
 function select(s:Session){setSession(s);setSpeaker(s.channel==="lab-group"?"lab-p1":s.channel);setDraft("");}
 async function create(){if(busy)return;setBusy(true);setError("");try{const s=await request<Session>("/sessions","POST",{channel,checkpoint});setLab(old=>old?{...old,sessions:[s,...old.sessions]}:old);select(s);}catch{setError("No se pudo crear la sesión de prueba.");}finally{setBusy(false);}}
 async function send(automatic=false){if(!session||busy||(!automatic&&!draft.trim()))return;const text=automatic?"":draft.trim();setBusy(true);setError("");try{const s=await request<Session>("/sessions/"+encodeURIComponent(session.id)+"/turn","POST",{speaker:session.channel==="lab-group"?speaker:session.channel,text});setSession(s);setLab(old=>old?{...old,sessions:old.sessions.map(x=>x.id===s.id?s:x)}:old);if(!automatic)setDraft("");}catch{setError("Frank no respondió. No se guardó el turno ni se recurrió a otro motor.");}finally{setBusy(false);}}
 const name=(id:string)=>id==="user"?"Vos (test)":lab?.profiles.find(p=>p.id===id)?.name??id;
 return <main className="mx-auto max-w-2xl space-y-4 p-4 pb-24">
   <div className="flex items-center justify-between"><Link href="/settings" className="flex items-center gap-2 text-sm"><ArrowLeft className="h-4 w-4"/> Ajustes</Link><button disabled={busy} onClick={()=>void refresh()} aria-label="Actualizar conexión"><RefreshCw className="h-5 w-5"/></button></div>
   <header className="rounded-3xl border border-border bg-card/60 p-5"><div className="flex items-center gap-3"><FlaskConical className="h-7 w-7 text-primary"/><div><h1 className="text-xl font-semibold">Frank Lab</h1><p className="text-xs text-muted-foreground">Experimental · sesiones aisladas</p></div></div><p className="mt-3 text-sm text-muted-foreground">No se sincroniza con Kindroid, Kyrune, memoria, feed ni autonomías. Historial temporal: caduca tras seis horas de inactividad o al reiniciar el servidor.</p></header>
   {error&&<p role="alert" className="rounded-xl border border-border p-3 text-sm">{error}</p>}
   {lab&&<>
     <section className="space-y-3 rounded-2xl border border-border bg-card/60 p-4">
       <h2 className="font-semibold">Nueva conversación de prueba</h2>
       <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
       <label className="text-sm">Perfil<select className="mt-1 w-full rounded-xl border border-border bg-background p-2" value={channel} disabled={busy} onChange={e=>setChannel(e.target.value)}>{lab.profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}<option value="lab-group">Grupo · Frank Test</option></select></label>
       <label className="text-sm">Checkpoint<select className="mt-1 w-full rounded-xl border border-border bg-background p-2" value={checkpoint} disabled={busy} onChange={e=>setCheckpoint(e.target.value)}>{lab.checkpoints.map(c=><option key={c} value={c}>{c.toUpperCase()}</option>)}</select></label>
       </div>
       <p className="text-xs text-muted-foreground">Cada sesión tiene un checkpoint fijo. Para comparar otro, abrí una sesión nueva.</p>
       <button className="w-full rounded-xl bg-primary p-3 text-sm font-medium text-primary-foreground disabled:opacity-50" disabled={busy} onClick={()=>void create()}>Crear sesión</button>
       {lab.sessions.length>0&&<div className="flex flex-wrap gap-2">{lab.sessions.map(s=><button key={s.id} disabled={busy} onClick={()=>select(s)} className={`rounded-full border px-3 py-2 text-xs ${session?.id===s.id?"border-primary":"border-border"}`}>{s.channel==="lab-group"?"Grupo":name(s.channel)} · {s.checkpoint.toUpperCase()} · {s.history.length}</button>)}</div>}
     </section>
     {session&&<section className="rounded-2xl border border-border bg-card/60 p-4 space-y-3">
       <h2 className="font-semibold">{session.channel==="lab-group"?"Grupo Frank Test":name(session.channel)} <span className="text-xs font-normal text-muted-foreground">· {session.checkpoint.toUpperCase()}</span></h2>
       <div aria-live="polite" className="max-h-[55vh] min-h-40 space-y-3 overflow-y-auto">
         {session.history.length===0&&<p className="text-sm text-muted-foreground">Empezá una conversación nueva. No se importó ningún mensaje previo.</p>}
         {session.history.map((t,i)=><div key={i} className={`flex ${t.author==="user"?"justify-end":"justify-start"}`}><div className={`max-w-[88%] rounded-2xl px-3 py-2 ${t.author==="user"?"bg-primary/20":"bg-secondary/60"}`}><p className="mb-1 text-xs text-muted-foreground">{name(t.author)}</p><p className="whitespace-pre-wrap break-words text-sm">{t.text.split(/(\*[^*\n]+\*)/g).map((part,j)=>part.startsWith("*")&&part.endsWith("*")?<em key={j}>{part.slice(1,-1)}</em>:<span key={j}>{part}</span>)}</p></div></div>)}
         {busy&&<p className="text-xs text-muted-foreground">Frank está pensando…</p>}
       </div>
       {session.channel==="lab-group"&&<label className="text-sm">Quién responde<select value={speaker} disabled={busy} onChange={e=>setSpeaker(e.target.value)} className="mt-1 w-full rounded-xl border border-border bg-background p-2">{lab.profiles.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
       <form className="flex gap-2" onSubmit={e=>{e.preventDefault();void send();}}><textarea value={draft} onChange={e=>setDraft(e.target.value)} maxLength={4000} disabled={busy} rows={2} placeholder="Mensaje de prueba…" className="min-w-0 flex-1 rounded-xl border border-border bg-background p-3 text-sm"/><button type="submit" disabled={busy||!draft.trim()} aria-label="Enviar" className="rounded-xl bg-primary px-4 text-primary-foreground disabled:opacity-50"><Send className="h-5 w-5"/></button></form>
       {session.channel==="lab-group"&&<button disabled={busy||!session.history.length} onClick={()=>void send(true)} className="w-full rounded-xl border border-border p-2 text-sm disabled:opacity-50">Generar siguiente turno como espectadora</button>}
     </section>}
   </>}
 </main>;
}
