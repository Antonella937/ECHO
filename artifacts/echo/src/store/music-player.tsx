import {createContext,useContext,useEffect,useRef,useState,useCallback,type ReactNode} from 'react';
import {customFetch} from '@workspace/api-client-react';
import {useUser} from '@clerk/react';
import {useSocial} from '@/store/social-store';
import {useMediaResolver} from '@/lib/media';
import {useLocation} from 'wouter';
import {Music2,Play,Pause,SkipForward,X} from 'lucide-react';

export type MusicTrack={id:string;title:string;artistName?:string|null;coverPath?:string|null;characterId:string;status:string;audioPath?:string|null};
type Session={track:MusicTrack;actor:string;universe:string;url:string};
type Player={session:Session|null;playing:boolean;elapsed:number;duration:number;loading:string|null;error:string;shuffle:boolean;repeat:boolean;setShuffle:(v:boolean)=>void;setRepeat:(v:boolean)=>void;load:(track:MusicTrack,actor:string,queue:MusicTrack[],autoplay?:boolean)=>Promise<boolean>;toggle:()=>void;skip:(direction:number)=>void;seek:(time:number)=>void;stop:()=>void;element:()=>HTMLAudioElement|null};
const Context=createContext<Player|null>(null);
export function useMusicPlayer(){const p=useContext(Context);if(!p)throw Error('MUSIC_PLAYER_MISSING');return p;}
export function MusicPlayerProvider({children}:{children:ReactNode}){
 const {universeId,me,state}=useSocial();const {user}=useUser();const [route]=useLocation();const owner=useRef(user?.id??'');owner.current=user?.id??'';const routeRef=useRef(route);routeRef.current=route;const [session,setSession]=useState<Session|null>(null);const [playing,setPlaying]=useState(false);const [elapsed,setElapsed]=useState(0);const [duration,setDuration]=useState(0);const [loading,setLoading]=useState<string|null>(null);const [error,setError]=useState('');const [shuffle,setShuffle]=useState(false);const [repeat,setRepeat]=useState(false);
 const audio=useRef<HTMLAudioElement|null>(null),current=useRef<Session|null>(null),queue=useRef<MusicTrack[]>([]),request=useRef(0),pending=useRef<AbortController|null>(null),alive=useRef(true),scope=useRef({universeId,actor:me.id}),activeCharacters=useRef<string[]>([]),options=useRef({shuffle,repeat}),advance=useRef<(n:number,auto?:boolean)=>void>(()=>{});
 scope.current={universeId,actor:me.id};activeCharacters.current=state.characters.filter(c=>!c.archived).map(c=>c.id);options.current={shuffle,repeat};
 const release=useCallback(()=>{const a=audio.current;audio.current=null;if(a){a.onplay=null;a.onpause=null;a.onended=null;a.ontimeupdate=null;a.onloadedmetadata=null;a.onerror=null;a.pause();a.removeAttribute('src');a.load();}if(current.current)URL.revokeObjectURL(current.current.url);current.current=null;},[]);
 const stop=useCallback(()=>{request.current++;pending.current?.abort();pending.current=null;release();setSession(null);setPlaying(false);setLoading(null);setElapsed(0);setDuration(0);setError('');queue.current=[];},[release]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;request.current++;pending.current?.abort();release();};},[release]);
 useEffect(()=>{stop();},[universeId,stop]);
 useEffect(()=>{if(current.current&&current.current.actor!==me.id)stop();},[me.id,stop]);
 useEffect(()=>{if(current.current&&!activeCharacters.current.includes(current.current.actor))stop();},[state.characters,stop]);
 useEffect(()=>{const s=current.current;if(s&&s.actor!==me.id&&route!==('/phone/'+encodeURIComponent(s.actor)))stop();},[route,me.id,stop]);
 const load=useCallback(async(track:MusicTrack,actor:string,tracks:MusicTrack[],autoplay=true)=>{
 if(track.status!=='saved_audio'||!activeCharacters.current.includes(actor))return false;
 const u=scope.current.universeId,identity=scope.current.actor;const existing=current.current;queue.current=tracks.filter(t=>t.status==='saved_audio');
 if(existing?.track.id===track.id&&existing.actor===actor&&existing.universe===u&&audio.current){if(autoplay&&audio.current.paused)await audio.current.play().catch(()=>setError('Tap play to continue'));return true;}
 const seq=++request.current;pending.current?.abort();const controller=new AbortController();pending.current=controller;setLoading(track.id);setError('');
 try{const q=new URLSearchParams({universeId:u,characterId:actor});const blob=await customFetch<Blob>('/api/music/library/'+encodeURIComponent(track.id)+'/audio?'+q,{responseType:'blob',signal:controller.signal});
 if(!alive.current||seq!==request.current||scope.current.universeId!==u||(scope.current.actor!==identity&&scope.current.actor!==actor)||!activeCharacters.current.includes(actor)||(scope.current.actor!==actor&&routeRef.current!==('/phone/'+encodeURIComponent(actor))))return false;
 if(!blob.size||!blob.type.startsWith('audio/'))throw Error('INVALID_AUDIO');release();
 const url=URL.createObjectURL(blob),a=new Audio(url),s={track,actor,universe:u,url};audio.current=a;current.current=s;setSession(s);setPlaying(false);setElapsed(0);setDuration(0);
 const valid=()=>audio.current===a;
 a.onplay=()=>{if(valid()){setPlaying(true);try{if(owner.current){const key='echo:phone:'+owner.current+':'+u+':'+actor;const phone=JSON.parse(localStorage.getItem(key)??'{}')??{};localStorage.setItem(key,JSON.stringify({...phone,lastTrack:track}));}}catch{}}};a.onpause=()=>{if(valid())setPlaying(false);};a.ontimeupdate=()=>{if(valid()){setElapsed(a.currentTime);const end=Number(a.dataset.clipEnd);if(a.dataset.clipPreview==='true'&&Number.isFinite(end)&&a.currentTime>=end){a.pause();delete a.dataset.clipPreview;delete a.dataset.clipEnd;}}};a.onloadedmetadata=()=>{if(valid())setDuration(Number.isFinite(a.duration)?a.duration:0);};a.onerror=()=>{if(valid()){setPlaying(false);setError('Audio unavailable');}};a.onended=()=>{if(valid()){setPlaying(false);if(a.dataset.clipPreview==='true'){delete a.dataset.clipPreview;delete a.dataset.clipEnd;return;}advance.current(1,true);}};
 if(autoplay)await a.play().catch(()=>{if(valid())setError('Tap play to continue');});return true;
 }catch{if(seq===request.current&&!controller.signal.aborted)setError('Audio unavailable');return false;}finally{if(seq===request.current){setLoading(null);pending.current=null;}}
 },[release]);
 const toggle=useCallback(()=>{const a=audio.current;if(!a)return;if(a.paused)void a.play().catch(()=>setError('Tap play to continue'));else a.pause();},[]);
 const seek=useCallback((time:number)=>{const a=audio.current;if(a&&Number.isFinite(a.duration)&&Number.isFinite(time)){a.currentTime=Math.max(0,Math.min(a.duration,time));setElapsed(a.currentTime);}},[]);
 advance.current=(n,auto=false)=>{const s=current.current,a=audio.current,tracks=queue.current;if(!s||!tracks.length)return;const i=tracks.findIndex(t=>t.id===s.track.id);if(auto&&options.current.repeat&&a){a.currentTime=0;void a.play().catch(()=>{});return;}if(auto&&!options.current.shuffle&&i===tracks.length-1)return;const next=options.current.shuffle&&tracks.length>1?(Math.max(i,0)+1+Math.floor(Math.random()*(tracks.length-1)))%tracks.length:(i+n+tracks.length)%tracks.length;if(tracks[next])void load(tracks[next],s.actor,tracks);};
 const skip=useCallback((n:number)=>advance.current(n),[]);
 return <Context.Provider value={{session,playing,elapsed,duration,loading,error,shuffle,repeat,setShuffle,setRepeat,load,toggle,skip,seek,stop,element:()=>audio.current}}>{children}<GlobalMusicBar/></Context.Provider>;
}
function GlobalMusicBar(){const p=useMusicPlayer();const {me,universeId}=useSocial();const [path,navigate]=useLocation();const resolve=useMediaResolver();const s=p.session;if(!s||s.actor!==me.id||s.universe!==universeId||path.startsWith('/music')||path.includes('/phone')||path.startsWith('/create')||path.startsWith('/messages')||path.startsWith('/chat'))return null;
 const cover=s.track.coverPath?resolve(s.track.coverPath):'';
 return <aside aria-label="ECHO Music" className="fixed bottom-[max(76px,calc(env(safe-area-inset-bottom)+62px))] left-1/2 z-40 flex w-[min(94vw,620px)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-border bg-card/95 p-3 shadow-xl backdrop-blur-xl"><button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={()=>navigate('/music?track='+encodeURIComponent(s.track.id))}><span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-secondary">{cover?<img src={cover} alt="" className="h-full w-full object-cover"/>:<Music2 size={18}/>}</span><span className="min-w-0 flex-1"><strong className="block truncate text-sm">{s.track.title}</strong><span className="block truncate text-xs text-muted-foreground">{s.track.artistName??'ECHO Music'}</span></span></button><button aria-label={p.playing?'Pause':'Play'} onClick={p.toggle}>{p.playing?<Pause size={20}/>:<Play size={20}/>}</button><button aria-label="Next" onClick={()=>p.skip(1)}><SkipForward size={20}/></button><button aria-label="Close player" onClick={p.stop}><X size={18}/></button></aside>;
}
