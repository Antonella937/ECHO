import { useEffect, useMemo, useRef, useState } from 'react';
import { Music2, ChevronDown, ChevronUp } from 'lucide-react';
import { useLanguage } from '@/lib/i18n';
import { musicDetailsText } from '@/lib/music-details-translations';

export type TrackDetails = { lyrics: string; about: string; artistBio: string; credits: string; trivia: string };
export const emptyTrackDetails = (): TrackDetails => ({ lyrics: '', about: '', artistBio: '', credits: '', trivia: '' });

export function parseLyrics(value: string) {
  const lines: { text: string; time: number | null }[] = [];
  for (const row of value.split(/\r?\n/)) {
    const text = row.replace(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g, '').trim();
    if (!text || /^\[[a-z]+:/i.test(text)) continue;
    const stamps = [...row.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) lines.push({text,time:null});
    else for (const stamp of stamps) {
      if (Number(stamp[2]) >= 60) continue;
      lines.push({text,time:Number(stamp[1])*60+Number(stamp[2])+Number('0.'+(stamp[3]||'0'))});
    }
  }
  const synced = lines.length > 0 && lines.every(line => line.time !== null);
  if (synced) lines.sort((a,b) => a.time!-b.time!);
  const timed=lines.filter(line=>line.time!==null).length;
  return {lines,synced,timed};
}

export type MusicContributor = { name:string; roles:string; image?:string };
export function parseMusicCredits(credits:string,artist:string):MusicContributor[]{
  const people=new Map<string,MusicContributor>();
  for(const row of credits.split(/\r?\n/)){
    const match=row.trim().match(/^(.+?)\s+(?:—|–|-)\s+(.+)$/);if(!match)continue;
    const name=match[1].trim(),roles=match[2].trim(),key=name.toLocaleLowerCase();
    if(!name||!roles||key===artist.trim().toLocaleLowerCase())continue;
    const previous=people.get(key);people.set(key,{name,roles:previous?Array.from(new Set([...previous.roles.split(',').map(x=>x.trim()),...roles.split(',').map(x=>x.trim())])).join(', '):roles});
  }
  return [...people.values()];
}
export function MusicTrackDetails({details, artist, cover, artistBio, editArtist, elapsed, seek, edit, es, related, onRelated, contributorImage, title, syncLyrics, syncing, syncNote, dnaImage, editDna}: {
  details?: TrackDetails | null; dnaImage?:(name:string)=>string; editDna?:()=>void; syncLyrics?:()=>void; syncing?:boolean; syncNote?:string; artist:string; title:string; contributorImage?:(name:string)=>string; cover?:string; artistBio?:string|null; editArtist?:()=>void; elapsed:number; seek:(time:number)=>void;
  edit?:(section?:keyof TrackDetails)=>void; es:boolean; related:{id:string;title:string;durationSeconds:number}[]; onRelated:(id:string)=>void;
}) {
  const data = details ?? emptyTrackDetails();
  const {lines,synced,timed} = useMemo(()=>parseLyrics(data.lyrics),[data.lyrics]);
  const candidate=lines.reduce((index,line,i)=>line.time!==null&&line.time<=elapsed?i:index,-1);
  const active=candidate>=0&&(!synced&&lines[candidate+1]?.time===null&&elapsed-lines[candidate].time!>5)?-1:candidate;
  const scroll = useRef<HTMLDivElement>(null);
  const activeLine = useRef<HTMLButtonElement>(null);
  const [expanded,setExpanded] = useState(false);
  const [dnaExpanded,setDnaExpanded]=useState(false);
  const [triviaOpen,setTriviaOpen]=useState(false);
  const [revealed,setRevealed]=useState<number[]>([]);
  const quiz=data.trivia.split(/\r?\n/).map(line=>line.split('|').map(x=>x.trim())).filter(pair=>pair.length===2&&pair.every(Boolean));
  useEffect(()=> {
    const parent=scroll.current,child=activeLine.current;
    if(!parent||!timed)return;
    if(active<0){if(elapsed< (lines.find(line=>line.time!==null)?.time??0))parent.scrollTo({top:0,behavior:'auto'});return;}
    if(!child)return;
    // Both rectangles use the same viewport coordinates; only move the lyric container.
    const target=parent.scrollTop+child.getBoundingClientRect().top-parent.getBoundingClientRect().top-parent.clientHeight/3;
    const top=Math.min(Math.max(0,target),Math.max(0,parent.scrollHeight-parent.clientHeight));
    if(Math.abs(parent.scrollTop-top)>2)parent.scrollTo({top,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  },[active,expanded,timed,lines]);
  const language=useLanguage();
  const tr = (a:string,b:string)=>musicDetailsText(language,a,b);
  const card = 'rounded-2xl bg-[#25212f] p-5 space-y-3';
  const heading = 'text-lg font-bold';
  const editButton=(section:keyof TrackDetails)=>edit&&<button type="button" onClick={()=>edit(section)} className="text-xs font-semibold text-violet-300">{tr('Editar','Edit')}</button>;
  const contributors:MusicContributor[]=[{name:artist,roles:tr('Artista principal','Primary artist'),image:dnaImage?.(artist)||cover},...parseMusicCredits(data.credits,artist).map(person=>({...person,image:dnaImage?.(person.name)||contributorImage?.(person.name)}))];
  return <div className="space-y-4 pb-6">
    <section className="rounded-2xl bg-[#5b3b85] p-5 space-y-3">
      <header className="flex items-center justify-between gap-3"><h2 className={heading}>{tr('Letra','Lyrics')}</h2><button type="button" onClick={()=>setExpanded(!expanded)} aria-label={tr('Expandir letra','Expand lyrics')}>{expanded?<ChevronUp/>:<ChevronDown/>}</button></header>
      {lines.length ? <><div ref={scroll} className={'relative space-y-4 overflow-y-auto overscroll-contain scroll-smooth '+(expanded?'max-h-[70dvh]':'max-h-72')} aria-label={tr('Letra de la canción','Song lyrics')}>
        {lines.map((line,i)=><button key={i} ref={i===active?activeLine:undefined} aria-current={i===active?'true':undefined} type="button" disabled={line.time===null} onClick={()=>line.time!==null&&seek(line.time)} className={'block w-full text-left text-xl font-bold leading-snug transition-colors duration-200 '+(timed?(i===active?'text-white':'text-white/40'):'text-white')}>{line.text}</button>)}
      </div><p className="text-xs text-white/70">{synced?tr('Sincronizada con el audio','Synced to audio'):timed?tr('Sincronización parcial','Partially synced')+' · '+timed+'/'+lines.length:tr('Letra sin tiempos','Unsynced lyrics')}</p></>:<p className="text-sm text-white/75">{tr('Todavía no hay letra guardada.','No lyrics saved yet.')}</p>}
      {syncLyrics&&!synced&&<button type="button" disabled={syncing} onClick={syncLyrics} className="w-full rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-[#4c3469] disabled:opacity-50">{syncing?tr('Analizando el audio…','Analyzing audio…'):tr('Sincronizar y guardar letra','Sync and save lyrics')}</button>}{syncNote&&<p role="status" className="text-xs text-white/85">{syncNote}</p>}
      {edit&&<button type="button" onClick={()=>edit('lyrics')} className="rounded-full border border-white/40 px-3 py-1.5 text-xs font-semibold">{tr('Editar letra','Edit lyrics')}</button>}
    </section>
    <section className="rounded-2xl bg-gradient-to-br from-[#4c3469] to-[#272032] p-5 space-y-4"><div className="flex items-center justify-between"><h2 className={heading}>ECHO Song DNA</h2>{editDna?<button type="button" onClick={editDna} className="text-xs font-semibold text-violet-300">{tr('Editar fotos','Edit photos')}</button>:editButton('credits')}</div><div className={dnaExpanded?'grid grid-cols-2 gap-x-4 gap-y-6':'flex gap-5 overflow-x-auto snap-x snap-mandatory pb-3'}>{contributors.map((person,i)=><div key={person.name} className={dnaExpanded?'min-w-0 text-center':'w-[calc(50%-10px)] min-w-[calc(50%-10px)] snap-start text-center'}><div className="mx-auto aspect-square w-full max-w-36 overflow-hidden rounded-full bg-[#332449] grid place-items-center">{person.image?<img src={person.image} alt={person.name} className={'h-full w-full rounded-full '+(i===0&&!dnaImage?.(person.name)?'object-contain p-2':'object-cover')}/>:<span className="text-4xl font-bold text-white/80">{person.name.trim().charAt(0).toUpperCase()}</span>}</div><p className="mt-3 font-semibold text-sm break-words">{person.name}</p><p className="mt-1 text-xs leading-relaxed text-white/70">{person.roles}</p></div>)}</div><div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="font-bold text-xl break-words">{title}</p><p className="mt-1 text-sm text-white/70">{contributors.length} {tr(contributors.length===1?'contribuidor':'contribuidores',contributors.length===1?'contributor':'contributors')}</p></div>{contributors.length>2&&<button type="button" onClick={()=>setDnaExpanded(value=>!value)} className="shrink-0 rounded-full border border-white/40 px-4 py-2 text-sm font-semibold">{dnaExpanded?tr('Ver menos','Show less'):tr('Explorar','Explore')}</button>}</div><p className="text-sm text-white/65">{tr('Descubrí a las personas detrás de la canción.','Discover the people behind the song.')}</p>{contributors.length===1&&data.credits&&<p className="whitespace-pre-wrap text-xs text-white/70">{data.credits}</p>}</section>
    <section className={card}><div className="flex items-center justify-between"><h2 className={heading}>{tr('Acerca del artista','About the artist')}</h2>{editArtist&&<button type="button" onClick={editArtist} className="text-xs font-semibold text-violet-300">{tr('Editar','Edit')}</button>}</div>{cover?<img src={cover} alt={tr('Logo del artista','Artist logo')} className="h-36 w-full rounded-xl object-contain bg-black/25"/>:<div className="grid h-28 place-items-center rounded-xl bg-black/20"><Music2 className="h-8 w-8 text-violet-300"/>{editArtist&&<button type="button" onClick={editArtist} className="text-xs text-violet-300">{tr('Subir logo','Upload logo')}</button>}</div>}<p className="text-xl font-bold">{artist}</p><p className="whitespace-pre-wrap text-sm text-white/75">{artistBio||tr('Biografía todavía no disponible.','Artist bio not available yet.')}</p></section>
    <section className={card}><div className="flex items-center justify-between"><h2 className={heading}>{tr('Trivia musical','Music trivia')}</h2>{editButton('trivia')}</div>{quiz.length ? <><p className="text-sm text-white/75">{tr('¿Qué tan bien conocés a','How well do you know')} {artist}?</p><button type="button" onClick={()=>{setTriviaOpen(!triviaOpen);setRevealed([]);}} className="rounded-full border border-white/40 px-4 py-2 text-sm font-semibold">{triviaOpen?tr('Cerrar trivia','Close trivia'):tr('Jugar trivia','Play trivia')}</button>{triviaOpen&&quiz.map(([question,answer],i)=><div key={i} className="space-y-2 rounded-xl bg-white/5 p-3"><p className="text-sm font-semibold">{question}</p>{revealed.includes(i)?<p className="text-sm text-violet-200">{answer}</p>:<button type="button" onClick={()=>setRevealed(old=>[...old,i])} className="text-xs font-semibold text-violet-300">{tr('Ver respuesta','Reveal answer')}</button>}</div>)}</>:<p className="whitespace-pre-wrap text-sm text-white/75">{data.trivia||tr('Todavía no hay curiosidades guardadas.','No trivia saved yet.')}</p>}</section>
    <section className={card}><div className="flex items-center justify-between"><h2 className={heading}>{tr('Acerca de esta canción','About this song')}</h2>{editButton('about')}</div><p className="whitespace-pre-wrap text-sm text-white/75">{data.about||tr('Todavía no hay información editorial de la canción.','No editorial notes for this song yet.')}</p></section>
    <section className={card}><div className="flex items-center justify-between"><h2 className={heading}>{tr('Créditos','Credits')}</h2>{edit&&<button type="button" onClick={()=>edit('credits')} className="text-xs font-semibold text-violet-300">{tr('Editar','Edit')}</button>}</div><p className="font-semibold">{artist}</p><p className="text-xs text-white/60">{tr('Artista principal','Main artist')}</p>{data.credits&&<p className="whitespace-pre-wrap text-sm text-white/80">{data.credits}</p>}</section>
    <section className={card}><h2 className={heading}>{tr('Explorá','Explore')} {artist}</h2>{related.length?related.map(track=><button type="button" key={track.id} onClick={()=>onRelated(track.id)} className="flex w-full items-center gap-3 rounded-xl bg-white/5 p-3 text-left"><Music2 className="h-5 w-5 shrink-0 text-violet-300"/><span className="min-w-0 flex-1 truncate text-sm">{track.title}</span></button>):<p className="text-sm text-white/60">{tr('No hay más canciones de este artista en tu biblioteca.','No more tracks by this artist in your library.')}</p>}</section>
  </div>;
}
