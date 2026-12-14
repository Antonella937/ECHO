import { useEffect,useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { useLanguage } from '@/lib/i18n';

type Expression={perspective:'first'|'third';italicActions:boolean;internalThoughts:boolean};
export function FrankExpressionPanel({characterId,universeId}:{characterId:string;universeId:string}){
 const es=useLanguage()==='es';
 const [value,setValue]=useState<Expression|null>(null);
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState('');
 const path='/api/dm/frank-expression';
 useEffect(()=>{
  let active=true;
  setValue(null);setStatus('');setBusy(false);
  void customFetch<{expression:Expression}>(path+'?characterId='+encodeURIComponent(characterId)+'&universeId='+encodeURIComponent(universeId),{responseType:'json'})
   .then(r=>{if(active)setValue(r.expression);}).catch(()=>{});
  return ()=>{active=false;};
 },[characterId,universeId]);
 if(!value)return null;
 async function save(){
  if(busy||!value)return;
  setBusy(true);setStatus('');
  try{
   const r=await customFetch<{expression:Expression}>(path,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({characterId,universeId,expression:value}),responseType:'json'});
   setValue(r.expression);setStatus(es?'Guardado.':'Saved.');
  }catch{setStatus(es?'No se pudo guardar.':'Could not save.');}finally{setBusy(false);}
 }
 return <section className="mt-4 space-y-3 rounded-2xl border border-border bg-background/60 p-3" data-testid="frank-expression-panel">
  <header><h3 className="text-sm font-semibold">{es?'Expresión · Frank V1':'Expression · Frank V1'}</h3>
  <p className="text-xs text-muted-foreground">{es?'Ajustes experimentales de narración. No cambian tu motor actual.':'Experimental narrative preferences. Your current engine is unchanged.'}</p></header>
  <label className="block text-xs">{es?'Perspectiva narrativa':'Narrative perspective'}
   <select disabled={busy} value={value.perspective} onChange={e=>setValue({...value,perspective:e.target.value==='third'?'third':'first'})} className="mt-1 h-11 w-full rounded-xl border border-border bg-background px-3 text-sm">
    <option value="first">{es?'Primera persona':'First person'}</option><option value="third">{es?'Tercera persona':'Third person'}</option>
   </select>
  </label>
  <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" disabled={busy} checked={value.italicActions} onChange={e=>setValue({...value,italicActions:e.target.checked})}/>{es?'Acciones en cursiva':'Italicize actions'}</label>
  <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" disabled={busy} checked={value.internalThoughts} onChange={e=>setValue({...value,internalThoughts:e.target.checked})}/>{es?'Pensamientos internos':'Internal thoughts'}</label>
  <div className="rounded-xl bg-secondary/40 p-3 text-sm" aria-label={es?'Ejemplo':'Example'}>
   <p className={value.italicActions?'italic':undefined}>{value.perspective==='first'?'I glance at my phone and smile.':'He glances at his phone and smiles.'}{value.internalThoughts?(value.perspective==='first'?' I missed this.':' He missed this.') : ''}</p><p className="mt-2">Hey, you made it.</p>
  </div>
  <p className="text-xs text-muted-foreground">{es?'Textos y llamadas siguen usando diálogo natural. El estilo y la longitud de DM se configuran en los ajustes de conversación.':'Texts and calls retain natural dialogue. DM style and length remain in conversation settings.'}</p>
  <button type="button" disabled={busy} onClick={()=>void save()} className="min-h-11 w-full rounded-xl bg-primary px-3 text-sm text-primary-foreground disabled:opacity-50">{es?'Guardar expresión':'Save expression'}</button>
  {status&&<p role="status" className="text-xs">{status}</p>}
 </section>;
}
