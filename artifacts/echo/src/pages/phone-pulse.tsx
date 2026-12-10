import { useEffect, useRef, useState, type FormEvent } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { ArrowLeft, Heart, Repeat2, MessageCircle, ImagePlus, Home, Search, UserRound, Plus, X, Pin, Pencil, Trash2, Sparkles, MapPin, Quote, RefreshCw } from 'lucide-react';
import { useSocial } from '@/store/social-store';
import { useMediaResolver, uploadPublicationImage } from '@/lib/media';
import type { Character } from '@/domain/types';

type Post={id:string;characterId:string;text:string;date?:string;parentId?:string;quoteId?:string;images?:string[];likedBy?:string[];repostedBy?:string[]};
type Profile={name?:string;handle?:string;bio?:string;location?:string;banner?:string;avatar?:string;pinnedId?:string};
type Data={posts:Post[];profiles:Record<string,Profile>;follows:Record<string,string[]>};
type Snapshot={revision:number;state:Data};
type Compose={text:string;images:string[];parentId?:string;quoteId?:string;editId?:string};
const empty:Data={posts:[],profiles:{},follows:{}};
const blank=():Compose=>({text:'',images:[]});
const border='border-[#2f3336]';
const blue='text-[#1d9bf0]';
const primary='rounded-full bg-[#1d9bf0] px-5 py-2 font-semibold text-white disabled:opacity-40';
const outline='rounded-full border border-[#536471] px-4 py-2 text-sm font-semibold disabled:opacity-40';
const field='w-full min-w-0 rounded-lg border border-[#2f3336] bg-[#16181c] p-3 text-white placeholder:text-[#71767b]';
export default function PhonePulse({account,es,universeId,legacyKey,onExit}:{account:Character;es:boolean;universeId:string;legacyKey:string;onExit:()=>void}){
  const {state:universe}=useSocial();
  const resolve=useMediaResolver();
  const [snapshot,setSnapshot]=useState<Snapshot>({revision:0,state:empty});
  const [loaded,setLoaded]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [page,setPage]=useState<'feed'|'profile'|'search'|'thread'|'people'>('feed');
  const [feed,setFeed]=useState<'all'|'following'>('following');
  const [profileId,setProfileId]=useState(account.id);
  const [peopleMode,setPeopleMode]=useState<'following'|'followers'>('following');
  const [tab,setTab]=useState<'posts'|'replies'|'media'|'likes'>('posts');
  const [thread,setThread]=useState('');
  const [query,setQuery]=useState('');
  const [composer,setComposer]=useState<Compose|null>(null);
  const [editing,setEditing]=useState<Profile|null>(null);
  const [direction,setDirection]=useState('');
  const [ai,setAI]=useState(false);
  const [working,setWorking]=useState(false);
  const alive=useRef(true);
  const lock=useRef(false);
  const state=snapshot.state;
  const actor=account.id;
  const people=universe.characters.filter(c=>!c.archived);
  const person=(id:string)=>people.find(c=>c.id===id);
  const profile=(id:string)=>state.profiles[id]??{};
  const name=(id:string)=>profile(id).name||person(id)?.name||'';
  const handle=(id:string)=>profile(id).handle||person(id)?.handle||id;
  const tr=(a:string,b:string)=>es?a:b;
  const media=(ref?:string)=>ref?resolve(ref):'';
  const api='/api/character-phone/pulse';
  async function refresh(){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{
      let result=await customFetch<Snapshot>(api+'?'+new URLSearchParams({universeId}),{responseType:'json'});
      if(result.revision===0){
        let legacy:Post[]=[];
        try{const raw=JSON.parse(localStorage.getItem(legacyKey)??'[]');if(Array.isArray(raw))legacy=raw.filter(p=>p&&typeof p.id==='string'&&typeof p.text==='string'&&universe.characters.some(c=>c.id===p.characterId));}catch{/* keep old storage */}
        if(legacy.length)result=await customFetch<Snapshot>(api,{method:'PUT',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,revision:0,state:{...empty,posts:legacy}})});
      }
      if(alive.current){setSnapshot(result);setLoaded(true);}
    }catch{if(alive.current)setError(tr('No se pudo cargar Pulse. Tocá actualizar para reintentar.','Could not load Pulse. Tap refresh to retry.'));}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  useEffect(()=>{alive.current=true;void refresh();return()=>{alive.current=false;};},[universeId]);
  async function save(next:Data){
    if(!loaded||lock.current)return false;
    lock.current=true;setBusy(true);setError('');
    const previous=snapshot;setSnapshot({...snapshot,state:next});
    try{
      const result=await customFetch<Snapshot>(api,{method:'PUT',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,revision:snapshot.revision,state:next})});
      if(alive.current)setSnapshot(result);
      return true;
    }catch{if(alive.current)setSnapshot(previous);if(alive.current)setError(tr('No se guardó el cambio. Actualizá Pulse y reintentá; tu borrador sigue abierto.','Change not saved. Refresh Pulse and retry; your draft remains open.'));return false;}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  function showProfile(id:string){setProfileId(id);setTab('posts');setPage('profile');setEditing(null);}
  function compose(c:Compose=blank()){setComposer(c);setDirection('');setAI(false);setError('');}
  const updatePost=(id:string,fn:(p:Post)=>Post)=>save({...state,posts:state.posts.map(p=>p.id===id?fn(p):p)});
  const toggle=(ids:string[]|undefined,id:string)=>ids?.includes(id)?ids.filter(x=>x!==id):[...(ids??[]),id];
  async function publish(e:FormEvent){
    e.preventDefault();if(!composer||working||busy||(!composer.text.trim()&&!composer.images.length))return;
    const c=composer;
    const next=c.editId?state.posts.map(p=>p.id===c.editId&&p.characterId===actor?{...p,text:c.text.trim(),images:c.images}:p):[{id:crypto.randomUUID(),characterId:actor,text:c.text.trim(),date:new Date().toISOString(),images:c.images,...(c.parentId?{parentId:c.parentId}:{}),...(c.quoteId?{quoteId:c.quoteId}:{})},...state.posts];
    if(await save({...state,posts:next}))setComposer(null);
  }
  async function addPhotos(files:FileList|null){
    if(!files||!composer||working)return;
    setWorking(true);setError('');
    try{const list=await Promise.all(Array.from(files).slice(0,4-composer.images.length).map(uploadPublicationImage));if(alive.current)setComposer(c=>c?{...c,images:[...c.images,...list].slice(0,4)}:c);}
    catch{setError(tr('No se pudieron subir las fotos.','Could not upload photos.'));}
    finally{setWorking(false);}
  }
  async function draft(){
    if(!composer||working)return;
    setWorking(true);setError('');
    try{const target=state.posts.find(p=>p.id===(composer.parentId??composer.quoteId));const r=await customFetch<{text:string}>('/api/character-phone/draft',{method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,characterId:actor,kind:'pulse',draft:composer.text,direction,replyContext:target?.text??''})});if(alive.current)setComposer(c=>c?{...c,text:r.text}:c);}
    catch{setError(tr('No se pudo generar el post con IA.','Could not generate post with AI.'));}
    finally{setWorking(false);}
  }
  function avatar(id:string,size='size-11'){
    const ref=profile(id).avatar||person(id)?.avatar;
    return <span className={size+' shrink-0 overflow-hidden rounded-full bg-[#2f3336] grid place-items-center'}>{ref?<img src={media(ref)||undefined} className="h-full w-full object-cover" alt=""/>:<UserRound size={20} className="text-[#71767b]"/>}</span>;
  }
  function date(p:Post){
    if(!p.date)return '';
    const d=new Date(p.date);if(!Number.isFinite(d.getTime()))return '';
    const min=Math.max(0,Math.floor((Date.now()-d.getTime())/60000));
    return min<1?tr('ahora','now'):min<60?min+'m':min<1440?Math.floor(min/60)+'h':new Intl.DateTimeFormat(es?'es-AR':'en-US',{month:'short',day:'numeric',...(d.getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})}).format(d);
  }
  function photoGrid(images:string[]){
    return <div className={'mt-3 grid overflow-hidden rounded-2xl border '+border+' '+(images.length>1?'grid-cols-2 gap-0.5':'grid-cols-1')}>{images.map((ref,i)=><img key={ref+i} src={media(ref)||undefined} alt="" loading="lazy" className={'w-full object-cover '+(images.length===1?'max-h-[480px]':'aspect-square')}/>)}</div>;
  }
  const posts=state.posts.filter(p=>person(p.characterId));
  function postCard(p:Post,pinned=false){
    const likes=p.likedBy??[],reposts=p.repostedBy??[];
    const target=posts.find(t=>t.id===(p.parentId??p.quoteId));
    const count=posts.filter(t=>t.parentId===p.id).length;
    const quotes=posts.filter(t=>t.quoteId===p.id).length;
    const own=p.characterId===actor;
    return <article key={p.id} className={'border-b '+border+' px-4 py-3'}>
      {pinned&&<p className="mb-2 flex items-center gap-2 pl-12 text-xs text-[#71767b]"><Pin size={14}/>{tr('Fijado','Pinned')}</p>}
      {page==='profile'&&profileId!==p.characterId&&reposts.includes(profileId)&&<p className="mb-2 flex items-center gap-2 pl-12 text-xs text-[#71767b]"><Repeat2 size={14}/>{name(profileId)} {tr('reposteó','reposted')}</p>}
      <div className="flex items-start gap-3">
        <button onClick={()=>showProfile(p.characterId)} className="shrink-0" aria-label={name(p.characterId)}>{avatar(p.characterId)}</button>
        <div className="min-w-0 flex-1">
          <button onClick={()=>showProfile(p.characterId)} className="flex max-w-full items-baseline gap-1 text-left text-[15px]"><strong className="truncate">{name(p.characterId)}</strong><span className="min-w-0 truncate text-[#71767b]">@{handle(p.characterId)}</span><span className="shrink-0 text-xs text-[#71767b]">· {date(p)}</span></button>
          {p.parentId&&<button className="mt-1 text-xs text-[#71767b]" onClick={()=>{if(target){setThread(target.id);setPage('thread');}}}>{tr('En respuesta a','Replying to')} <span className={blue}>@{target?handle(target.characterId):tr('post eliminado','deleted post')}</span></button>}
          <button className="mt-1 block w-full whitespace-pre-wrap break-words text-left text-[15px] leading-relaxed" onClick={()=>{setThread(p.id);setPage('thread');}}>{p.text}</button>
          {!!p.images?.length&&photoGrid(p.images)}
          {p.quoteId&&<button onClick={()=>{if(target){setThread(target.id);setPage('thread');}}} className={'mt-3 block w-full rounded-xl border '+border+' p-3 text-left text-sm'}>{target?<><strong>{name(target.characterId)}</strong> <span className="text-[#71767b]">@{handle(target.characterId)}</span><p className="mt-1 whitespace-pre-wrap break-words">{target.text}</p>{!!target.images?.length&&photoGrid(target.images)}</>:tr('Publicación no disponible','Post unavailable')}</button>}
          <div className="mt-3 flex items-center justify-between gap-2 text-[#71767b]">
            <button disabled={busy} onClick={()=>compose({...blank(),parentId:p.id})} className="flex items-center gap-1 text-xs" aria-label={tr('Responder','Reply')}><MessageCircle size={17}/>{count||''}</button>
            <button disabled={busy} aria-pressed={reposts.includes(actor)} onClick={()=>void updatePost(p.id,x=>({...x,repostedBy:toggle(x.repostedBy,actor)}))} className={'flex items-center gap-1 text-xs '+(reposts.includes(actor)?'text-[#00ba7c]':'')} aria-label={tr('Repostear','Repost')}><Repeat2 size={18}/>{reposts.length+quotes||''}</button>
            <button disabled={busy} onClick={()=>compose({...blank(),quoteId:p.id})} aria-label={tr('Citar','Quote')}><Quote size={16}/></button>
            <button disabled={busy} aria-pressed={likes.includes(actor)} onClick={()=>void updatePost(p.id,x=>({...x,likedBy:toggle(x.likedBy,actor)}))} className={'flex items-center gap-1 text-xs '+(likes.includes(actor)?'text-[#f91880]':'')} aria-label="Like"><Heart size={18} fill={likes.includes(actor)?'currentColor':'none'}/>{likes.length||''}</button>
          </div>
          {own&&<div className="mt-3 flex gap-4 text-[#71767b]">
            <button disabled={busy} aria-label={tr('Editar post','Edit post')} onClick={()=>compose({text:p.text,images:p.images??[],editId:p.id})}><Pencil size={15}/></button>
            {!p.parentId&&<button disabled={busy} aria-label={tr('Fijar post','Pin post')} onClick={()=>void save({...state,profiles:{...state.profiles,[actor]:{...profile(actor),pinnedId:profile(actor).pinnedId===p.id?undefined:p.id}}})}><Pin size={15} className={profile(actor).pinnedId===p.id?blue:''}/></button>}
            <button disabled={busy} aria-label={tr('Eliminar post','Delete post')} onClick={()=>{if(window.confirm(tr('¿Eliminar publicación?','Delete post?')))void save({...state,posts:state.posts.filter(x=>x.id!==p.id)});}}><Trash2 size={15}/></button>
          </div>}
        </div>
      </div>
    </article>;
  }
  const following=state.follows[actor]??[];
  const profileFollowing=state.follows[profileId]??[];
  const followers=Object.values(state.follows).filter(ids=>ids.includes(profileId)).length;
  const ownProfile=profileId===actor;
  const currentProfile=profile(profileId);
  const pinned=posts.find(p=>p.id===currentProfile.pinnedId&&p.characterId===profileId);
  const profilePosts=posts.filter(p=>tab==='likes'?p.likedBy?.includes(profileId):tab==='media'?p.characterId===profileId&&p.images?.length:tab==='replies'?p.characterId===profileId&&!!p.parentId:p.characterId===profileId&&!p.parentId||p.repostedBy?.includes(profileId));
  const timeline=posts.filter(p=>!p.parentId&&(feed==='all'||p.characterId===actor||following.includes(p.characterId)||p.repostedBy?.some(id=>following.includes(id)||id===actor)));
  async function profileImage(field:'avatar'|'banner',file?:File){
    if(!file||working)return;setWorking(true);setError('');
    try{const ref=await uploadPublicationImage(file);setEditing(p=>p?{...p,[field]:ref}:p);}
    catch{setError(tr('No se pudo subir la imagen.','Could not upload image.'));}
    finally{setWorking(false);}
  }
  return <main data-phone-app="pulse" className="phone-v2-app phone-v2-pulse relative mx-auto min-h-[100dvh] max-w-[520px] bg-black pb-[max(80px,env(safe-area-inset-bottom))] pt-safe text-[#e7e9ea]">
    <header className={'sticky top-[env(safe-area-inset-top)] z-20 flex items-center gap-4 border-b '+border+' bg-black/95 px-4 py-2 phone-v2-app-header'}>
      <button aria-label={tr('Volver','Back')} onClick={()=>{if(composer&&!working){setComposer(null);return;}if(editing&&!working){setEditing(null);return;}if(working||busy)return;if(page==='people')setPage('profile');else if(page!=='feed')setPage('feed');else onExit();}}><ArrowLeft size={22}/></button>
      <div className="min-w-0 flex-1"><h1 className={`truncate ${page==='feed'&&!composer&&!editing?'echo-interface-wordmark':'text-xl font-display font-medium'}`}>{composer?tr('Nueva publicación','New post'):editing?tr('Editar perfil','Edit profile'):page==='profile'?name(profileId):page==='thread'?tr('Publicación','Post'):page==='search'?tr('Explorar','Explore'):page==='people'?(peopleMode==='following'?tr('Siguiendo','Following'):tr('Seguidores','Followers')):'Pulse'}</h1>{page==='feed'&&!composer&&<p className="text-xs text-[#71767b]">@{handle(actor)}</p>}</div>
      <button disabled={busy||working} onClick={()=>void refresh()} aria-label={tr('Actualizar','Refresh')} className="text-[#71767b]"><RefreshCw size={18}/></button>
      <button onClick={()=>{if(!composer&&!editing&&!working)showProfile(actor);}} aria-label={tr('Mi perfil','My profile')}>{avatar(actor,'size-9')}</button>
    </header>
    {error&&<p role="alert" className="px-4 py-3 text-sm text-rose-300">{error}</p>}
    {!loaded?<p className="p-6 text-sm text-[#71767b]">{busy?tr('Cargando Pulse…','Loading Pulse…'):tr('No se cargó el feed.','Feed not loaded.')}</p>:composer?<form onSubmit={publish} className="space-y-4 p-4">
      <div className="flex items-center justify-between"><button type="button" disabled={working||busy} onClick={()=>setComposer(null)}>{tr('Cancelar','Cancel')}</button><button className={primary} disabled={busy||working||(!composer.text.trim()&&!composer.images.length)}>{tr('Publicar','Post')}</button></div>
      <div className="flex gap-3">{avatar(actor)}<div className="min-w-0 flex-1">{(composer.parentId||composer.quoteId)&&<p className={'mb-2 text-sm '+blue}>{composer.parentId?tr('Respondiendo a','Replying to'):tr('Citando a','Quoting')} @{handle(posts.find(p=>p.id===(composer.parentId??composer.quoteId))?.characterId??'')}</p>}<textarea rows={5} maxLength={280} disabled={working||busy} value={composer.text} onChange={e=>setComposer({...composer,text:e.target.value})} placeholder={tr('¿Qué está pasando?','What is happening?')} className="w-full resize-none bg-transparent text-lg outline-none placeholder:text-[#71767b]"/><p className="text-right text-xs text-[#71767b]">{composer.text.length}/280</p></div></div>
      {!!composer.images.length&&<div className="grid grid-cols-2 gap-2">{composer.images.map((ref,i)=><div key={ref+i} className="relative"><img src={media(ref)||undefined} className="aspect-square w-full rounded-xl object-cover" alt=""/><button type="button" disabled={working||busy} onClick={()=>setComposer({...composer,images:composer.images.filter((_,n)=>n!==i)})} className="absolute right-1 top-1 rounded-full bg-black/80 p-2" aria-label={tr('Quitar imagen','Remove image')}><X size={16}/></button></div>)}</div>}
      <div className={'flex items-center gap-5 border-t '+border+' pt-3 '+blue}><label className="cursor-pointer"><ImagePlus size={23}/><input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" disabled={busy||working||composer.images.length>=4} onChange={e=>void addPhotos(e.target.files)}/></label><button type="button" disabled={busy||working} onClick={()=>setAI(v=>!v)} className="flex items-center gap-2 text-sm"><Sparkles size={18}/>{tr('Escribir con IA','Write with AI')}</button></div>
      {ai&&<div className="space-y-3"><input className={field} maxLength={300} disabled={working||busy} value={direction} onChange={e=>setDirection(e.target.value)} placeholder={tr('Tema o indicaciones','Topic or instructions')}/><button type="button" disabled={working||busy} onClick={()=>void draft()} className={outline+' '+blue}>{working?tr('Generando…','Generating…'):tr('Generar borrador','Generate draft')}</button></div>}
    </form>:editing?<form className="space-y-4 p-4" onSubmit={async e=>{e.preventDefault();if(!working&&await save({...state,profiles:{...state.profiles,[actor]:editing}}))setEditing(null);}}>
      <div className="relative h-36 overflow-hidden rounded-xl bg-[#333639]">{editing.banner&&<img src={media(editing.banner)||undefined} className="h-full w-full object-cover" alt=""/>}<label className="absolute inset-0 grid cursor-pointer place-items-center bg-black/20"><ImagePlus/><input className="sr-only" type="file" accept="image/*" disabled={busy||working} onChange={e=>void profileImage('banner',e.target.files?.[0])}/></label></div>
      <div className="flex items-center gap-3">{editing.avatar?<img src={media(editing.avatar)||undefined} className="size-16 rounded-full object-cover" alt=""/>:avatar(actor,'size-16')}<label className={outline}>{tr('Cambiar avatar','Change avatar')}<input type="file" accept="image/*" className="sr-only" disabled={busy||working} onChange={e=>void profileImage('avatar',e.target.files?.[0])}/></label></div>
      {(['name','handle','bio','location'] as const).map(k=><label key={k} className="block text-sm text-[#71767b]">{({name:tr('Nombre','Name'),handle:tr('Usuario','Username'),bio:'Bio',location:tr('Ubicación','Location')})[k]}<input className={field+' mt-1'} maxLength={k==='bio'?160:k==='handle'?40:80} pattern={k==='handle'?'[A-Za-z0-9_.]+':undefined} value={editing[k]??''} onChange={e=>setEditing({...editing,[k]:k==='handle'?e.target.value.replace(/[^a-zA-Z0-9_.]/g,'')||undefined:e.target.value})}/></label>)}
      <button className={primary} disabled={busy||working}>{tr('Guardar perfil','Save profile')}</button>
    </form>:page==='profile'?<>
      <div className="h-36 bg-[#333639]">{currentProfile.banner&&<img src={media(currentProfile.banner)||undefined} className="h-full w-full object-cover" alt=""/>}</div>
      <div className="px-4 pb-4"><div className="flex items-start justify-between"><div className="-mt-10 rounded-full border-4 border-black">{avatar(profileId,'size-24')}</div>{ownProfile?<button disabled={busy} onClick={()=>setEditing({...currentProfile,name:name(actor),handle:handle(actor),bio:currentProfile.bio??account.bio??'',location:currentProfile.location??account.location??''})} className={outline+' mt-3'}>{tr('Editar perfil','Edit profile')}</button>:<button disabled={busy} className={(following.includes(profileId)?outline:primary)+' mt-3'} onClick={()=>void save({...state,follows:{...state.follows,[actor]:toggle(following,profileId)}})}>{following.includes(profileId)?tr('Siguiendo','Following'):tr('Seguir','Follow')}</button>}</div>
      <h2 className="mt-2 text-xl font-extrabold">{name(profileId)}</h2><p className="text-sm text-[#71767b]">@{handle(profileId)}</p><p className="mt-3 whitespace-pre-wrap break-words text-sm">{currentProfile.bio??person(profileId)?.bio??''}</p>
      {(currentProfile.location??person(profileId)?.location)&&<p className="mt-2 flex items-center gap-1 text-sm text-[#71767b]"><MapPin size={15}/>{currentProfile.location??person(profileId)?.location}</p>}
      <div className="mt-3 flex gap-4 text-sm text-[#71767b]"><button onClick={()=>{setPeopleMode('following');setPage('people');}}><strong className="text-white">{profileFollowing.length}</strong> {tr('Siguiendo','Following')}</button><button onClick={()=>{setPeopleMode('followers');setPage('people');}}><strong className="text-white">{followers}</strong> {tr('Seguidores','Followers')}</button></div></div>
      <div className={'flex border-b '+border}>{(['posts','replies','media','likes'] as const).map(t=><button key={t} onClick={()=>setTab(t)} className={'min-w-0 flex-1 border-b-[3px] px-1 py-3 text-xs font-semibold '+(t===tab?'border-[#1d9bf0] text-white':'border-transparent text-[#71767b]')}>{({posts:'Posts',replies:tr('Respuestas','Replies'),media:tr('Fotos','Media'),likes:'Likes'})[t]}</button>)}</div>
      {tab==='posts'&&pinned&&postCard(pinned,true)}{profilePosts.filter(p=>!(tab==='posts'&&p.id===pinned?.id)).map(p=>postCard(p))}{!profilePosts.length&&!pinned&&<p className="p-6 text-[#71767b]">{tr('Todavía no hay publicaciones acá.','Nothing to see here yet.')}</p>}
    </>:page==='people'?<section className="px-4 py-3">{people.filter(c=>peopleMode==='following'?profileFollowing.includes(c.id):(state.follows[c.id]??[]).includes(profileId)).map(c=><button key={c.id} onClick={()=>showProfile(c.id)} className="flex w-full items-center gap-3 border-b border-white/10 py-3 text-left">{avatar(c.id)}<span className="min-w-0 flex-1"><strong className="block truncate">{name(c.id)}</strong><span className="block truncate text-xs text-[#71767b]">@{handle(c.id)}</span></span></button>)}{!(peopleMode==='following'?profileFollowing.length:followers)&&<p className="py-8 text-center text-sm text-[#71767b]">{tr('Todavía no hay cuentas.','No accounts yet.')}</p>}</section>:page==='search'?<div className="space-y-2 p-4"><input type="search" className={field+' rounded-full'} aria-label={tr('Buscar personas o posts','Search people or posts')} value={query} onChange={e=>setQuery(e.target.value)} placeholder={tr('Buscar personas o posts','Search people or posts')}/>{people.filter(c=>(name(c.id)+' '+handle(c.id)).toLowerCase().includes(query.toLowerCase())).map(c=><button key={c.id} onClick={()=>showProfile(c.id)} className="flex w-full items-center gap-3 py-2 text-left">{avatar(c.id)}<span><strong>{name(c.id)}</strong><span className="block text-sm text-[#71767b]">@{handle(c.id)}</span></span></button>)}{query.trim()&&posts.filter(p=>p.text.toLowerCase().includes(query.toLowerCase())).map(p=>postCard(p))}</div>:page==='thread'?<>{posts.filter(p=>p.id===thread).map(p=>postCard(p))}{posts.filter(p=>p.parentId===thread).map(p=>postCard(p))}</>:<>
      <div className="phone-v2-pulse-intro flex items-center gap-3 px-4 py-3"><button onClick={()=>showProfile(actor)} aria-label={tr('Mi perfil','My profile')}>{avatar(actor)}</button><button disabled={busy} onClick={()=>compose()} className="min-w-0 flex-1 rounded-2xl px-3 py-2 text-left"><strong className="block text-sm">{tr('Compartí algo…','Share something…')}</strong><span className="block text-xs text-[#71767b]">{tr('Contale a tus seguidores qué tenés en mente.','Tell your followers what is on your mind.')}</span></button><button disabled={busy} onClick={()=>compose()} aria-label={tr('Escribir','Write')}><Pencil size={19}/></button></div>
      <div className={'flex border-b '+border}>{(['all','following'] as const).map(t=><button key={t} onClick={()=>setFeed(t)} className={'flex-1 border-b-[3px] py-3 text-sm font-semibold '+(feed===t?'border-[#1d9bf0] text-white':'border-transparent text-[#71767b]')}>{t==='all'?tr('Para ti','For you'):tr('Siguiendo','Following')}</button>)}</div>
      {timeline.map(p=>postCard(p))}{!timeline.length&&<div className="p-8 text-center"><h2 className="text-xl font-semibold">{tr('Tu inicio todavía está en silencio.','Your feed is quiet for now.')}</h2><p className="mt-2 text-sm text-[#71767b]">{tr('Publicá algo o seguí a otros personajes para empezar.','Post something or follow other characters to get started.')}</p><button disabled={busy} className={primary+' mt-4'} onClick={()=>compose()}>{tr('Compartí tu primer pulse','Share your first pulse')}</button></div>}
    </>}
    {loaded&&!composer&&!editing&&<><button disabled={busy} onClick={()=>compose()} className="fixed bottom-[max(82px,calc(env(safe-area-inset-bottom)+70px))] right-[max(16px,calc((100vw-520px)/2+16px))] z-20 grid size-14 place-items-center rounded-full bg-[#1d9bf0] text-white shadow-lg" aria-label={tr('Nuevo post','New post')}><Plus size={28}/></button><nav className={'fixed bottom-0 left-1/2 z-20 flex w-full max-w-[520px] -translate-x-1/2 justify-around border-t '+border+' bg-black px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3'}><button onClick={()=>setPage('feed')} aria-label={tr('Inicio','Home')} className={page==='feed'?blue:''}><Home size={25}/></button><button onClick={()=>setPage('search')} aria-label={tr('Explorar','Explore')} className={page==='search'?blue:''}><Search size={25}/></button><button onClick={()=>showProfile(actor)} aria-label={tr('Perfil','Profile')} className={page==='profile'?blue:''}><UserRound size={25}/></button></nav></>}
  </main>;
}
