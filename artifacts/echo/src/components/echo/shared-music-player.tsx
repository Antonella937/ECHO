import { useEffect, useRef, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { Music2, X } from 'lucide-react';
import { MusicTrackDetails, type TrackDetails } from './music-track-details';
import { useLanguage } from '@/lib/i18n';
import { musicDetailsText } from '@/lib/music-details-translations';

type SharedDetails={title:string;artistName?:string|null;trackDetails?:TrackDetails|null;coverAvailable?:boolean;artistBio?:string|null;artistLogoAvailable?:boolean;portraitNames?:string[]};
export function SharedMusicPlayer({trackId}:{trackId:string}){
  const language=useLanguage();const tr=(es:string,en:string)=>musicDetailsText(language,es,en);
  const [url,setUrl]=useState(''),[error,setError]=useState(false),[details,setDetails]=useState<SharedDetails|null>(null);
  const [images,setImages]=useState<Record<string,string>>({}),[expanded,setExpanded]=useState(false),[elapsed,setElapsed]=useState(0);
  const audio=useRef<HTMLAudioElement>(null);
  const base='/api/music/published/'+encodeURIComponent(trackId);
  useEffect(()=>{
    let active=true;const urls:string[]=[];setUrl('');setError(false);setDetails(null);setImages({});setElapsed(0);setExpanded(false);
    async function loadBlob(endpoint:string,key:string,type:string){const blob=await customFetch<Blob>(endpoint,{responseType:'blob'});if(!active)return;if(!blob.size||!blob.type.startsWith(type))throw Error('INVALID_MEDIA');const objectUrl=URL.createObjectURL(blob);urls.push(objectUrl);if(key==='audio')setUrl(objectUrl);else setImages(old=>({...old,[key]:objectUrl}));}
    void loadBlob(base+'/audio','audio','audio/').catch(()=>{if(active)setError(true);});
    void customFetch<SharedDetails>(base+'/details',{responseType:'json'}).then(data=>{if(!active)return;setDetails(data);if(data.coverAvailable)void loadBlob(base+'/artwork?kind=cover','cover','image/').catch(()=>{});if(data.artistLogoAvailable)void loadBlob(base+'/artist-logo','logo','image/').catch(()=>{});for(const name of (data.portraitNames||[]).slice(0,40))void loadBlob(base+'/artwork?kind=portrait&name='+encodeURIComponent(name),'portrait:'+name,'image/').catch(()=>{});}).catch(()=>{});
    return()=>{active=false;urls.forEach(URL.revokeObjectURL);};
  },[base]);
  return <div className="w-full min-w-0 space-y-2">
    {details&&<div className="flex items-center gap-3"><div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-secondary">{images.cover?<img src={images.cover} alt={details.title} className="h-full w-full object-cover"/>:<Music2/>}</div><div className="min-w-0"><p className="font-semibold text-sm break-words">{details.title}</p><p className="text-xs text-muted-foreground">{details.artistName||'ECHO Music'}</p></div></div>}
    {error?<p role="alert" className="text-xs text-destructive">{tr('No se pudo cargar la canción.','Could not load the track.')}</p>:url?<audio ref={audio} controls preload="metadata" className="w-full max-w-64" src={url} onTimeUpdate={e=>setElapsed(e.currentTarget.currentTime)}/>:<p className="text-xs text-muted-foreground">{tr('Cargando audio…','Loading audio…')}</p>}
    {details&&<button type="button" onClick={()=>setExpanded(v=>!v)} className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold">{expanded?tr('Cerrar','Close'):tr('Ver canción','View track')}</button>}
    {expanded&&details&&<div className="rounded-xl bg-[#100d12] p-3 text-white space-y-3"><div className="flex items-center justify-between"><p className="font-bold">{details.title}</p><button type="button" aria-label={tr('Cerrar','Close')} onClick={()=>setExpanded(false)}><X className="h-5 w-5"/></button></div>{images.cover&&<img src={images.cover} alt={details.title} className="mx-auto max-h-72 w-full object-contain rounded-lg"/>}<MusicTrackDetails title={details.title} details={details.trackDetails} artist={details.artistName||'ECHO Music'} cover={images.logo} artistBio={details.artistBio} dnaImage={name=>images['portrait:'+name.trim().toLowerCase()]||''} elapsed={elapsed} seek={time=>{if(audio.current&&Number.isFinite(audio.current.duration)){audio.current.currentTime=Math.min(time,audio.current.duration);setElapsed(audio.current.currentTime);}}} es={language==='es'} related={[]} onRelated={()=>{}}/></div>}
  </div>;
}
