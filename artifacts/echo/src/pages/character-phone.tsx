import { useEffect, useRef, useState, type FormEvent, type UIEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useUser } from '@clerk/react';
import {useMusicPlayer} from '@/store/music-player';
import {useMusicCollection} from '@/store/music-collection';
import { customFetch } from '@workspace/api-client-react';
import { CalendarDays, ChevronLeft, ChevronRight, Image, Mail, Music2, Settings, StickyNote, Trash2, Pencil, Sparkles, Grip, Check, Phone as PhoneIcon, Clock, Compass, MapPin, Mic, Bell, ContactRound, LockKeyhole, MessageCircle, Gift, Shirt, Smile, Heart, Play, Pause, SkipBack, SkipForward, Shuffle, Repeat2, Search, Plus, ListMusic, X, Moon, Layers, Lock, ChevronDown } from 'lucide-react';
import { Link, useParams, useLocation } from 'wouter';
import { TopBar, useBack } from '@/components/echo/top-bar';
import { PhoneGallery, PhoneContacts, PhoneNotifications } from './phone-hub';
import { useLanguage } from '@/lib/i18n';
import { compressImage, useMediaResolver } from '@/lib/media';
import { useSocial } from '@/store/social-store';
import PhonePulse from './phone-pulse';
import PhoneComms from './phone-comms';
import PhoneTexts from './phone-texts';
import PhoneMail from './phone-mail';
import PhoneExtras from './phone-extras';
import PhoneMemos from './phone-memos';
import PhoneSecret from './phone-secret';
import PhoneKeepsakes from './phone-keepsakes';
import PhoneCloset from './phone-closet';
import PhoneFeelings from './phone-feelings';
import PhoneWorld from './phone-world';
import {movePhoneItem} from '@/domain/phone-layout';

type Screen = 'home' | 'lock' | 'settings' | 'gallery' | 'music' | 'notes' | 'calendar' | 'pulse' | 'diary' | 'mail' | 'messages' | 'calls' | 'screen-time' | 'browser' | 'places' | 'memos' | 'notifications' | 'contacts' | 'keepsakes' | 'closet' | 'mood' | 'countdown' | 'saved-places' | 'cycle' | 'pregnancy' | 'intimacy';
const defaultLayout = {
  first: ['clock', 'photo', 'music-widget','pulse','notes','calendar','places'],
  second: ['messages','diary','settings','calls','screen-time','browser','memos','notifications','contacts','keepsakes','closet','mood','countdown','pregnancy'],
  dock: ['mail', 'echo', 'gallery', 'music'],
} as const;
type Region = keyof typeof defaultLayout;
type HomeItem = (typeof defaultLayout)[Region][number];
type HomeLayout = Record<Region, HomeItem[]>;
const regions: Region[] = ['first', 'second', 'dock'];
const isWidget = (item: HomeItem) => item === 'clock' || item === 'photo' || item === 'music-widget';

type Entry = { id: string; text: string; noteType?: 'quick' | 'note'; color?: string; createdAt?: string; updatedAt?: string; date?: string; title?: string; start?: string; end?: string | null; category?: 'work' | 'personal' | 'routine' | 'social' | 'other'; source?: 'manual' | 'ai' };
type Track = { id: string; title: string; artistName?: string | null; coverPath?: string | null; characterId: string; status: string; audioPath?: string | null };
type BottomWidget = 'photo' | 'music-widget';
const canMoveToBottom = (item: HomeItem): item is BottomWidget => item === 'photo' || item === 'music-widget';

type Phone = { hiddenItems?:HomeItem[]; lockWallpaper?:string; phonePin?:string; secretPin?:string; quietApps?:string[]; musicFavorites?:string[]; musicPlaylists?:{id:string;name:string;trackIds:string[]}[]; layout?: HomeLayout; bottomWidgets?: BottomWidget[]; pulseHidden?: boolean; wallpaper?: string; widgetPhoto?: string; notes?: Entry[]; diary?: Entry[]; events?: Entry[]; lastTrack?: Track };
type PulsePost = Entry & { characterId: string; parentId?: string; quoteId?: string };

function readLocal<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; }
  catch { return fallback; }
}

export default function CharacterPhonePage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useUser();
  const { character, universeId, me } = useSocial();
  const account = character(id);
  const back = useBack();
  if (!account || account.archived) return <TopBar title="Celular" onBack={back} />;
  return <div className="echo-phone"><PhoneView key={`${user?.id}:${universeId}:${account.id}`} account={account}
    ownerKey={`echo:phone:${user?.id ?? 'local'}:${universeId}`} universeId={universeId} isActive={me.id === account.id} /></div>;
}

function PhoneView({ account, ownerKey, universeId, isActive }: {
  account: NonNullable<ReturnType<ReturnType<typeof useSocial>['character']>>;
  ownerKey: string;
  universeId: string;
  isActive: boolean;
}) {
  const { character, actions } = useSocial();
  const [, navigate] = useLocation();
  const language = useLanguage();
  const es = language === 'es';
  const back = useBack();
  const resolve = useMediaResolver();
  const key = `${ownerKey}:${account.id}`;
  const {user}=useUser();const globalPlayer=useMusicPlayer();
  const pulseKey = `${ownerKey}:pulse`;
  const [phone, setPhone] = useState(() => readLocal<Phone>(key, {}));
  const [pulse, setPulse] = useState(() => readLocal<PulsePost[]>(pulseKey, []));
  const [screen, setScreen] = useState<Screen>(()=>phone.phonePin?'lock':'home');
  const [lockCode,setLockCode]=useState('');const [lockError,setLockError]=useState(false);
  const [pregnancyEnabled,setPregnancyEnabled]=useState(false);
  useEffect(()=>{if(screen!=='home')return;let active=true;void customFetch<{state:{pregnancy:{enabled:boolean}}}>('/api/character-phone/wellness?'+new URLSearchParams({universeId,characterId:account.id}),{responseType:'json'}).then(r=>{if(active)setPregnancyEnabled(r.state.pregnancy.enabled);}).catch(()=>{});return()=>{active=false;};},[screen,universeId,account.id]);
  const collection=useMusicCollection(user?.id??'',universeId,account.id,screen==='music');
  const [phonePeer,setPhonePeer]=useState('');
  const wellnessReturn=useRef<Screen>('home');
  const [outfitSeed,setOutfitSeed]=useState<{day:string;eventId?:string}>();
  const [keepsakeSeed,setKeepsakeSeed]=useState<{title:string;day:string;note:string;eventId?:string}>();
  const [arranging, setArranging] = useState(false);
  const [selectedItem, setSelectedItem] = useState<HomeItem>();
  const dragCleanup=useRef<(()=>void)|undefined>(undefined);
  const suppressClick=useRef(false);
  const edgePage=useRef(-1);
  useEffect(()=>()=>dragCleanup.current?.(),[]);
  const [dragPreview, setDragPreview] = useState<{ item: HomeItem; x: number; y: number; target?:HomeItem; contents:React.ReactNode; width:number }>();
  const savedLayout = phone.layout ?? defaultLayout;
  const layout: HomeLayout = {first:[...savedLayout.first],second:[...savedLayout.second],dock:[...savedLayout.dock]};
  for (const item of [...defaultLayout.first,...defaultLayout.second,...defaultLayout.dock]) if (!regions.some(region=>layout[region].includes(item))) layout.second.push(item);
  const visibleItem=(item:HomeItem)=>!(phone.hiddenItems??[]).includes(item)&&!(item==='pulse'&&phone.pulseHidden)&&(item!=='pregnancy'||pregnancyEnabled);
  const [showPage, setShowPage] = useState(0);
  const pager = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [diaryTitle, setDiaryTitle] = useState('');
  const [editingId, setEditingId] = useState<string>();
  const [direction, setDirection] = useState('');
  const [showDraftTools, setShowDraftTools] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const draftRequest = useRef(0);
  const textLimit = screen === 'pulse' ? 280 : screen === 'diary' ? 6000 : 500;
  const [date, setDate] = useState('');
  const [response, setResponse] = useState<{ id: string; kind: 'reply' | 'quote' } | null>(null);
  const [galleryPhotos, setGalleryPhotos] = useState<{ id: string; mediaRef: string }[]>([]);
  const [tracks, setTracks] = useState<Track[]>([]);
  const audio=globalPlayer.session?.actor===account.id&&globalPlayer.session.universe===universeId?globalPlayer.session:undefined;
  const playing=!!audio&&globalPlayer.playing,elapsed=audio?globalPlayer.elapsed:0,duration=audio?globalPlayer.duration:0,loadingTrack=globalPlayer.loading,shuffle=globalPlayer.shuffle,repeat=globalPlayer.repeat;
  const [musicSearch,setMusicSearch]=useState('');const [musicTab,setMusicTab]=useState<'all'|'favorites'|'playlists'>('all');const [playlistId,setPlaylistId]=useState('');const [playlistName,setPlaylistName]=useState('');const [musicMenu,setMusicMenu]=useState('');const phoneRef=useRef(phone);phoneRef.current=phone;
  const [uploadingImage, setUploadingImage] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => () => {
    draftRequest.current++;
  }, []);
  useEffect(() => {
    if (screen !== 'settings') return;
    let active = true;
    const query = new URLSearchParams({ universeId, characterId: account.id });
    void customFetch<{ photos: { id: string; mediaRef: string }[] }>(`/api/character-gallery?${query}`, { responseType: 'json' })
      .then(result => { if (active) setGalleryPhotos(result.photos); })
      .catch(() => { if (active) setGalleryPhotos([]); });
    return () => { active = false; };
  }, [screen, account.id, universeId]);
  useEffect(() => {
    if (screen !== 'music') return;
    let active = true;
    const load = async () => {
      const q=new URLSearchParams({universeId,characterId:account.id});
      const result=await customFetch<{items:Track[]}>('/api/music/library/scoped?'+q,{responseType:'json'});
      if(active)setTracks(result.items.filter(item=>item.status==='saved_audio'&&!!item.audioPath));
    };
    void load().catch(() => { if (active) setError(es ? 'No se pudo cargar la biblioteca.' : 'Could not load the library.'); });
    return () => { active = false; };
  }, [screen, account.id, universeId, es]);

  function save(next: Phone) {
    try { localStorage.setItem(key, JSON.stringify(next)); setPhone(next); setError(''); return true; }
    catch { setError(es ? 'No se pudo guardar en este navegador.' : 'Could not save in this browser.'); return false; }
  }
  function resetDraft() {
    draftRequest.current++;
    setDrafting(false);
    setDraft('');
    setEditingId(undefined);
    setDiaryTitle('');
    setDirection('');
    setShowDraftTools(false);
    setResponse(null);
  }
  function open(next: Screen) {
    if(next==='cycle'||next==='pregnancy'||next==='intimacy')wellnessReturn.current=screen==='calendar'?'calendar':'home';
    dragCleanup.current?.();setOutfitSeed(undefined);setKeepsakeSeed(undefined);
    setPhonePeer('');
    setArranging(false);
    setSelectedItem(undefined);
    setError('');
    resetDraft();
    setScreen(next);
    if (next === 'home') setShowPage(0);
  }
  async function changeImage(field: 'wallpaper' | 'widgetPhoto' | 'lockWallpaper', file?: File) {
    if (!file || uploadingImage) return;
    setUploadingImage(true);
    try { save({ ...phoneRef.current, [field]: await compressImage(file, field === 'widgetPhoto' ? 520 : 900, 0.78) }); }
    catch { setError(es ? 'No se pudo abrir la imagen.' : 'Could not open the image.'); }
    finally { setUploadingImage(false); }
  }
  const musicFavorites=collection.value.favorites,playlists=collection.value.playlists;const playlist=playlists.find(p=>p.id===playlistId);
  const musicQueue=musicTab==='playlists'&&playlist?playlist.trackIds.flatMap(id=>tracks.filter(t=>t.id===id)):tracks.filter(t=>musicTab==='favorites'?musicFavorites.includes(t.id):true);
  const musicRows=musicQueue.filter(t=>(t.title+' '+(t.artistName??'')).toLowerCase().includes(musicSearch.trim().toLowerCase()));
  async function play(track:Track){setError('');if(!await globalPlayer.load(track,account.id,musicQueue))setError(es?'No se pudo reproducir el tema.':'Could not play this track.');}
  function togglePlayer(){if(audio)globalPlayer.toggle();else if(phone.lastTrack&&tracks.some(t=>t.id===phone.lastTrack?.id))void play(tracks.find(t=>t.id===phone.lastTrack?.id)!);}
  function skipMusic(n:number){if(audio)globalPlayer.skip(n);}
  function favoriteTrack(id:string){void collection.change({action:'favorite',trackId:id,on:!musicFavorites.includes(id)});}
  async function addPlaylist(){const name=playlistName.trim();if(!name||playlists.length>=100)return;const id=crypto.randomUUID();if(await collection.change({action:'create',id,name})){setPlaylistId(id);setPlaylistName('');}}
  function togglePlaylistTrack(id:string,trackId:string){const p=playlists.find(x=>x.id===id);if(p)void collection.change({action:'membership',id,trackId,on:!p.trackIds.includes(trackId)});}
  useEffect(()=>{if(audio&&playing&&phoneRef.current.lastTrack?.id!==audio.track.id)save({...phoneRef.current,lastTrack:audio.track});},[audio?.track.id,playing]);
  const timeMusic=(n:number)=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
  async function draftWithKindroid() {
    if (drafting || (screen !== 'pulse' && screen !== 'notes' && screen !== 'diary')) return;
    const request = ++draftRequest.current;
    setDrafting(true);
    setError('');
    try {
      const target = response && pulse.find(item => item.id === response.id);
      const result = await customFetch<{ text: string }>('/api/character-phone/draft', {
        method: 'POST', responseType: 'json', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ universeId, characterId: account.id, kind: screen, draft, direction, replyContext: target ? target.text : '' }),
      });
      if (request === draftRequest.current) setDraft(result.text);
    } catch (error) {
      if (request !== draftRequest.current) return;
      const code = (error as { data?: { error?: string } }).data?.error;
      setError(code === 'PHONE_KINDROID_NOT_LINKED' || code === 'PHONE_KINDROID_GROUP_UNAVAILABLE'
        ? (es ? 'Kindroid todavía no está configurado para esta app del personaje.' : 'Kindroid is not set up for this character app.')
        : (es ? 'No se pudo preparar el borrador con Kindroid.' : 'Could not draft with Kindroid.'));
    } finally { if (request === draftRequest.current) setDrafting(false); }
  }
  function publish(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (drafting || !text || text.length > textLimit || (screen === 'calendar' && !date)) return;
    const item = { id: crypto.randomUUID(), text };
    if (screen === 'pulse') {
      const next = editingId
        ? pulse.map(post => post.id === editingId && post.characterId === account.id ? { ...post, text } : post)
        : [{ ...item, characterId: account.id, date: new Date().toISOString(),
            ...(response?.kind === 'reply' ? { parentId: response.id } : {}),
            ...(response?.kind === 'quote' ? { quoteId: response.id } : {}),
          }, ...pulse];
      try { localStorage.setItem(pulseKey, JSON.stringify(next)); setPulse(next); }
      catch { setError(es ? 'No se pudo guardar el post.' : 'Could not save the post.'); return; }
    } else {
      const collection = screen === 'calendar' ? 'events' : screen === 'diary' ? 'diary' : 'notes';
      const list = phone[collection] ?? [];
      const title = screen === 'diary' ? { title: diaryTitle.trim() } : {};
      const next = editingId ? list.map(entry => entry.id === editingId ? { ...entry, text, ...title, ...(screen === 'calendar' ? { date } : {}) } : entry)
        : [{ ...item, ...title, ...(screen === 'calendar' ? { date } : screen === 'diary' ? { date: new Date().toISOString() } : {}) }, ...list];
      if (!save({ ...phone, [collection]: next })) return;
    }
    resetDraft();
  }
  function edit(item: Entry) {
    resetDraft();
    setEditingId(item.id);
    setDraft(item.text);
    setDiaryTitle(item.title ?? '');
    if (screen === 'calendar') setDate(item.date ?? '');
    document.getElementById('phone-entry-editor')?.scrollIntoView({ block: 'center' });
  }

  const timeZone = account.configuration?.routine?.timezone;
  const formatTime = (options: Intl.DateTimeFormatOptions, value = now) => {
    try { return new Intl.DateTimeFormat(language, { ...options, timeZone }).format(value); }
    catch { return new Intl.DateTimeFormat(language, options).format(value); }
  };
  const labels = {
    lock:es?'Pantalla bloqueada':'Lock screen',cycle:'Your Cycle',pregnancy:'Pregnancy Journal',intimacy:'Intimacy Tracker',home: account.name, settings: es ? 'Personalizar' : 'Customize', gallery: es ? 'Galería' : 'Gallery',
    music: 'ECHO Music', diary: es ? 'Diario privado' : 'Private diary', notes: es ? 'Notas' : 'Notes', calendar: es ? 'Calendario' : 'Calendar', pulse: 'Pulse', mail: 'Mail', messages: 'Texts', calls: es ? 'Llamadas' : 'Phone',
  };
  const glass = 'border border-white/20 bg-white/[0.10] shadow-[inset_0_1px_0_rgb(255_255_255/0.10)] backdrop-blur-xl';
  const glassControl = `grid size-11 place-items-center rounded-full ${glass} hover:bg-white/20`;
  const backdrop = <>
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20 phone-default-backdrop" />
    {phone.wallpaper && <img src={phone.wallpaper.startsWith('data:') ? phone.wallpaper : resolve(phone.wallpaper)} alt="" className="pointer-events-none absolute inset-0 -z-10 h-full w-full object-cover opacity-80" />}
    {phone.wallpaper && <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-black/35 via-black/10 to-black/40" />}
  </>;
  const appIcon = `phone-app-icon grid place-items-center ${glass}`;
  const tile = (title: string, icon: React.ReactNode, action: Screen | { href: string }, dock = false) => {
    const contents = <><span className={appIcon}>{icon}</span>{!dock && <span className="text-xs">{title}</span>}</>;
    const className = 'flex w-full min-w-0 flex-col items-center gap-1.5 text-center';
    return typeof action === 'string'
      ? <button type="button" className={className} aria-label={title} onClick={() => open(action)}>{contents}</button>
      : <Link href={action.href} className={className} aria-label={title}>{contents}</Link>;
  };
  const widgetImage = phone.widgetPhoto?.startsWith('data:') ? phone.widgetPhoto : phone.widgetPhoto ? resolve(phone.widgetPhoto) : '';
  const displayTrack=audio?.track??phone.lastTrack;const trackCover = displayTrack?.coverPath ? resolve(displayTrack.coverPath) : '';
  const fieldClass = 'w-full rounded-xl border border-white/20 bg-black/20 px-3 py-2 text-sm';
  const primaryClass = 'rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50';

  const titles: Record<HomeItem, string> = {
    clock: es ? 'Reloj' : 'Clock', photo: es ? 'Foto' : 'Photo', 'music-widget': labels.music,
    pulse: labels.pulse, notes: labels.notes, diary: 'Secret Space', calendar: labels.calendar,
    settings: labels.settings, mail: labels.mail, messages: labels.messages, calls: labels.calls, 'screen-time': es ? 'Tiempo de pantalla' : 'Screen Time', browser: es ? 'Navegador' : 'Browser', places: 'World', memos: 'Voice Memos', notifications: es ? 'Notificaciones' : 'Notifications', contacts: es ? 'Contactos' : 'Contacts', keepsakes: 'Keepsakes', closet: 'Closet', mood: 'Mood', countdown: 'Countdown', echo: 'ECHO', gallery: labels.gallery, music: labels.music, pregnancy: 'Pregnancy Journal',
  };
  function moveItem(item: HomeItem, destination: Region, target?: HomeItem, bottom = false) {
    if(bottom&&!canMoveToBottom(item))return false;
    const next=movePhoneItem(layout,item,destination,target,isWidget);
    if(!next)return false;
    const bottomWidgets = (phone.bottomWidgets ?? []).filter(widget => widget !== item);
    if (bottom && canMoveToBottom(item)) bottomWidgets.push(item);
    if (!save({ ...phone, layout: next, bottomWidgets })) return false;
    setSelectedItem(undefined);
    if (destination !== 'dock') scrollPage(destination === 'first' ? 0 : 1);
    return true;
  }
  function scrollPage(index: number) {
    const node = pager.current;
    if (node) node.scrollTo({ left: index * node.clientWidth, behavior: 'smooth' });
  }
  function isAtBottom(item: HomeItem) {
    return canMoveToBottom(item) && (phone.bottomWidgets ?? []).includes(item);
  }

  function beginDrag(event:ReactPointerEvent<HTMLDivElement>,item:HomeItem,contents:React.ReactNode){
    if(!event.isPrimary||event.button!==0)return;
    dragCleanup.current?.();suppressClick.current=false;
    const startX=event.clientX,startY=event.clientY,pointer=event.pointerId,node=event.currentTarget;
    const width=node.getBoundingClientRect().width;
    let active=arranging,held=false,moved=false,x=startX,y=startY;
    let timer=0,edgeTimer=0;
    const hit=()=>document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-phone-region]');
    const preview=()=>{const target=hit()?.dataset.phoneItem as HomeItem|undefined;setDragPreview({item,x,y,target,contents,width});};
    const start=()=>{active=true;held=true;suppressClick.current=true;setArranging(true);setSelectedItem(item);preview();};
    const stopEdge=()=>{window.clearTimeout(edgeTimer);edgeTimer=0;edgePage.current=-1;};
    const isTouch=event.pointerType==='touch';
    const cleanup=()=>{window.clearTimeout(timer);stopEdge();document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',up);document.removeEventListener('pointercancel',cancel);document.removeEventListener('touchmove',touchMove);document.removeEventListener('touchend',touchEnd);document.removeEventListener('touchcancel',touchCancel);setDragPreview(undefined);dragCleanup.current=undefined;};
    const update=(nextX:number,nextY:number)=>{
      x=nextX;y=nextY;
      if(!active){if(Math.hypot(x-startX,y-startY)>10)cleanup();return;}
      if(Math.hypot(x-startX,y-startY)>5){moved=true;suppressClick.current=true;preview();}
      if(!moved)return;
      const rect=pager.current?.getBoundingClientRect();
      const page=rect&&y>=rect.top&&y<=rect.bottom?(x<rect.left+28?0:x>rect.right-28?1:-1):-1;
      if(page!==edgePage.current){stopEdge();if(page>=0){edgePage.current=page;edgeTimer=window.setTimeout(()=>{scrollPage(page);edgeTimer=0;},450);}}
    };
    const finish=(nextX:number,nextY:number)=>{
      x=nextX;y=nextY;
      const target=hit(),destination=target?.dataset.phoneRegion as Region|undefined,targetItem=target?.dataset.phoneItem as HomeItem|undefined;
      if(active&&(moved||held)){suppressClick.current=true;
        if(moved&&destination&&regions.includes(destination)&&targetItem!==item)moveItem(item,destination,targetItem,Boolean(target?.closest('[data-phone-bottom]')));
      }
      cleanup();
    };
    // iOS can cancel pointer events when the native scroll recognizer starts.
    // Use the actual touch stream for touch dragging, blocking pan only after hold.
    const touchMove=(e:TouchEvent)=>{if(e.touches.length!==1){cleanup();return;}if(active&&e.cancelable)e.preventDefault();const t=e.touches[0];update(t.clientX,t.clientY);};
    const touchEnd=(e:TouchEvent)=>{const t=e.changedTouches[0];if(t){if(active&&(moved||held)&&e.cancelable)e.preventDefault();finish(t.clientX,t.clientY);}else cleanup();};
    const touchCancel=()=>cleanup();
    const move=(e:PointerEvent)=>{if(e.pointerId===pointer)update(e.clientX,e.clientY);};
    const up=(e:PointerEvent)=>{if(e.pointerId===pointer)finish(e.clientX,e.clientY);};
    const cancel=(e:PointerEvent)=>{if(e.pointerId===pointer)cleanup();};
    if(isTouch){document.addEventListener('touchmove',touchMove,{passive:false});document.addEventListener('touchend',touchEnd,{passive:false});document.addEventListener('touchcancel',touchCancel);}
    else{document.addEventListener('pointermove',move);document.addEventListener('pointerup',up);document.addEventListener('pointercancel',cancel);}
    dragCleanup.current=cleanup;if(!active)timer=window.setTimeout(start,450);
  }
  function wrapItem(item: HomeItem, region: Region, contents: React.ReactNode) {
    const width=region==='dock'?'':item==='clock'?'col-span-8':isWidget(item)?'col-span-4':'col-span-2';
    return <div key={item} data-phone-item={item} data-phone-region={region} data-phone-dragging={dragPreview?.item===item} data-phone-drop={dragPreview?.target===item&&dragPreview.item!==item}
      className={`phone-draggable relative min-w-0 ${width} ${arranging?'phone-arranging':''}`}
      onContextMenu={e=>e.preventDefault()} onPointerDown={e=>beginDrag(e,item,contents)}
      onClickCapture={e=>{if(suppressClick.current){suppressClick.current=false;e.preventDefault();e.stopPropagation();}}}>
      <div inert={arranging}>{contents}</div>
      {arranging&&<button type="button" aria-pressed={selectedItem===item} aria-label={`${es?'Mover':'Move'} ${titles[item]}`} className="absolute inset-0 touch-none rounded-xl" onClick={()=>{if(selectedItem&&selectedItem!==item)moveItem(selectedItem,region,item,isAtBottom(item));else setSelectedItem(item);}}><span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-black/60 text-white"><Grip size={12}/></span></button>}
    </div>;
  }

  function renderItem(item: HomeItem, region: Region) {
    const dock = region === 'dock';
    const content: Record<HomeItem, React.ReactNode> = {
      clock: <div className="phone-v2-clock">
            <time className="phone-v2-time">
              {formatTime({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}
            </time>
            <p className="phone-v2-date">{formatTime({ weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>,
      photo: (
              <button type="button" onClick={() => open(phone.widgetPhoto ? 'gallery' : 'settings')} className={`phone-v2-widget relative grid w-full aspect-square place-items-center overflow-hidden ${glass}`} aria-label={phone.widgetPhoto ? labels.gallery : es ? 'Elegir foto del widget' : 'Choose widget photo'}>
                {widgetImage ? <img src={widgetImage} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <Image size={23} />}
              </button>
      ),
      'music-widget': (
              <button type="button" onClick={() => open('music')} className={`phone-v2-widget flex aspect-square w-full min-w-0 flex-col justify-between p-3 text-left ${glass}`}>
                {trackCover ? <img src={trackCover} alt="" className="size-10 rounded-lg object-cover" /> : <Music2 size={20} className="text-primary" />}
                <span className="mt-2 block min-w-0"><span className="block truncate text-sm font-semibold">{displayTrack?.title ?? 'ECHO Music'}</span>
                <span className="block truncate text-xs text-white/70">{displayTrack ? displayTrack.artistName||(playing?(es?'Reproduciendo':'Now playing'):(es?'Último tema':'Last played')) : (es ? 'Biblioteca' : 'Library')}</span></span>
              </button>
      ),
      pulse: tile(titles.pulse, <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 20V5.5m0 5.5a5 5 0 1 1 10 0 5 5 0 0 1-10 0"/></svg>, 'pulse', dock),
      notes: tile(titles.notes, <StickyNote size={20} />, 'notes', dock),
      diary: tile(titles.diary, <LockKeyhole size={20} />, 'diary', dock),
      calendar: tile(titles.calendar, <CalendarDays size={20} />, 'calendar', dock),
      settings: tile(titles.settings, <Settings size={20} />, 'settings', dock),
      mail: tile(titles.mail, <Mail size={20} />, 'mail', dock),
      messages: tile(titles.messages, <MessageCircle size={20} />, 'messages', dock),
      calls: tile(titles.calls, <PhoneIcon size={20} />, 'calls', dock),
      'screen-time': tile(titles['screen-time'], <Clock size={20}/>, 'screen-time', dock),
      browser: tile(titles.browser, <Compass size={20}/>, 'browser', dock),
      places: tile(titles.places, <MapPin size={20}/>, 'places', dock),
      memos: tile(titles.memos, <Mic size={20}/>, 'memos', dock),
      notifications: tile(titles.notifications, <Bell size={20}/>, 'notifications', dock),
      contacts: tile(titles.contacts, <ContactRound size={20}/>, 'contacts', dock),
      keepsakes: tile(titles.keepsakes, <Gift size={20}/>, 'keepsakes', dock),
      closet: tile(titles.closet, <Shirt size={20}/>, 'closet', dock),
      mood: tile(titles.mood, <Smile size={20}/>, 'mood', dock),
      countdown: tile(titles.countdown, <Heart size={20}/>, 'countdown', dock),
      pregnancy: tile(titles.pregnancy,<Moon size={20}/>,'pregnancy',dock),
      echo: <button type="button" aria-label="ECHO" className="flex w-full min-w-0 flex-col items-center gap-1.5 text-center" onClick={()=>{if(!isActive) actions.switchIdentity(account.id); navigate('/');}}><span className={appIcon}><svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 12h11a5.5 5.5 0 1 0-1.6 4.4"/></svg></span>{!dock&&<span className="text-xs">ECHO</span>}</button>,
      gallery: tile(titles.gallery, <Image size={21} />, 'gallery', dock),
      music: tile(titles.music, <Music2 size={20} />, 'music', dock),
    };
    return visibleItem(item)?wrapItem(item, region, content[item]):null;
  }

  function renderPhoneScreen(){
  if(screen==='lock')return <main className="phone-lock-screen relative isolate flex h-[100dvh] flex-col overflow-hidden px-5 pt-safe">{backdrop}{phone.lockWallpaper&&<img alt="" src={resolve(phone.lockWallpaper)||undefined} className="absolute inset-0 -z-10 size-full object-cover"/>}<header className="phone-v2-header flex items-center justify-between"><button type="button" className={glassControl} onClick={back} aria-label={es?'Volver':'Back'}><ChevronLeft/></button><Lock size={20}/><span className="size-11"/></header><div className="mt-7 text-center"><p className="text-base">{formatTime({weekday:'long',month:'long',day:'numeric'})}</p><time className="phone-lock-time">{formatTime({hour:'2-digit',minute:'2-digit',hourCycle:'h23'})}</time></div><form className="mt-auto space-y-3 pb-[max(28px,env(safe-area-inset-bottom))] text-center" onSubmit={e=>{e.preventDefault();if(phone.phonePin&&lockCode!==phone.phonePin){setLockError(true);return;}setLockCode('');setLockError(false);open('home');}}>{phone.phonePin&&<input className="phone-pref-input mx-auto block max-w-40 text-center tracking-[.4em]" type="password" inputMode="numeric" maxLength={4} value={lockCode} onChange={e=>{setLockCode(e.target.value.replace(/\\D/g,''));setLockError(false);}} aria-label="PIN" placeholder="••••"/>}{lockError&&<p role="alert" className="text-sm text-rose-300">{es?'PIN incorrecto':'Incorrect PIN'}</p>}<button className="phone-pref-primary mx-auto block px-6 py-3">{es?'Desbloquear':'Unlock'}</button><div className="mx-auto h-1 w-28 rounded-full bg-white/70"/></form></main>;
  if (screen === 'home') return (
    <main className="phone-v2-launcher mx-auto h-[100dvh] w-full sm:max-w-[640px] sm:p-3">
      <div className={`relative isolate flex h-full min-h-0 flex-col overflow-hidden bg-[#15121a] pt-safe text-white sm:rounded-[2rem] sm:border sm:border-white/10 ${phone.wallpaper ? 'phone-wallpaper' : ''}`}>
        {backdrop}
        <header className="phone-v2-header flex shrink-0 items-center justify-between gap-2 px-4 py-2">
          <button type="button" onClick={back} aria-label={es ? 'Volver' : 'Back'} className={glassControl}><ChevronLeft size={20} /></button>
          <span className="truncate text-sm font-medium">{arranging ? (es ? 'Organizar inicio' : 'Arrange home') : (es?`Celular de ${account.name.split(' ')[0]}`:`${account.name.split(' ')[0]}’s phone`)}</span>{audio&&!arranging&&<button className={glassControl} onClick={togglePlayer} aria-label={playing?'Pause music':'Play music'}>{playing?<Pause size={18}/>:<Play size={18}/>}</button>}
          <button type="button" onClick={() => { setArranging(current => !current); setSelectedItem(undefined); }} aria-label={arranging ? (es ? 'Listo' : 'Done') : (es ? 'Organizar inicio' : 'Arrange home')} className={glassControl}>
            {arranging ? <Check size={18} /> : <Grip size={18} />}
          </button>
          <button type="button" onClick={()=>open('notifications')} aria-label={es?'Notificaciones':'Notifications'} className={glassControl}><Bell size={18}/></button>
          <button type="button" onClick={() => open('settings')} aria-label={labels.settings} className={glassControl}><Settings size={18} /></button>
        </header>
        <div ref={pager} onScroll={(event: UIEvent<HTMLDivElement>) => {
          const node = event.currentTarget;
          if (node.clientWidth) setShowPage(Math.round(node.scrollLeft / node.clientWidth));
        }} className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
          {(['first', 'second'] as const).map(region => <section key={region} data-phone-region={region}
            aria-label={region === 'first' ? (es ? 'Inicio' : 'Home') : (es ? 'Aplicaciones' : 'Apps')}
            className="phone-v2-page w-full shrink-0 snap-start overflow-y-auto px-5">
            <div className="phone-v2-page-content flex min-h-full flex-col gap-4">
              <div className="grid grid-cols-8 items-start gap-x-3 gap-y-5">
                {layout[region].filter(item => !isAtBottom(item)).map(item => renderItem(item, region))}
                {arranging && <button type="button" data-phone-region={region} disabled={!selectedItem} onClick={() => selectedItem && moveItem(selectedItem, region)}
                  className="col-span-8 min-h-10 rounded-xl border border-dashed border-white/30 px-2 text-xs text-white/75 disabled:opacity-50">
                  {es ? 'Mover arriba' : 'Move to top'}
                </button>}
              </div>
              <div data-phone-region={region} data-phone-bottom="" className="mt-auto grid grid-cols-8 items-end gap-3">
                {layout[region].filter(isAtBottom).map(item => renderItem(item, region))}
                {arranging && <button type="button" disabled={!selectedItem || !canMoveToBottom(selectedItem)}
                  onClick={() => selectedItem && moveItem(selectedItem, region, undefined, true)}
                  className="col-span-8 min-h-10 rounded-xl border border-dashed border-white/30 px-2 text-xs text-white/75 disabled:opacity-50">
                  {es ? 'Mover widget abajo' : 'Move widget to bottom'}
                </button>}
              </div>
            </div>
          </section>)}
        </div>
        {dragPreview&&<div aria-hidden="true" inert className="phone-drag-ghost pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2" style={{left:dragPreview.x,top:dragPreview.y,width:Math.min(dragPreview.width,170)}}>{dragPreview.contents}</div>}
        <nav className="flex shrink-0 justify-center gap-1" aria-label={es ? 'Pantallas del celular' : 'Phone pages'}>
          {(['first', 'second'] as const).map((region, index) => <button key={region} type="button"
            data-phone-region={arranging ? region : undefined}
            aria-current={showPage === index ? 'page' : undefined} aria-label={es ? `Pantalla ${index + 1}` : `Page ${index + 1}`}
            className={arranging ? 'min-h-9 rounded-full border border-white/20 px-3 text-xs' : 'grid size-9 place-items-center'}
            onClick={() => selectedItem && arranging ? moveItem(selectedItem, region) : scrollPage(index)}>
            {arranging ? (es ? `Pantalla ${index + 1}` : `Page ${index + 1}`) : <span className={`size-1.5 rounded-full ${showPage === index ? 'bg-primary' : 'bg-white/45'}`} />}
          </button>)}
        </nav>
        <div data-phone-region="dock" className={`phone-v2-dock mx-auto mb-[max(12px,env(safe-area-inset-bottom))] mt-1 grid min-h-16 shrink-0 grid-cols-4 gap-2 p-2 ${glass}`}>
          {layout.dock.map(item => renderItem(item, 'dock'))}
          {arranging && layout.dock.length < 4 && <button type="button" aria-label={es ? 'Mover al dock' : 'Move to dock'} disabled={!selectedItem || isWidget(selectedItem)}
            onClick={() => selectedItem && moveItem(selectedItem, 'dock')} className="rounded-xl border border-dashed border-white/30 text-lg">+</button>}
        </div>
      </div>
    </main>
  );

  const pulseTarget = response ? pulse.find(item => item.id === response.id) : undefined;
  const entries = screen === 'calendar' ? [...(phone.events ?? [])].sort((first, second) => (first.date ?? '').localeCompare(second.date ?? '')) : (screen === 'diary' ? phone.diary : phone.notes) ?? [];
  const pulseApp = screen === 'pulse' ? <PhonePulse account={account} es={es} universeId={universeId} legacyKey={pulseKey} onExit={()=>open('home')} /> : null;
  if (pulseApp) return pulseApp;
  const secretApp = screen === 'diary' || screen==='cycle' || screen==='pregnancy' || screen==='intimacy' ? <PhoneSecret key={screen} account={account} universeId={universeId} es={es} legacy={phone.diary??[]} initialWellness={screen==='diary'?undefined:screen} pin={phone.secretPin??'1428'} onExit={()=>open(screen==='diary'?'home':wellnessReturn.current)}/> : null;
  if(secretApp) return secretApp;
  if(screen==='mail') return <PhoneMail account={account} universeId={universeId} es={es} initialPeer={phonePeer} onExit={()=>open('home')}/>;
  if(screen==='messages') return <PhoneTexts ownerKey={ownerKey} account={account} universeId={universeId} es={es} initialPeer={phonePeer} onExit={()=>open('home')}/>;
  const commApp = screen === 'calls' ? <PhoneComms key={screen} account={account} universeId={universeId} es={es} mode={screen} initialPeer={phonePeer} onExit={()=>open('home')}/> : null;
  if (commApp) return commApp;
  if(screen==='gallery') return <PhoneGallery account={account} universeId={universeId} es={es} isActive={isActive} onExit={()=>open('home')} onWallpaper={ref=>{save({...phone,wallpaper:ref});}} onWidget={ref=>{save({...phone,widgetPhoto:ref});}} onActivate={()=>actions.switchIdentity(account.id)}/>;
  if(screen==='mood'||screen==='countdown') return <PhoneFeelings key={screen} mode={screen} account={account} universeId={universeId} es={es} events={phone.events??[]} track={phone.lastTrack} onExit={()=>open('home')} onPlan={(day,eventId)=>{open('closet');setOutfitSeed({day,eventId});}} onKeep={(title,day,note,eventId)=>{open('keepsakes');setKeepsakeSeed({title,day,note,eventId});}}/>;
  if(screen==='closet') return <PhoneCloset initialPlan={outfitSeed} account={account} universeId={universeId} es={es} events={phone.events??[]} onExit={()=>open('home')}/>;
  if(screen==='keepsakes') return <PhoneKeepsakes initialMemory={keepsakeSeed} account={account} universeId={universeId} es={es} events={phone.events??[]} onExit={()=>open('home')}/>;
  if(screen==='contacts') return <PhoneContacts account={account} universeId={universeId} es={es} onExit={()=>open('home')} onOpen={(app,peer)=>{open(app);setPhonePeer(peer);}}/>;
  if(screen==='notifications') return <PhoneNotifications wallpaper={phone.wallpaper} account={account} universeId={universeId} es={es} quietApps={phone.quietApps} onExit={()=>open('home')} onOpen={app=>{if(app==='echo'){if(!isActive)actions.switchIdentity(account.id);navigate('/');}else open(app);}} localNotices={[...(phone.events??[]).filter(e=>e.date&&e.date>=new Date().toISOString().slice(0,10)).map(e=>({id:'calendar:'+e.id,title:e.title||e.text,text:[e.date,e.start].filter(Boolean).join(' · '),app:'calendar' as const,date:e.date??''})),...(phone.notes??[]).map(e=>({id:'note:'+e.id+':'+(e.updatedAt??e.createdAt??''),title:es?'Nota guardada':'Note saved',text:e.title||e.text,app:'notes' as const,date:e.updatedAt??e.createdAt??e.date??''})),...(phone.lastTrack?[{id:'music:'+phone.lastTrack.id,title:es?'Último tema reproducido':'Last track played',text:phone.lastTrack.title,app:'music' as const,date:''}]:[])]}/>;
  if (screen === 'memos') return <PhoneMemos characterId={account.id} name={account.name} es={es} universeId={universeId} onExit={()=>open('home')}/>;
  if(screen==='places') return <PhoneWorld key={key} account={account} universeId={universeId} es={es} events={phone.events??[]} onExit={()=>open('home')} onSavedPlaces={()=>open('saved-places')} onPlanOutfit={(day,eventId)=>{setOutfitSeed({day,eventId});open('closet');}} onKeepVisit={(title,day,note)=>{setKeepsakeSeed({title,day,note});open('keepsakes');}}/>;
  if (screen === 'screen-time' || screen === 'browser' || screen === 'saved-places') return <PhoneExtras key={screen} account={account} es={es} universeId={universeId} mode={screen==='saved-places'?'places':screen} onExit={()=>open(screen==='saved-places'?'places':'home')}/>;
  return <main data-phone-app={screen} className="phone-v2-app relative isolate mx-auto min-h-[100dvh] max-w-[520px] px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-safe text-white">
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 phone-default-backdrop" />
    <header className={`sticky top-[env(safe-area-inset-top)] z-10 mt-2 flex items-center gap-3 px-2 py-1.5 phone-v2-app-header`}>
      <button type="button" onClick={() => open('home')} aria-label={es ? 'Volver al inicio' : 'Back to home'} className={glassControl}><ChevronLeft size={20} /></button>
      <div className="min-w-0">
        <h1 className="truncate text-sm font-semibold">{labels[screen]}</h1>
        <p className="truncate text-xs text-white/70">{account.name}</p>
      </div>
    </header>
    {error && <p role="alert" className="my-3 text-sm text-destructive">{error}</p>}
    {screen==='settings'&&<div className="phone-preferences mt-4 space-y-3">
      <p className="px-2 text-xs text-white/55">{es?'Personalización de este personaje · los cambios se guardan en este dispositivo.':'This character’s customization · changes save on this device.'}</p>
      {([{title:es?'Widgets':'Widgets',icon:Grip,items:defaultLayout.first.filter(isWidget)},{title:es?'Aplicaciones visibles':'Visible apps',icon:Layers,items:[...defaultLayout.first,...defaultLayout.second,...defaultLayout.dock].filter(i=>!isWidget(i)&&i!=='settings'&&i!=='pregnancy')}] as const).map(section=><details key={section.title} className="phone-pref-section"><summary><section.icon size={20}/><span>{section.title}</span><ChevronDown size={18}/></summary><div className="phone-pref-body">{section.items.map(item=><label key={item} className="phone-pref-row"><span>{titles[item]}</span><input type="checkbox" role="switch" checked={visibleItem(item)} onChange={e=>save({...phoneRef.current,hiddenItems:e.target.checked?(phone.hiddenItems??[]).filter(x=>x!==item):[...new Set([...(phone.hiddenItems??[]),item])],...(item==='pulse'?{pulseHidden:!e.target.checked}:{})})}/></label>)}</div></details>)}
      <details className="phone-pref-section"><summary><Grip size={20}/><span>{es?'Distribución de pantallas':'Screen layout'}</span><ChevronDown size={18}/></summary><div className="phone-pref-body"><p className="text-xs opacity-70">{es?'Mantené apretado cualquier icono o widget y arrastralo, incluso al borde para cambiar de página.':'Hold any icon or widget and drag, including to an edge to switch pages.'}</p><button className="phone-pref-primary" onClick={()=>{open('home');setArranging(true);}}>{es?'Organizar inicio':'Arrange home'}</button><button className="phone-pref-secondary" onClick={()=>{if(window.confirm(es?'¿Restaurar distribución?':'Restore layout?'))save({...phoneRef.current,layout:{first:[...defaultLayout.first],second:[...defaultLayout.second],dock:[...defaultLayout.dock]},bottomWidgets:[]});}}>{es?'Restaurar distribución':'Reset layout'}</button></div></details>
      <details className="phone-pref-section"><summary><Grip size={20}/><span>Dock</span><ChevronDown size={18}/></summary><div className="phone-pref-body"><p className="text-xs opacity-70">{es?'Hasta cuatro apps. Arrastrá sobre una app del dock para intercambiarla.':'Up to four apps. Drag onto a dock app to swap.'}</p><div className="grid grid-cols-4 gap-2">{layout.dock.map(i=><span key={i} className="text-center text-xs">{titles[i]}</span>)}</div><button className="phone-pref-primary" onClick={()=>{open('home');setArranging(true);}}>{es?'Editar dock':'Edit dock'}</button></div></details>
      {(['wallpaper','widgetPhoto','lockWallpaper'] as const).map(field=><details key={field} className="phone-pref-section"><summary><Image size={20}/><span>{field==='wallpaper'?(es?'Fondo del celular':'Custom wallpaper'):field==='widgetPhoto'?(es?'Foto del widget':'Widget photo'):(es?'Fondo de pantalla bloqueada':'Lock screen wallpaper')}</span><ChevronDown size={18}/></summary><div className="phone-pref-body">{phone[field]&&<img src={phone[field]!.startsWith('data:')?phone[field]:resolve(phone[field]!)} alt="" className="mx-auto max-h-40 rounded-2xl object-cover"/>}<label className="phone-pref-secondary flex cursor-pointer items-center justify-center gap-2"><Image size={18}/>{uploadingImage?(es?'Cargando…':'Loading…'):(es?'Elegir imagen':'Choose image')}<input type="file" accept="image/*" disabled={uploadingImage} className="sr-only" onChange={e=>void changeImage(field,e.currentTarget.files?.[0])}/></label>{galleryPhotos.length>0&&<div className="grid grid-cols-4 gap-2">{galleryPhotos.map(photo=><button key={photo.id} type="button" aria-pressed={phone[field]===photo.mediaRef} disabled={uploadingImage} aria-label={es?'Usar foto del carrete':'Use camera roll photo'} onClick={()=>save({...phoneRef.current,[field]:photo.mediaRef})} className="aspect-square overflow-hidden rounded-xl border border-white/15 aria-pressed:ring-2 aria-pressed:ring-primary"><img src={resolve(photo.mediaRef)||undefined} alt="" loading="lazy" className="size-full object-cover"/></button>)}</div>}{phone[field]&&<button className="phone-pref-secondary" disabled={uploadingImage} onClick={()=>save({...phoneRef.current,[field]:undefined})}>{es?'Quitar imagen':'Remove image'}</button>}{field==='lockWallpaper'&&<button className="phone-pref-secondary" onClick={()=>open('lock')}>{es?'Ver pantalla bloqueada':'Preview lock screen'}</button>}</div></details>)}
      <details className="phone-pref-section"><summary><Bell size={20}/><span>{es?'Ajustes de notificaciones':'Notification settings'}</span><ChevronDown size={18}/></summary><div className="phone-pref-body"><p className="text-xs opacity-70">{es?'Mostrar en el centro de notificaciones del personaje. No modifica las push de ECHO.':'Show in this character’s notification center. Does not change ECHO push notifications.'}</p>{(['mail','messages','calls','pulse','calendar','notes','music','diary','memos','places','gallery','browser','screen-time','contacts'] as const).map(i=><label className="phone-pref-row" key={i}><span>{titles[i]}</span><input type="checkbox" role="switch" checked={!(phone.quietApps??[]).includes(i)} onChange={e=>save({...phoneRef.current,quietApps:e.target.checked?(phone.quietApps??[]).filter(x=>x!==i):[...new Set([...(phone.quietApps??[]),i])]})}/></label>)}</div></details>
      <details className="phone-pref-section"><summary><Lock size={20}/><span>{es?'PIN del teléfono y Secret Space':'Phone and Secret Space PIN'}</span><ChevronDown size={18}/></summary><div className="phone-pref-body"><p className="text-xs opacity-70">{es?'Bloqueo simbólico del personaje, no una protección adicional de la cuenta.':'Simulated character lock, not an extra account security boundary.'}</p><form className="space-y-3" onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget),p=String(data.get('phone')??''),secret=String(data.get('secret')??'');if((p&&!/^\\d{4}$/.test(p))||(secret&&!/^\\d{4}$/.test(secret)))return;save({...phoneRef.current,phonePin:p||undefined,secretPin:secret||phone.secretPin||'1428'});}}><label className="block text-xs">{es?'PIN teléfono (vacío = sin bloqueo)':'Phone PIN (empty = off)'}<input className="phone-pref-input" name="phone" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} defaultValue={phone.phonePin??''}/></label><label className="block text-xs">{es?'Nuevo PIN Secret Space':'New Secret Space PIN'}<input className="phone-pref-input" name="secret" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="••••"/></label>{!phone.secretPin&&<p className="text-xs opacity-60">{es?'PIN inicial de Secret Space: 1428.':'Initial Secret Space PIN: 1428.'}</p>}<button className="phone-pref-primary">{es?'Guardar PIN':'Save PIN'}</button></form></div></details>
      <button className="phone-pref-primary w-full" onClick={()=>open('home')}>{es?'Listo · volver al teléfono':'Done · back to phone'}</button>
    </div>}
    {screen === 'music' && <section className="phone-v2-music space-y-4 px-1">{(collection.error||globalPlayer.error)&&<p role="alert" className="text-xs text-rose-300">{collection.error||globalPlayer.error}</p>}<div className="phone-v2-music-hero"><p className="text-xs opacity-65">{account.name} · {es?'Biblioteca privada':'Private library'}</p><h2 className="text-3xl font-semibold">ECHO Music</h2><p className="text-xs opacity-65">{tracks.length} {es?'canciones':'tracks'}</p></div>
      {audio&&<div className="phone-v2-music-player space-y-3"><div className="mx-auto aspect-square w-full max-w-[280px] overflow-hidden rounded-2xl bg-white/10">{audio.track.coverPath?<img src={resolve(audio.track.coverPath)} alt="" className="h-full w-full object-cover"/>:<div className="grid h-full place-items-center"><Music2 size={60}/></div>}</div><div className="flex items-center gap-2"><div className="min-w-0 flex-1"><h3 className="truncate text-xl font-semibold">{audio.track.title}</h3><p className="truncate text-sm opacity-65">{audio.track.artistName??account.name}</p></div><button disabled={!collection.ready||collection.busy} aria-label={es?'Favorito':'Favorite'} aria-pressed={musicFavorites.includes(audio.track.id)} onClick={()=>favoriteTrack(audio.track.id)}><Heart fill={musicFavorites.includes(audio.track.id)?'currentColor':'none'}/></button></div><input aria-label={es?'Progreso':'Progress'} type="range" min={0} max={Math.max(1,duration)} step={0.1} value={Math.min(elapsed,Math.max(1,duration))} disabled={!duration} onChange={e=>globalPlayer.seek(Number(e.target.value))} className="w-full accent-white"/><div className="flex justify-between text-xs opacity-65"><span>{timeMusic(elapsed)}</span><span>{timeMusic(duration)}</span></div><div className="flex items-center justify-between gap-2"><button aria-label="Shuffle" aria-pressed={shuffle} onClick={()=>globalPlayer.setShuffle(!shuffle)}><Shuffle size={20}/></button><button aria-label="Previous" onClick={()=>skipMusic(-1)}><SkipBack size={24}/></button><button aria-label={playing?'Pause':'Play'} className="grid size-14 place-items-center rounded-full bg-white text-black" onClick={togglePlayer}>{playing?<Pause/>:<Play/>}</button><button aria-label="Next" onClick={()=>skipMusic(1)}><SkipForward size={24}/></button><button aria-label="Repeat" aria-pressed={repeat} onClick={()=>globalPlayer.setRepeat(!repeat)}><Repeat2 size={20}/></button></div></div>}
      <nav className="phone-v2-address-tabs flex gap-1 rounded-full p-1">{(['all','favorites','playlists'] as const).map((v,i)=><button key={v} className="flex-1 rounded-full py-2 text-xs" aria-pressed={musicTab===v} onClick={()=>{setMusicTab(v);setPlaylistId('');setMusicSearch('');}}>{es?['Biblioteca','Favoritas','Playlists'][i]:['Library','Favorites','Playlists'][i]}</button>)}</nav>
      {musicTab==='playlists'&&!playlist?<div className="space-y-2"><div className="flex gap-2"><input className="min-w-0 flex-1 rounded-xl bg-white/10 px-3 text-sm" maxLength={80} placeholder={es?'Nueva playlist':'New playlist'} value={playlistName} onChange={e=>setPlaylistName(e.target.value)}/><button disabled={!collection.ready||collection.busy} aria-label="Create playlist" className="rounded-full bg-white/10 p-3" onClick={addPlaylist}><Plus size={18}/></button></div>{playlists.map(p=><button key={p.id} className="phone-v2-music-row flex w-full items-center gap-3 text-left" onClick={()=>setPlaylistId(p.id)}><ListMusic size={25}/><span className="flex-1"><strong>{p.name}</strong><span className="block text-xs opacity-60">{p.trackIds.filter(id=>tracks.some(t=>t.id===id)).length} {es?'canciones':'tracks'}</span></span><ChevronRight size={16}/></button>)}</div>:<>{playlist&&<div className="flex items-center justify-between"><button onClick={()=>setPlaylistId('')}>‹ {playlist.name}</button><button className="text-xs text-rose-300" onClick={()=>{if(window.confirm(es?'¿Eliminar solo la playlist?':'Delete only this playlist?')){void collection.change({action:'delete',id:playlist.id}).then(ok=>{if(ok)setPlaylistId('');});}}}><Trash2 size={17}/></button></div>}<label className="phone-v2-address-search flex items-center gap-2"><Search size={17}/><input type="search" value={musicSearch} onChange={e=>setMusicSearch(e.target.value)} className="min-w-0 flex-1 bg-transparent py-3 outline-none" placeholder={es?'Buscar canciones o artistas':'Search songs or artists'}/></label>{musicRows.map(track=><div key={track.id} className="phone-v2-music-row flex flex-wrap items-center gap-2"><button className="flex min-w-0 flex-1 items-center gap-3 text-left" disabled={Boolean(loadingTrack)} onClick={()=>audio?.track.id===track.id?togglePlayer():void play(track)}><span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-white/10">{track.coverPath?<img src={resolve(track.coverPath)} alt="" className="h-full w-full object-cover"/>:<Music2 size={20}/>}</span><span className="min-w-0 flex-1"><strong className="block truncate text-sm">{track.title}</strong><span className="block truncate text-xs opacity-60">{track.artistName??account.name}</span></span>{audio?.track.id===track.id&&playing?<Pause size={16}/>:<Play size={16}/>}</button><button disabled={!collection.ready||collection.busy} aria-label="Favorite" aria-pressed={musicFavorites.includes(track.id)} onClick={()=>favoriteTrack(track.id)}><Heart size={17} fill={musicFavorites.includes(track.id)?'currentColor':'none'}/></button><button aria-label="Playlist actions" onClick={()=>setMusicMenu(musicMenu===track.id?'':track.id)}><Plus size={18}/></button>{musicMenu===track.id&&<div className="w-full space-y-2 rounded-xl bg-white/5 p-3">{playlists.map(p=><label key={p.id} className="flex gap-2 text-xs"><input type="checkbox" disabled={!collection.ready||collection.busy} checked={p.trackIds.includes(track.id)} onChange={()=>togglePlaylistTrack(p.id,track.id)}/>{p.name}</label>)}{!playlists.length&&<p className="text-xs opacity-65">{es?'Creá una playlist primero.':'Create a playlist first.'}</p>}</div>}</div>)}{!musicRows.length&&<p className="py-6 text-center text-sm opacity-60">{es?'No hay canciones en esta sección.':'No songs here yet.'}</p>}</>}
      <button type="button" className="rounded-full bg-white/10 px-5 py-3 text-sm font-semibold" onClick={()=>{if(!isActive)actions.switchIdentity(account.id);navigate('/music?view=library');}}>{es?'Abrir biblioteca completa · letras, créditos y compartir':'Open full library · lyrics, credits & sharing'}</button>
    </section>}
    {screen === 'calendar' ? <><div className="mb-3 grid grid-cols-2 gap-2"><button type="button" className="rounded-2xl border border-white/15 p-3 text-sm" onClick={()=>open('cycle')}>Your Cycle</button><button type="button" className="rounded-2xl border border-white/15 p-3 text-sm" onClick={()=>open('pregnancy')}>Pregnancy Journal</button></div><PhoneCalendar es={es} timezone={timeZone} routine={account.configuration?.routine?.entries ?? []} universeId={universeId} characterId={account.id} events={phone.events ?? []} onSave={events => save({ ...phone, events })} /></> : screen === 'notes' ? <PhoneNotes es={es} timezone={timeZone} universeId={universeId} characterId={account.id} notes={phone.notes ?? []} onSave={notes => save({ ...phone, notes })} /> : (screen === 'pulse' || screen === 'diary') && <section className="mt-4 space-y-3">
      <form id="phone-entry-editor" onSubmit={publish} className={`space-y-2 rounded-2xl p-3 ${glass}`}>
        {pulseTarget && <div className="flex justify-between gap-2 text-xs text-muted-foreground">
          <span className="truncate">{response?.kind === 'reply' ? (es ? 'En respuesta a' : 'Replying to') : (es ? 'Citando' : 'Quoting')} @{character(pulseTarget.characterId)?.handle}</span>
          <button type="button" onClick={() => setResponse(null)}>{es ? 'Cancelar' : 'Cancel'}</button>
        </div>}
        {screen === 'diary' && <input className={fieldClass} value={diaryTitle} maxLength={100} disabled={drafting}
          aria-label={es ? 'Título de la entrada' : 'Entry title'} placeholder={es ? 'Título de la entrada' : 'Entry title'}
          onChange={event => setDiaryTitle(event.target.value)} />}
        <textarea rows={screen === 'diary' ? 10 : 3} required aria-label={labels[screen]} placeholder={screen === 'pulse' ? (es ? `Escribir como @${account.handle}` : `Post as @${account.handle}`) : undefined} maxLength={textLimit} disabled={drafting} value={draft} onChange={event => setDraft(event.target.value)} className={fieldClass} />
        {<button type="button" aria-expanded={showDraftTools} onClick={() => setShowDraftTools(value => !value)} className="flex items-center gap-2 py-2 text-sm text-primary">
          <Sparkles size={16} /> {es ? 'Escribir con Kindroid' : 'Write with Kindroid'}
        </button>}
        {showDraftTools && <div className="space-y-2 rounded-xl border border-white/15 p-3">
          <input className={fieldClass} aria-label={es ? 'Indicaciones para Kindroid' : 'Instructions for Kindroid'} placeholder={es ? 'De qué escribir o qué cambiar' : 'What to write or change'} maxLength={300} value={direction} disabled={drafting} onChange={event => setDirection(event.target.value)} />
          <button type="button" disabled={drafting} onClick={() => void draftWithKindroid()} className="text-sm font-semibold text-primary disabled:opacity-50">
            {drafting ? (es ? 'Preparando borrador…' : 'Drafting…') : draft.trim() ? (es ? 'Reescribir borrador' : 'Rewrite draft') : (es ? 'Generar borrador' : 'Generate draft')}
          </button>
        </div>}
        <div className="flex flex-wrap items-center gap-3">
          <button className={primaryClass} disabled={!draft.trim() || drafting}>{screen === 'pulse' && !editingId ? (es ? 'Publicar' : 'Post') : (es ? 'Guardar' : 'Save')}</button>
          {editingId && <button type="button" className="text-sm" onClick={resetDraft}>{es ? 'Cancelar' : 'Cancel'}</button>}
        </div>
      </form>
      {screen === 'pulse' ? pulse.filter(item => character(item.characterId) && !character(item.characterId)?.archived).map(item => {
        const author = character(item.characterId);
        const target = pulse.find(post => post.id === (item.parentId ?? item.quoteId));
        return <article key={item.id} className={`space-y-2 rounded-2xl p-3 text-sm ${glass}`}>
          <p className="font-semibold">{author?.name} <span className="font-normal text-muted-foreground">@{author?.handle}</span></p>
          {item.parentId && target && <p className="text-xs text-muted-foreground">{es ? 'En respuesta a' : 'Replying to'} @{character(target.characterId)?.handle}</p>}
          <p className="whitespace-pre-wrap break-words">{item.text}</p>
          {item.quoteId && target && <blockquote className="break-words rounded-xl border border-border p-2 text-xs">@{character(target.characterId)?.handle} · {target.text}</blockquote>}
          <div className="flex gap-4 text-xs text-primary">
            <button type="button" onClick={() => { resetDraft(); setResponse({ id: item.id, kind: 'reply' }); }}>{es ? 'Responder' : 'Reply'}</button>
            <button type="button" onClick={() => { resetDraft(); setResponse({ id: item.id, kind: 'quote' }); }}>{es ? 'Citar' : 'Quote'}</button>
            {item.characterId === account.id && <button type="button" onClick={() => edit(item)}>{es ? 'Editar' : 'Edit'}</button>}
          </div>
        </article>;
      }) : screen === 'diary' ? entries.map(item => {
        const created = item.date ? new Date(item.date) : null;
        const stamp = created && Number.isFinite(created.getTime())
          ? formatTime({ day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }, created) : null;
        return <details key={item.id} className={`rounded-3xl px-5 py-4 sm:px-7 ${glass}`}>
          <summary className="cursor-pointer">
            {stamp && <time dateTime={item.date} className="mb-2 block text-xs text-white/70">{stamp}</time>}
            <span className="break-words font-display text-3xl">
              {item.title || (es ? 'Entrada sin título' : 'Untitled entry')}
            </span>
          </summary>
          <p className="mt-5 whitespace-pre-wrap break-words text-base leading-[1.95] text-white/90">{item.text}</p>
          <div className="mt-5 flex justify-end border-t border-white/15 pt-3">
            <button type="button" onClick={() => edit(item)} className="flex min-h-11 items-center gap-2 px-2 text-sm text-primary">
              <Pencil size={16} /> {es ? 'Editar' : 'Edit'}
            </button>
            <button type="button" aria-label={es ? 'Eliminar' : 'Delete'} className="grid size-11 place-items-center"
              onClick={() => { if (window.confirm(es ? '¿Eliminar esta entrada?' : 'Delete this entry?')) save({ ...phone, diary: entries.filter(entry => entry.id !== item.id) }); }}><Trash2 size={17} /></button>
          </div>
        </details>;
      }) : null}
    </section>}
  </main>;
  }
  return <>{renderPhoneScreen()}{audio&&screen!=='music'&&screen!=='messages'&&screen!=='home'&&screen!=='lock'&&<aside className="phone-v2-music-mini" aria-label={es?'Reproductor de música':'Music player'}><button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={()=>open('music')}><span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-white/10">{trackCover?<img src={trackCover} alt="" className="h-full w-full object-cover"/>:<Music2 size={17}/>}</span><span className="min-w-0 flex-1"><strong className="block truncate text-xs">{audio.track.title}</strong><span className="block truncate text-[10px] opacity-65">{audio.track.artistName??account.name}</span></span></button><button aria-label={playing?'Pause':'Play'} onClick={togglePlayer}>{playing?<Pause size={18}/>:<Play size={18}/>}</button><button aria-label="Next" onClick={()=>skipMusic(1)}><SkipForward size={18}/></button><button aria-label="Close player" onClick={globalPlayer.stop}><X size={16}/></button></aside>}</>;

}


type CalendarRoutine = { id: string; title: string; activity: string; weekdays: number[]; start: string; end: string; location: string; recurrence: string; date: string | null };
type CalendarProposal = { date: string; title: string; start: string; end: string | null; category: NonNullable<Entry['category']>; text: string };
const calendarKey = (d: Date) => d.toISOString().slice(0,10);
const calendarDate = (key: string) => new Date(key + 'T12:00:00Z');
const calendarColors = { work: '#e7b77b', personal: 'var(--phone-accent)', routine: '#9db8a5', social: '#b2a3e7', other: '#9cacc8' } as const;
function calendarToday(timezone?: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(new Date());
    return ['year','month','day'].map(k => parts.find(p => p.type === k)?.value).join('-');
  } catch { return calendarKey(new Date()); }
}
function PhoneCalendar({ es, timezone, routine, universeId, characterId, events, onSave }: {
  es: boolean; timezone?: string; routine: CalendarRoutine[]; universeId: string; characterId: string;
  events: Entry[]; onSave: (events: Entry[]) => boolean;
}) {
  const today = calendarToday(timezone);
  const [selected,setSelected] = useState(today);
  const [month,setMonth] = useState(today.slice(0,7));
  const [cycleMarks,setCycleMarks]=useState<Record<string,'recorded'|'estimated'|'spotting'>>({});
  useEffect(()=>{let active=true;setCycleMarks({});void customFetch<{marks:Record<string,'recorded'|'estimated'|'spotting'>}>('/api/character-phone/wellness/calendar?'+new URLSearchParams({universeId,characterId,month,today}),{responseType:'json'}).then(r=>{if(active)setCycleMarks(r.marks);}).catch(()=>{});return()=>{active=false;};},[universeId,characterId,month,today]);
  const [editor,setEditor] = useState<Entry | null>(null);
  const [direction,setDirection] = useState('');
  const [proposals,setProposals] = useState<CalendarProposal[]>([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const lang = es ? 'es-AR' : 'en-US';
  const first = calendarDate(month+'-01');
  const days = new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  const offset = (first.getUTCDay()+6)%7;
  const dates = Array.from({length:days},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
  const categories = es ? {work:'Trabajo',personal:'Personal',routine:'Rutina',social:'Social',other:'Otros'} : {work:'Work',personal:'Personal',routine:'Routine',social:'Social',other:'Other'};
  const panel = 'rounded-[26px] border border-white/10 bg-white/[0.045] p-4';
  const input = 'block w-full min-w-0 max-w-full rounded-xl border border-white/15 bg-[#252330] px-3 py-2.5 text-white placeholder:text-white/45 ';
  const btn = 'rounded-xl bg-[#df8fae] px-4 py-2.5 text-sm font-semibold text-[#20121a] disabled:opacity-40';
  function dayEvents(day: string) {
    const dow = calendarDate(day).getUTCDay() || 7;
    const recurring: Entry[] = routine.filter(r => r.title.trim() && (r.recurrence === 'once' ? r.date === day : r.weekdays.includes(dow))).map(r => ({id:'routine:'+r.id+':'+day,date:day,title:r.title,text:r.location,start:r.start,end:r.end,category:'routine'}));
    return [...events.filter(e=>e.date===day),...recurring].sort((a,b)=>(a.start??'').localeCompare(b.start??''));
  }
  const chosen = dayEvents(selected);
  const upcoming = dates.filter(d=>d>=today && d!==selected).flatMap(dayEvents).slice(0,8);
  function move(delta:number) {
    const d = new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+delta,1,12));
    const next = calendarKey(d);
    setMonth(next.slice(0,7)); setSelected(next); setEditor(null);
  }
  function newEvent() {
    setEditor({id:crypto.randomUUID(),date:selected,title:'',text:'',start:'',end:null,category:'personal',source:'manual'});
  }
  function saveEvent(event: FormEvent) {
    event.preventDefault();
    if(!editor?.date || !editor.title?.trim()) return;
    const next={...editor,title:editor.title.trim(),text:editor.text.trim(),start:editor.start||undefined,end:editor.start&&editor.end?editor.end:null};
    if(next.end && next.start && next.end<=next.start){setError(es?'La hora final debe ser posterior a la inicial.':'End time must be later than start.');return;}
    if(onSave([...events.filter(e=>e.id!==next.id),next])) {setSelected(next.date!);setMonth(next.date!.slice(0,7));setEditor(null);setError('');}
  }
  async function suggest() {
    if(busy)return;
    setBusy(true);setError('');setProposals([]);
    const from=selected;
    const daysAhead=Array.from({length:7},(_,i)=>{const d=calendarDate(from);d.setUTCDate(d.getUTCDate()+i);return calendarKey(d)});
    try{
      const existing=daysAhead.flatMap(dayEvents).slice(0,100).map(e=>({date:e.date!,title:(e.title||e.text).slice(0,500),...(e.start?{start:e.start}:{})}));
      const result=await customFetch<{events:CalendarProposal[]}>('/api/character-phone/calendar/suggest',{method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,characterId,from,direction,existing})});
      setProposals(result.events.filter(e=>daysAhead.includes(e.date)));
    }catch{setError(es?'No se pudo generar la agenda. Probá nuevamente.':'Could not generate suggestions. Try again.');}
    finally{setBusy(false);}
  }
  function accept(p:CalendarProposal,index:number) {
    const duplicate=dayEvents(p.date).some(e=>(e.title||e.text).trim().toLowerCase()===p.title.trim().toLowerCase() || (e.start && e.start<(p.end??p.start) && p.start<(e.end??e.start) ) || e.start===p.start);
    if(duplicate){setError(es?'Ya existe un evento igual o en ese horario.':'An event already exists at that time.');return;}
    if(onSave([...events,{...p,id:crypto.randomUUID(),source:'ai'}])){setProposals(old=>old.filter((_,i)=>i!==index));setError('');}
  }
  function renderEvent(e:Entry) {
    const locked=e.id.startsWith('routine:');
    const category=e.category??'other';
    return <article key={e.id} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
      <div className="w-9 shrink-0 text-center font-display text-2xl" style={{color:calendarColors[category]}}>{e.date?.slice(-2)}</div>
      <div className="min-w-0 flex-1 border-l border-white/15 pl-3">
        <p className="break-words text-sm font-medium">{e.title||e.text}</p>
        <p className="mt-1 text-xs text-white/60">{e.start?(e.start+(e.end?' – '+e.end:'')):(es?'Todo el día':'All day')} · {categories[category]}{e.source==='ai'?' · IA':''}</p>
        {e.title&&e.text&&<p className="mt-1 break-words text-xs text-white/70">{e.text}</p>}
      </div>
      {!locked&&<div className="flex shrink-0 gap-1">
        <button type="button" aria-label={es?'Editar evento':'Edit event'} className="grid size-9 place-items-center text-white/75" onClick={()=>setEditor({...e,title:e.title||e.text,text:e.title?e.text:''})}><Pencil size={16}/></button>
        <button type="button" aria-label={es?'Eliminar evento':'Delete event'} className="grid size-9 place-items-center text-white/65" onClick={()=>{if(window.confirm(es?'¿Eliminar evento?':'Delete event?'))onSave(events.filter(x=>x.id!==e.id));}}><Trash2 size={16}/></button>
      </div>}
    </article>;
  }
  return <section className="phone-v2-calendar mt-4 space-y-4 pb-4">
    <div className="flex items-center justify-between gap-2">
      <div><h2 className="font-display text-3xl font-semibold tracking-tight capitalize">{new Intl.DateTimeFormat(lang,{month:'long',year:'numeric',timeZone:'UTC'}).format(first)}</h2><p className="mt-1 text-xs text-white/55">{timezone|| (es?'Hora local':'Local time')}</p></div>
      <div className="flex gap-1"><button aria-label={es?'Mes anterior':'Previous month'} className="grid size-10 place-items-center rounded-full border border-white/15" onClick={()=>move(-1)}><ChevronLeft size={18}/></button><button aria-label={es?'Mes siguiente':'Next month'} className="grid size-10 place-items-center rounded-full border border-white/15" onClick={()=>move(1)}><ChevronRight size={18}/></button></div>
    </div>
    <div className={panel}>
      <div className="grid grid-cols-7 gap-1 text-center">
        {(es?['Lu','Ma','Mi','Ju','Vi','Sá','Do']:['M','T','W','T','F','S','S']).map((d,i)=><span key={i} className="py-2 text-[11px] text-white/45">{d}</span>)}
        {Array.from({length:offset},(_,i)=><span key={'blank'+i}/>)}
        {dates.map(day=><button type="button" key={day} aria-pressed={selected===day} aria-label={day} onClick={()=>{setSelected(day);setEditor(null);}} className={'phone-v2-calendar-day relative mx-auto flex h-11 w-full max-w-11 flex-col items-center justify-center rounded-full text-sm '+(selected===day?'phone-v2-calendar-selected':day===today?'phone-v2-calendar-today':'text-white/80')}>
          {Number(day.slice(-2))}{cycleMarks[day]&&<span aria-label={es?'Marca privada del ciclo':'Private cycle marker'} className={'absolute right-0 top-0 size-2 rounded-full '+(cycleMarks[day]==='recorded'?'bg-rose-500':cycleMarks[day]==='spotting'?'bg-purple-400':'border border-rose-400')}/>}<span className="absolute bottom-1.5 flex gap-0.5">{Array.from(new Set(dayEvents(day).map(e=>e.category??'other'))).slice(0,3).map(c=><span key={c} className="size-1 rounded-full" style={{background:selected===day?'var(--phone-on-accent)':calendarColors[c]}}/>)}</span>
        </button>)}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={btn} onClick={newEvent}>+ {es?'Evento':'Event'}</button>
      <button type="button" className="flex items-center gap-2 rounded-xl border border-[#df8fae]/50 px-3 py-2.5 text-sm text-[#df8fae]" onClick={()=>{setSelected(today);setMonth(today.slice(0,7));setEditor(null);}}>{es?'Hoy':'Today'}</button>
    </div>
    {error&&<p role="alert" className="text-sm text-rose-300">{error}</p>}
    {editor&&<form onSubmit={saveEvent} className={panel+' space-y-3'}>
      <input aria-label={es?'Título':'Title'} className={input} required maxLength={120} placeholder={es?'Título del evento':'Event title'} value={editor.title??''} onChange={e=>setEditor({...editor,title:e.target.value})}/>
      <label className="block space-y-1 text-xs text-white/75">{es?'Fecha':'Date'}<input className={input} type="date" required value={editor.date??''} onChange={e=>setEditor({...editor,date:e.target.value})}/></label>
      <div className="grid grid-cols-2 gap-2">{(['start','end'] as const).map(k=><label key={k} className="min-w-0 space-y-1 text-xs text-white/75">{k==='start'?(es?'Desde':'From'):(es?'Hasta':'Until')}<input className={input} type="time" value={editor[k]??''} onChange={e=>setEditor({...editor,[k]:e.target.value})}/></label>)}</div>
      <select className={input} aria-label={es?'Categoría':'Category'} value={editor.category??'other'} onChange={e=>setEditor({...editor,category:e.target.value as Entry['category']})}>{Object.entries(categories).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
      <textarea className={input} rows={2} maxLength={500} placeholder={es?'Detalles (opcional)':'Details (optional)'} value={editor.text} onChange={e=>setEditor({...editor,text:e.target.value})}/>
      <div className="flex gap-3"><button className={btn}>{es?'Guardar':'Save'}</button><button type="button" className="text-sm text-white/75" onClick={()=>setEditor(null)}>{es?'Cancelar':'Cancel'}</button></div>
    </form>}
    <div className="space-y-2"><h3 className="text-xs uppercase tracking-[0.18em] text-white/60">{new Intl.DateTimeFormat(lang,{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(calendarDate(selected))}</h3>
      {chosen.length?chosen.map(renderEvent):<p className="rounded-2xl border border-dashed border-white/15 p-4 text-sm text-white/55">{es?'Sin eventos para este día.':'No events for this day.'}</p>}
    </div>
    <div className={panel+' space-y-3'}>
      <h3 className="flex items-center gap-2 text-sm font-medium text-[#df8fae]"><Sparkles size={16}/>{es?'Planificar con IA':'Plan with AI'}</h3>
      <p className="text-xs leading-relaxed text-white/65">{es?'Generá sugerencias para siete días desde la fecha elegida, según la rutina del personaje. Revisalas antes de guardarlas.':'Generate seven days of suggestions from the selected date using the character’s routine. Review before saving.'}</p>
      <input className={input} maxLength={300} value={direction} onChange={e=>setDirection(e.target.value)} placeholder={es?'Indicaciones opcionales':'Optional instructions'}/>
      <button type="button" disabled={busy} className={btn} onClick={()=>void suggest()}>{busy?(es?'Generando…':'Generating…'):(es?'Generar agenda':'Generate schedule')}</button>
      {proposals.map((p,i)=><div key={p.date+p.title+i} className="space-y-2 rounded-xl border border-white/15 p-3 text-sm"><p>{p.title}</p><p className="text-xs text-white/65">{p.date} · {p.start}{p.end?' – '+p.end:''} · {categories[p.category]}</p>{p.text&&<p className="text-xs text-white/75">{p.text}</p>}<div className="flex gap-4"><button type="button" className="text-[#df8fae]" onClick={()=>accept(p,i)}>{es?'Agregar':'Add'}</button><button type="button" className="text-white/65" onClick={()=>setProposals(old=>old.filter((_,n)=>n!==i))}>{es?'Descartar':'Dismiss'}</button></div></div>)}
    </div>
    {upcoming.length>0&&<div className="space-y-2"><h3 className="text-xs uppercase tracking-[0.18em] text-white/60">{es?'Próximos eventos':'Up next'}</h3>{upcoming.map(renderEvent)}</div>}
  </section>;
}


const noteColors = ['#df8fae','#e7b77b','#9db8a5','#9cbbcb','#b2a3e7'] as const;
function PhoneNotes({es,timezone,universeId,characterId,notes,onSave}: {
  es:boolean; timezone?:string; universeId:string; characterId:string; notes:Entry[]; onSave:(notes:Entry[])=>boolean;
}) {
  const [tab,setTab]=useState<'quick'|'note'>('quick');
  const [editor,setEditor]=useState<Entry|null>(null);
  const [query,setQuery]=useState('');
  const [direction,setDirection]=useState('');
  const [showAI,setShowAI]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const request=useRef(0);
  useEffect(()=>()=>{request.current++;},[]);
  const field='w-full min-w-0 rounded-xl border border-white/15 bg-[#252330] px-3 py-3 text-white placeholder:text-white/40';
  const panel='rounded-[26px] border border-white/10 bg-white/[0.045] p-4';
  const color=(n:Entry)=>noteColors.find(c=>c===n.color)??noteColors[0];
  const kind=(n:Entry)=>n.noteType??(n.title?'note':'quick');
  const title=(n:Entry)=>n.title?.trim()||n.text.split('\n')[0];
  function stamp(n:Entry){
    const raw=n.updatedAt??n.createdAt??n.date;
    if(!raw)return es?'Sin fecha':'Undated';
    const d=new Date(raw);
    if(!Number.isFinite(d.getTime()))return es?'Sin fecha':'Undated';
    const minutes=Math.max(0,Math.floor((Date.now()-d.getTime())/60000));
    if(minutes<1)return es?'Ahora':'Just now';
    if(minutes<60)return es?'Hace '+minutes+' min':minutes+' min ago';
    const localDay=(v:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(v);
    try{if(localDay(d)===localDay(new Date()))return es?'Hoy':'Today';}catch{/* invalid timezone */}
    return new Intl.DateTimeFormat(es?'es-AR':'en-US',{day:'numeric',month:'short',year:'numeric'}).format(d);
  }
  function openNote(n?:Entry){
    request.current++;setBusy(false);setError('');setDirection('');setShowAI(false);
    setEditor(n?{...n,noteType:kind(n),color:color(n)}:{id:crypto.randomUUID(),text:'',title:'',noteType:tab,color:noteColors[notes.length%noteColors.length],createdAt:new Date().toISOString()});
  }
  function closeNote(){request.current++;setBusy(false);setEditor(null);setError('');}
  function saveNote(e:FormEvent){
    e.preventDefault();
    if(!editor||busy||!editor.text.trim())return;
    const next={...editor,text:editor.text.trim(),title:editor.title?.trim()||undefined,updatedAt:new Date().toISOString()};
    if(onSave([next,...notes.filter(n=>n.id!==next.id)])){setTab(kind(next));closeNote();}
    else setError(es?'No se pudo guardar la nota.':'Could not save note.');
  }
  async function generate(){
    if(!editor||busy)return;
    const current=++request.current;setBusy(true);setError('');
    try{
      const hint=(editor.noteType==='note'?'Organized note with concise lines. ':'Quick personal reminder or short fragment. ')+(editor.title?'Topic: '+editor.title+'. ':'')+direction;
      const result=await customFetch<{text:string}>('/api/character-phone/draft',{method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,characterId,kind:'notes',noteMode:editor.noteType,draft:editor.text,direction:hint.slice(0,300),replyContext:''})});
      if(current===request.current)setEditor(n=>n?{...n,text:result.text}:n);
    }catch{if(current===request.current)setError(es?'No se pudo generar la nota con IA. Probá nuevamente.':'Could not generate note with AI. Try again.');}
    finally{if(current===request.current)setBusy(false);}
  }
  const visible=notes.filter(n=>kind(n)===tab&&(title(n)+' '+n.text).toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>(b.updatedAt??b.createdAt??b.date??'').localeCompare(a.updatedAt??a.createdAt??a.date??''));
  return <section className="phone-v2-notes mt-4 space-y-4 pb-8 text-[#eee9e4]">
    {editor?<form onSubmit={saveNote} className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={closeNote} className="flex items-center gap-1 py-2 text-sm text-white/65"><ChevronLeft size={18}/>{es?'Notas':'Notes'}</button>
        <button type="submit" disabled={busy||!editor.text.trim()} className="rounded-full bg-[#df8fae] px-5 py-2.5 text-sm font-medium text-[#21131b] disabled:opacity-40">{es?'Guardar':'Save'}</button>
      </div>
      <p className="text-xs text-white/45">{stamp(editor)}</p>
      <div className="flex gap-2">
        {(['quick','note'] as const).map(t=><button key={t} type="button" disabled={busy} aria-pressed={editor.noteType===t} className={'rounded-full border px-4 py-2 text-sm '+(editor.noteType===t?'border-[#df8fae] text-[#df8fae]':'border-white/15 text-white/65')} onClick={()=>setEditor({...editor,noteType:t})}>{t==='quick'?'Quick Notes':'Notes'}</button>)}
      </div>
      <div className="phone-v2-note-paper" style={{borderColor:color(editor)+'66',background:`color-mix(in srgb, ${color(editor)} 9%, var(--phone-glass))`}}>
      <input className="phone-v2-note-title w-full bg-transparent py-2 text-xl outline-none" aria-label={es?'Título':'Title'} placeholder={es?'Título (opcional)':'Title (optional)'} maxLength={100} disabled={busy} value={editor.title??''} onChange={e=>setEditor({...editor,title:e.target.value})}/>
      <div className="flex items-center gap-3" aria-label={es?'Color de nota':'Note color'}>
        {noteColors.map((c,i)=><button type="button" key={c} disabled={busy} aria-label={(es?'Color ':'Color ')+(i+1)} aria-pressed={color(editor)===c} className="grid size-9 place-items-center rounded-full border border-white/15" style={{background:c,color:'#21131b'}} onClick={()=>setEditor({...editor,color:c})}>{color(editor)===c&&<Check size={17}/>}</button>)}
      </div>
      <textarea className="phone-v2-note-body w-full resize-none bg-transparent text-base leading-relaxed outline-none" rows={editor.noteType==='note'?12:5} maxLength={editor.noteType==='note'?6000:Math.max(500,editor.text.length)} required disabled={busy} placeholder={es?'Escribí algo…':'Write something…'} value={editor.text} onChange={e=>setEditor({...editor,text:e.target.value})}/>
      <p className="text-right text-xs text-white/45">{editor.text.length} / {editor.noteType==='note'?6000:Math.max(500,editor.text.length)}</p>
      </div>
      <button type="button" className="flex items-center gap-2 text-sm text-[#df8fae]" aria-expanded={showAI} onClick={()=>setShowAI(x=>!x)}><Sparkles size={17}/>{es?'Escribir con IA':'Write with AI'}</button>
      {showAI&&<div className={panel+' space-y-3'}>
        <input className={field} maxLength={300} disabled={busy} value={direction} onChange={e=>setDirection(e.target.value)} placeholder={es?'¿Sobre qué escribir?':'What should this note be about?'}/>
        <button type="button" disabled={busy} onClick={()=>void generate()} className="text-sm font-medium text-[#df8fae] disabled:opacity-40">{busy?(es?'Generando…':'Generating…'):(editor.text.trim()?(es?'Reescribir':'Rewrite'):(es?'Generar nota':'Generate note'))}</button>
      </div>}
      {notes.some(n=>n.id===editor.id)&&<button type="button" disabled={busy} className="flex items-center gap-2 text-sm text-white/55" onClick={()=>{if(window.confirm(es?'¿Eliminar esta nota?':'Delete this note?')&&onSave(notes.filter(n=>n.id!==editor.id)))closeNote();}}><Trash2 size={16}/>{es?'Eliminar nota':'Delete note'}</button>}
    </form>:<>
      <div className="flex items-end justify-between gap-4">
        <div><p className="mb-1 text-xs text-white/45">{tab==='quick'?'the loose pieces':'organized thoughts'}</p><h2 className="font-display text-3xl font-semibold tracking-tight">{tab==='quick'?'Quick Notes':'Notes'}</h2></div>
        <button type="button" aria-label={es?'Nueva nota':'New note'} className="grid size-12 shrink-0 place-items-center rounded-full bg-[#df8fae] text-3xl font-light text-[#21131b]" onClick={()=>openNote()}>+</button>
      </div>
      <div className="flex gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1">
        {(['quick','note'] as const).map(t=><button type="button" key={t} aria-pressed={tab===t} className={'flex-1 rounded-full px-3 py-2 text-sm '+(tab===t?'bg-white/10 text-[#eee9e4]':'text-white/50')} onClick={()=>setTab(t)}>{t==='quick'?'Quick Notes':'Notes'}</button>)}
      </div>
      {notes.length>0&&<input type="search" className={field} aria-label={es?'Buscar notas':'Search notes'} placeholder={es?'Buscar…':'Search…'} value={query} onChange={e=>setQuery(e.target.value)}/>}
      <div className={tab==='quick'?'grid grid-cols-2 gap-3':'space-y-2'}>
        {visible.map(n=><button type="button" key={n.id} onClick={()=>openNote(n)} className={tab==='quick'?'phone-v2-postit flex min-h-[128px] w-full flex-col gap-2 text-left':'phone-v2-long-note flex w-full items-start gap-3 text-left'} style={{borderColor:color(n)+'55',background:`color-mix(in srgb, ${color(n)} ${tab==='quick'?18:6}%, var(--phone-glass))`}}>
          <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{background:color(n)}}/>
          <span className="w-full min-w-0 flex-1">
            <span className={'block whitespace-pre-wrap break-words '+(tab==='note'?'text-base font-semibold leading-snug':'line-clamp-5 text-sm leading-relaxed')}>{tab==='quick'?(n.title||n.text):title(n)}</span>
            <span className="mt-2 block text-xs text-white/40">{tab==='note'?n.text.split('\n').length+' '+(es?'líneas':'lines')+' · ':''}{stamp(n)}</span>
            {(tab==='note'||n.title)&&<span className="mt-3 block truncate text-sm text-white/45">{n.text}</span>}
          </span>{tab==='note'&&<ChevronRight className="mt-1 shrink-0 text-white/30" size={17}/>}
        </button>)}
        {!visible.length&&<p className="col-span-full rounded-[26px] border border-dashed border-white/15 p-6 text-sm leading-relaxed text-white/50">{query?(es?'No hay coincidencias.':'No matches.'):(es?'Todavía no hay notas acá. Tocá + para crear una.':'Nothing here yet. Tap + to write a note.')}</p>}
      </div>
    </>}
    {error&&<p role="alert" className="text-sm text-rose-300">{error}</p>}
  </section>;
}
