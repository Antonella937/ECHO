"""Prepare private recovery-source patches for targeted Repaint; dry run by default."""
import argparse, hashlib, json, pathlib, re, tempfile
P=pathlib.Path
EXPECTED={
"echo-sound-lab/studio-daemon.py":"457503746cdbcf513a9107ee4e89404a1775bed11922cd2becf0345041166ef8",
"echo-sound-lab/studio-worker.py":"1dd13f20abf7a3128e0184f3bd4db1bf1c5df4de0fdaf4f9089d3bbbd94c5b77",
"echo-recovery-src/artifacts/echo/src/components/echo/echo-sound-studio.tsx":"699212146dde32a7708fafd42af9f0544165fa2f113e71824c6092b366321e45",
"echo-recovery-src/artifacts/api-server/src/routes/echo-sound-local.ts":"2a359ff193703809c8e9a9e6ba046658a46f6c2b73653e816e20f8102371584e"}
def replace(s,old,new):
    if s.count(old)!=1:raise ValueError("Unexpected patch anchor: "+old[:100])
    return s.replace(old,new)
def daemon(s):
    s=replace(s,"required|{'vocalSingerId'}","required|{'vocalSingerId','sourceId','repaintStart','repaintEnd'}")
    s=replace(s,"    if 'vocalSingerId' in d:", """    editkeys={'sourceId','repaintStart','repaintEnd'}
    if editkeys & set(d):
        assert editkeys<=set(d) and 'vocalSingerId' not in d
        assert isinstance(d['sourceId'],str) and uid.fullmatch(d['sourceId'])
        assert all(type(d[k]) in (int,float) for k in ('repaintStart','repaintEnd'))
        assert 0<=d['repaintStart']<d['repaintEnd']<=180 and d['repaintEnd']-d['repaintStart']>=1
    if 'vocalSingerId' in d:""")
    s=replace(s,"                    v=None; vp=None","""                    source=None
                    if d.get('sourceId'):
                        original=JOBS/d['sourceId']
                        if not (original/'job.json').is_file():return self.respond(404,{'error':'Original no disponible'})
                        original_job=load(original)
                        if not scope(d,original_job) or original_job['status']!='completed' or not (original/'audio.wav').is_file():
                            return self.respond(404,{'error':'Original no disponible'})
                        if original_job['instrumental']!=d['instrumental']:return self.respond(400,{'error':'Tipo de audio distinto'})
                        with wave.open(str(original/'audio.wav'),'rb') as w:
                            seconds=w.getnframes()/w.getframerate()
                        if not 15<=seconds<=180.5 or d['repaintEnd']>seconds or abs(seconds-d['duration'])>=1:
                            return self.respond(400,{'error':'Intervalo o duración inválidos'})
                        source=original/'audio.wav'
                    v=None; vp=None""")
    s=replace(s,"                        if v:\n","                        if source:shutil.copyfile(source,p/'source.wav')\n                        if v:\n")
    s=replace(s,"            if status!='completed':(p/'audio.wav').unlink(missing_ok=True)","            if status!='completed':(p/'audio.wav').unlink(missing_ok=True)\n            (p/'source.wav').unlink(missing_ok=True)")
    return s
def router(s):
    s=replace(s,'    if backend(d, (GPU / "cpu-only").exists() or (job / "reference.wav").exists()) == "cpu":','    if d.get("sourceId") and ((GPU / "cpu-only").exists() or (job / "reference.wav").exists()):\n        raise SystemExit("Repaint requires the GPU editor")\n    if backend(d, (GPU / "cpu-only").exists() or (job / "reference.wav").exists()) == "cpu":')
    return s
def api(s):
    s=replace(s,'const router=Router();','''const router=Router();
const repaintInput=scope.extend({sourceId:z.string().uuid(),title:z.string().trim().min(1).max(120),caption:z.string().trim().min(3).max(2000),lyrics:z.string().max(5000),repaintStart:z.number().finite().min(0).max(180),repaintEnd:z.number().finite().min(0).max(180),allowGpuTransfer:z.literal(true)}).strict().refine(x=>x.repaintEnd-x.repaintStart>=1);
''')
    s=replace(s,'router.get("/music/local-sound/jobs/:id/audio",','''router.post("/music/local-sound/repaint",async(req,res)=>{
 const parsed=repaintInput.safeParse(req.body);if(!parsed.success){res.status(400).json({error:"Revisá el intervalo y autorizá el procesamiento GPU."});return;}
 try{
 const x=parsed.data,ownerId=req.userId!,sc={ownerId,universeId:x.universeId,characterId:x.characterId};
 if(!await scopedLocalSoundCharacter(ownerId,sc.universeId,sc.characterId)){res.sendStatus(404);return;}
 const original=(await jobs(sc)).find(j=>j.id===x.sourceId&&j.status==="completed");
 if(!original){res.sendStatus(404);return;}
 const duration=Math.round(original.metrics?.duration??original.duration);
 if(x.repaintEnd>Math.min(180,original.metrics?.duration??original.duration)||duration<15||duration>180||(!original.instrumental&&!x.lyrics.trim())){res.status(400).json({error:"Intervalo o letra inválidos."});return;}
 const r=await local("POST","/jobs",{...sc,title:x.title,artist:original.artist,caption:x.caption,lyrics:x.lyrics,duration,bpm:original.bpm,keyscale:original.keyscale,instrumental:original.instrumental,notify:original.notify,sourceId:x.sourceId,repaintStart:x.repaintStart,repaintEnd:x.repaintEnd});
 const data=JSON.parse(r.bytes.toString());delete data.ownerId;res.status(r.status).json(data);
 }catch{res.status(503).json({error:"No se pudo iniciar Repaint."});}
});
router.get("/music/local-sound/jobs/:id/audio",''')
    return s
def ui(s):
    s=replace(s,'type Job=Draft&{','type Job=Draft&{sourceId?:string;repaintStart?:number;repaintEnd?:number;')
    s=replace(s,' const audioRef=useRef',' const [edit,setEdit]=useState<{id:string;title:string;caption:string;lyrics:string;start:number;end:number;max:number;allow:boolean}|null>(null);\n const editPlayer=useRef<HTMLAudioElement>(null);\n const audioRef=useRef')
    s=replace(s,'setJobs([]);setError("");','setJobs([]);setEdit(null);setError("");')
    s=replace(s,'<span className="block text-xs text-muted-foreground">ACE-Step · local · sin créditos</span>','<span className="block text-xs text-muted-foreground">ACE-Step Turbo · GPU bajo demanda</span>')
    s=replace(s,'>Generar canción · local</button>','>Generar canción</button>')
    s=replace(s,'Una canción a la vez. El modelo libera la RAM al terminar. Podés cerrar ECHO. El tiempo depende de la duración y de la carga del servidor.','Una canción a la vez. La GPU se activa bajo demanda. Vocal DNA continúa en local. Las generaciones GPU consumen saldo de RunPod.')
    s=replace(s,'<h3 className="text-sm font-semibold">My generations</h3>','''<h3 className="text-sm font-semibold">My generations</h3>
 {edit&&<section className="rounded-xl border border-primary/40 bg-secondary/20 p-3 space-y-3">
 <div className="flex items-center justify-between"><p className="font-semibold text-sm">Repaint · editar fragmento</p><button type="button" className="text-xs text-muted-foreground" onClick={()=>setEdit(null)}>Cerrar</button></div>
 <p className="text-xs text-muted-foreground">Escuchá la original y elegí el intervalo. Fuera de él conservamos el audio original. Dentro del intervalo ACE-Step puede modificar también instrumentos.</p>
 {audio?.id===edit.id&&<audio ref={editPlayer} controls preload="metadata" src={audio.url} className="w-full"/>}
 <div className="grid grid-cols-2 gap-2">
 <label className="text-xs">Inicio (s)<input className={field} type="number" min={0} max={edit.max-1} step={0.1} value={edit.start} onChange={e=>setEdit({...edit,start:Number(e.target.value)})}/><button type="button" className="text-primary text-xs" onClick={()=>{if(editPlayer.current)setEdit({...edit,start:Math.round(editPlayer.current.currentTime*10)/10});}}>Usar posición</button></label>
 <label className="text-xs">Final (s)<input className={field} type="number" min={edit.start+1} max={edit.max} step={0.1} value={edit.end} onChange={e=>setEdit({...edit,end:Number(e.target.value)})}/><button type="button" className="text-primary text-xs" onClick={()=>{if(editPlayer.current)setEdit({...edit,end:Math.min(edit.max,Math.round(editPlayer.current.currentTime*10)/10)});}}>Usar posición</button></label>
 </div>
 <label className="block text-xs">Nombre de la nueva versión<input className={field} maxLength={120} value={edit.title} onChange={e=>setEdit({...edit,title:e.target.value})}/></label>
 <label className="block text-xs">Instrucciones para el fragmento<textarea className={field} rows={3} maxLength={2000} value={edit.caption} onChange={e=>setEdit({...edit,caption:e.target.value})}/></label>
 <label className="block text-xs">Letra completa (identificá la sección a cambiar)<textarea className={field} rows={6} maxLength={5000} value={edit.lyrics} onChange={e=>setEdit({...edit,lyrics:e.target.value})}/></label>
 <label className="flex gap-2 items-start text-xs"><input type="checkbox" checked={edit.allow} onChange={e=>setEdit({...edit,allow:e.target.checked})}/>Autorizo enviar temporalmente una copia de la canción a RunPod para esta edición.</label>
 <button type="button" className="w-full rounded-xl bg-primary px-3 py-2 text-primary-foreground text-sm disabled:opacity-50" disabled={busy||!edit.allow||edit.start<0||edit.end>edit.max||edit.end-edit.start<1||!edit.title.trim()||edit.caption.trim().length<3} onClick={()=>void act("repaint",{...scope,sourceId:edit.id,title:edit.title,caption:edit.caption,lyrics:edit.lyrics,repaintStart:edit.start,repaintEnd:edit.end,allowGpuTransfer:true},()=>{setEdit(null);setMessage("Nueva versión añadida a la cola. Original conservada.");})}>Regenerar fragmento</button>
 </section>}''')
    s=replace(s,'>Escuchar</button><button type="button" disabled={busy} className="rounded-lg border border-border p-2" onClick={()=>void getAudio(j,true)}>','''>Escuchar</button><button type="button" disabled={busy} className="rounded-lg border border-primary/40 p-2 text-primary" onClick={()=>{const max=Math.min(180,Math.floor((j.metrics?.duration??j.duration)*10)/10);setEdit({id:j.id,title:j.title.slice(0,108)+" · Repaint",caption:j.caption,lyrics:j.lyrics,start:0,end:Math.min(15,max),max,allow:false});void getAudio(j);}}>Editar fragmento</button><button type="button" disabled={busy} className="rounded-lg border border-border p-2" onClick={()=>void getAudio(j,true)}>''')
    s=replace(s,'audio?.id===j.id&&<audio','audio?.id===j.id&&edit?.id!==j.id&&<audio')
    return s
def prepare(home, output):
    funcs=[daemon,router,ui,api]
    for (rel,expected),fn in zip(EXPECTED.items(),funcs):
        data=(home/rel).read_bytes()
        if hashlib.sha256(data).hexdigest()!=expected:raise ValueError("Source changed: "+rel)
        s=fn(data.decode())
        if rel.endswith(".py"):compile(s,rel,"exec")
        dest=output/rel;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_text(s)
        print("Prepared",rel)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--home",type=P,required=True);p.add_argument("--output",type=P,required=True);a=p.parse_args()
    prepare(a.home,a.output)
