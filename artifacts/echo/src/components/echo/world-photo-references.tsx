import {useState,useRef} from 'react';
import {compressImage,uploadPrivateImage,useMediaResolver} from '@/lib/media';
import type {WorldPlace,WorldPhotoReference} from '@/lib/world-model';

export function WorldPhotoReferences({place,es,onChange,busy=false,onUploading}:{place:WorldPlace;es:boolean;onChange?:(refs:WorldPhotoReference[])=>void;busy?:boolean;onUploading?:(value:boolean)=>void}){
 const resolve=useMediaResolver(),[uploading,setUploading]=useState(false),[error,setError]=useState('');
 const current=useRef(place.references??[]);current.current=place.references??[];
 const t=(a:string,b:string)=>es?a:b;
 async function upload(files:FileList|null){
  if(!files?.length||!onChange||uploading||busy)return;
  setUploading(true);onUploading?.(true);setError('');
  try{
   const next=[...current.current];
   for(const f of Array.from(files).slice(0,16-next.length)){
    if(!['image/jpeg','image/png','image/webp'].includes(f.type))continue;
    const mediaRef=await uploadPrivateImage(await compressImage(f,1440));
    next.push({id:crypto.randomUUID(),mediaRef,room:'',light:'any',angle:'',note:''});
    onChange([...next]);
   }
  }catch{setError(t('No se pudo completar la carga.','Upload could not be completed.'));}
  finally{setUploading(false);onUploading?.(false);}
 }
 const field='w-full rounded-xl border border-white/10 bg-secondary/60 p-2 text-sm';
 const refs=place.references??[];
 const update=(id:string,patch:Partial<WorldPhotoReference>)=>onChange?.(refs.map(r=>r.id===id?{...r,...patch}:r));
 return <section className="space-y-3 rounded-2xl border border-white/10 p-3"><h3 className="font-semibold">{t('Referencias fotográficas','Photo references')}</h3><p className="text-xs opacity-70">{t('Fotos privadas del lugar y sus ambientes para Echo Image.','Private location and room photos for Echo Image.')}</p>{onChange&&<><label className="block text-sm">{uploading?t('Subiendo…','Uploading…'):t('Agregar fotos','Add photos')}<input type="file" className="block w-full text-xs" multiple accept="image/jpeg,image/png,image/webp" disabled={uploading||busy||refs.length>=16} onChange={e=>{void upload(e.target.files);e.target.value='';}}/></label><p className="text-xs opacity-60">{refs.length}/16 · {t('Guardá el lugar para confirmar.','Save the place to confirm.')}</p></>}{error&&<p role="alert" className="text-sm text-rose-400">{error}</p>}{!refs.length&&!onChange&&<p className="text-xs opacity-60">{t('Sin fotos todavía. Editá el lugar para agregarlas.','No photos yet. Edit this place to add them.')}</p>}<div className={onChange?'space-y-3':'grid grid-cols-2 gap-2'}>{refs.map(r=><figure key={r.id} className="space-y-2"><img className="aspect-[4/3] w-full rounded-xl object-cover" src={resolve(r.mediaRef)||undefined} loading="lazy" alt={r.room||place.name}/>{onChange?<fieldset disabled={uploading||busy} className="space-y-2"><select className={field} aria-label={t('Ambiente','Room')} value={r.room} onChange={e=>update(r.id,{room:e.target.value})}><option value="">{t('Todo el lugar','Entire place')}</option>{[...new Set((place.rooms??[]).map(x=>x.trim()).filter(Boolean))].map(room=><option key={room}>{room}</option>)}</select><select className={field} aria-label={t('Luz','Light')} value={r.light} onChange={e=>update(r.id,{light:e.target.value as WorldPhotoReference['light']})}>{(['any','day','evening','night'] as const).map((v,i)=><option key={v} value={v}>{(es?['Cualquier luz','Día','Atardecer','Noche']:['Any light','Day','Evening','Night'])[i]}</option>)}</select><input className={field} maxLength={80} value={r.angle} placeholder={t('Ángulo, ej. espejo','Angle, e.g. mirror')} onChange={e=>update(r.id,{angle:e.target.value})}/><input className={field} maxLength={300} value={r.note} placeholder={t('Detalle visual','Visual note')} onChange={e=>update(r.id,{note:e.target.value})}/><button type="button" className="text-xs text-rose-400" onClick={()=>onChange(refs.filter(x=>x.id!==r.id))}>{t('Quitar referencia','Remove reference')}</button></fieldset>:<figcaption className="text-xs opacity-70">{[r.room,r.angle,r.light==='any'?'':r.light].filter(Boolean).join(' · ')}</figcaption>}</figure>)}</div></section>;
}
