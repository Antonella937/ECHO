import {ChatIdentity,HeldMessage,OwnMessageActions,ChatActionMenu} from '@/components/echo/chat-controls';
import MemeMaker from '@/components/echo/meme-maker';
import { HybridChannelPanel } from '@/components/echo/hybrid-channel-panel';
import { useAutosizeComposer } from '@/hooks/use-autosize-composer';
import { SceneStage } from '@/components/echo/scene-stage';
import { uploadPrivateFile, useMediaResolver } from '@/lib/media';
import { SceneCanonReview } from '@/components/echo/scene-canon-review';
import { FormattingToolbar } from '@/components/echo/formatting-toolbar';
import { SocialText } from '@/components/echo/social-text';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useUser } from '@clerk/react';
import { customFetch } from '@workspace/api-client-react';
import { getActiveUniverseId } from '@/store/persistence';
import { useSocial } from '@/store/social-store';
import { useLanguage } from '@/lib/i18n';
import { Link, useSearch } from 'wouter';
import { PenSquare, UserRound, UsersRound, ChevronLeft } from 'lucide-react';
import { CharacterAvatar } from '@/components/echo/avatar';

const sceneLabels: Record<string, Record<string,string>> = {"en":{"Volver a mensajes":"Back to messages","Crear nueva escena":"Create new scene","Crear escena":"Create scene","Mis escenas":"My scenes","Participantes":"Participants","Turnos y estado":"Turns and status","Autonomía de respuesta":"Reply autonomy","Automático":"Automatic","Manual":"Manual","Por orden":"Ordered","Elegir personaje":"Choose character","Presencia narrativa":"Narrative presence","Presente":"Present","Ausente":"Absent","Se retiró":"Left","Pausar":"Pause","Reanudar":"Resume","Finalizar":"Finish","Eliminar escena definitivamente":"Delete scene permanently","Continuar escena":"Continue scene","Enviar":"Send","Crear":"Create","Título":"Title","Premisa":"Premise","Canon principal":"Main canon","Universo alternativo":"Alternate universe","Elegir próximo turno":"Choose next turn","Escribí en la escena…":"Write in scene…","Estilo de escritura de IA":"AI writing style","Natural / Conversacional":"Natural / Conversational","Cinematográfico":"Cinematic","Literario / Descriptivo":"Literary / Descriptive","Breve / Directo":"Concise / Direct"},"pt":{"Volver a mensajes":"Voltar às mensagens","Crear nueva escena":"Criar nova cena","Crear escena":"Criar cena","Mis escenas":"Minhas cenas","Participantes":"Participantes","Turnos y estado":"Turnos e estado","Autonomía de respuesta":"Respostas automáticas","Automático":"Automático","Manual":"Manual","Por orden":"Em ordem","Elegir personaje":"Escolher personagem","Presencia narrativa":"Presença narrativa","Presente":"Presente","Ausente":"Ausente","Se retiró":"Saiu","Pausar":"Pausar","Reanudar":"Retomar","Finalizar":"Finalizar","Eliminar escena definitivamente":"Excluir cena definitivamente","Continuar escena":"Continuar cena","Enviar":"Enviar","Crear":"Criar","Título":"Título","Premisa":"Premissa","Canon principal":"Cânone principal","Universo alternativo":"Universo alternativo","Elegir próximo turno":"Escolher próximo turno","Escribí en la escena…":"Escreva na cena…","Estilo de escritura de IA":"Estilo de escrita da IA","Natural / Conversacional":"Natural / Conversacional","Cinematográfico":"Cinematográfico","Literario / Descriptivo":"Literário / Descritivo","Breve / Directo":"Breve / Direto"},"fr":{"Volver a mensajes":"Retour aux messages","Crear nueva escena":"Créer une scène","Crear escena":"Créer une scène","Mis escenas":"Mes scènes","Participantes":"Participants","Turnos y estado":"Tours et état","Autonomía de respuesta":"Réponses automatiques","Automático":"Automatique","Manual":"Manuel","Por orden":"Dans l’ordre","Elegir personaje":"Choisir un personnage","Presencia narrativa":"Présence narrative","Presente":"Présent","Ausente":"Absent","Se retiró":"Parti","Pausar":"Pause","Reanudar":"Reprendre","Finalizar":"Terminer","Eliminar escena definitivamente":"Supprimer définitivement la scène","Continuar escena":"Continuer la scène","Enviar":"Envoyer","Crear":"Créer","Título":"Titre","Premisa":"Prémisse","Canon principal":"Canon principal","Universo alternativo":"Univers alternatif","Elegir próximo turno":"Choisir le prochain tour","Escribí en la escena…":"Écrire dans la scène…","Estilo de escritura de IA":"Style d’écriture de l’IA","Natural / Conversacional":"Naturel / Conversationnel","Cinematográfico":"Cinématographique","Literario / Descriptivo":"Littéraire / Descriptif","Breve / Directo":"Bref / Direct"},"de":{"Volver a mensajes":"Zurück zu Nachrichten","Crear nueva escena":"Neue Szene erstellen","Crear escena":"Szene erstellen","Mis escenas":"Meine Szenen","Participantes":"Teilnehmende","Turnos y estado":"Runden und Status","Autonomía de respuesta":"Automatische Antworten","Automático":"Automatisch","Manual":"Manuell","Por orden":"Der Reihe nach","Elegir personaje":"Figur wählen","Presencia narrativa":"Erzählerische Präsenz","Presente":"Anwesend","Ausente":"Abwesend","Se retiró":"Verlassen","Pausar":"Pausieren","Reanudar":"Fortsetzen","Finalizar":"Beenden","Eliminar escena definitivamente":"Szene endgültig löschen","Continuar escena":"Szene fortsetzen","Enviar":"Senden","Crear":"Erstellen","Título":"Titel","Premisa":"Prämisse","Canon principal":"Hauptkanon","Universo alternativo":"Alternatives Universum","Elegir próximo turno":"Nächsten Zug wählen","Escribí en la escena…":"In Szene schreiben…","Estilo de escritura de IA":"KI-Schreibstil","Natural / Conversacional":"Natürlich / Gesprächig","Cinematográfico":"Filmisch","Literario / Descriptivo":"Literarisch / Beschreibend","Breve / Directo":"Kurz / Direkt"},"it":{"Volver a mensajes":"Torna ai messaggi","Crear nueva escena":"Crea una scena","Crear escena":"Crea scena","Mis escenas":"Le mie scene","Participantes":"Partecipanti","Turnos y estado":"Turni e stato","Autonomía de respuesta":"Risposte automatiche","Automático":"Automatico","Manual":"Manuale","Por orden":"In ordine","Elegir personaje":"Scegli personaggio","Presencia narrativa":"Presenza narrativa","Presente":"Presente","Ausente":"Assente","Se retiró":"Uscito","Pausar":"Pausa","Reanudar":"Riprendi","Finalizar":"Termina","Eliminar escena definitivamente":"Elimina definitivamente la scena","Continuar escena":"Continua scena","Enviar":"Invia","Crear":"Crea","Título":"Titolo","Premisa":"Premessa","Canon principal":"Canone principale","Universo alternativo":"Universo alternativo","Elegir próximo turno":"Scegli prossimo turno","Escribí en la escena…":"Scrivi nella scena…","Estilo de escritura de IA":"Stile di scrittura IA","Natural / Conversacional":"Naturale / Conversazionale","Cinematográfico":"Cinematografico","Literario / Descriptivo":"Letterario / Descrittivo","Breve / Directo":"Breve / Diretto"},"ko":{"Volver a mensajes":"메시지로 돌아가기","Crear nueva escena":"새 장면 만들기","Crear escena":"장면 만들기","Mis escenas":"내 장면","Participantes":"참가자","Turnos y estado":"차례와 상태","Autonomía de respuesta":"자동 응답","Automático":"자동","Manual":"수동","Por orden":"순서대로","Elegir personaje":"캐릭터 선택","Presencia narrativa":"장면 참여 상태","Presente":"참석","Ausente":"부재","Se retiró":"퇴장","Pausar":"일시정지","Reanudar":"재개","Finalizar":"종료","Eliminar escena definitivamente":"장면 영구 삭제","Continuar escena":"장면 계속","Enviar":"보내기","Crear":"만들기","Título":"제목","Premisa":"전제","Canon principal":"메인 설정","Universo alternativo":"대체 세계관","Elegir próximo turno":"다음 차례 선택","Escribí en la escena…":"장면에 입력…","Estilo de escritura de IA":"AI 글쓰기 스타일","Natural / Conversacional":"자연스러움 / 대화체","Cinematográfico":"영화적","Literario / Descriptivo":"문학적 / 묘사적","Breve / Directo":"간결 / 직접적"},"ja":{"Volver a mensajes":"メッセージに戻る","Crear nueva escena":"新しいシーンを作成","Crear escena":"シーンを作成","Mis escenas":"マイシーン","Participantes":"参加者","Turnos y estado":"ターンと状態","Autonomía de respuesta":"自動返信","Automático":"自動","Manual":"手動","Por orden":"順番に","Elegir personaje":"キャラクターを選択","Presencia narrativa":"シーン内の参加状況","Presente":"参加中","Ausente":"不在","Se retiró":"退出済み","Pausar":"一時停止","Reanudar":"再開","Finalizar":"終了","Eliminar escena definitivamente":"シーンを完全に削除","Continuar escena":"シーンを続ける","Enviar":"送信","Crear":"作成","Título":"タイトル","Premisa":"前提","Canon principal":"メイン設定","Universo alternativo":"別の世界線","Elegir próximo turno":"次のターンを選択","Escribí en la escena…":"シーンに入力…","Estilo de escritura de IA":"AIの文体","Natural / Conversacional":"自然 / 会話調","Cinematográfico":"映画的","Literario / Descriptivo":"文学的 / 描写的","Breve / Directo":"簡潔 / 直接的"},"zh":{"Volver a mensajes":"返回消息","Crear nueva escena":"创建新场景","Crear escena":"创建场景","Mis escenas":"我的场景","Participantes":"参与者","Turnos y estado":"轮次与状态","Autonomía de respuesta":"自动回复","Automático":"自动","Manual":"手动","Por orden":"按顺序","Elegir personaje":"选择角色","Presencia narrativa":"场景参与状态","Presente":"在场","Ausente":"缺席","Se retiró":"已离开","Pausar":"暂停","Reanudar":"继续","Finalizar":"结束","Eliminar escena definitivamente":"永久删除场景","Continuar escena":"继续场景","Enviar":"发送","Crear":"创建","Título":"标题","Premisa":"前提","Canon principal":"主线设定","Universo alternativo":"平行宇宙","Elegir próximo turno":"选择下一轮","Escribí en la escena…":"在场景中输入…","Estilo de escritura de IA":"AI写作风格","Natural / Conversacional":"自然 / 对话式","Cinematográfico":"电影风格","Literario / Descriptivo":"文学 / 描写式","Breve / Directo":"简洁 / 直接"}};
type Scene = { sceneId: string; title: string; premise: string; canon: 'main'|'alternate'; participantIds: string[]; status: string; turnSettings?: { mode: 'automatic'|'manual'|'ordered'; order: string[]; nextCharacterId: string|null; cursor: number; style?: 'natural'|'cinematic'|'literary'|'concise'; autoReply?: boolean; kindroidGroupId?: string|null } };
type SceneView = "text" | "visual";
type SceneEvent = { eventId: string; actorId: string; text: string; visibility: string; createdAt: string; photoPath?: string | null; reactions?:Record<string,string>; savedByIds?:string[] };
export default function ScenesPage() {
 const {me,universeId}=useSocial();const {user}=useUser();const [selected,setSelected]=useState<string|null>(null);
 return <ScenesView key={JSON.stringify([user?.id,universeId,me.id])} selected={selected} setSelected={setSelected}/>;
}
function ScenesView({selected,setSelected}:{selected:string|null;setSelected:(id:string|null)=>void}) {
  const { user } = useUser();
  const search=useSearch();
  const backToMessages=new URLSearchParams(search).get('from')==='groups'?'/messages?view=groups':'/messages';
  const { state, me } = useSocial();
  const lang = useLanguage();
  const es = lang === 'es';
  const st = (label:string) => es ? label : (sceneLabels[lang]?.[label] ?? sceneLabels.en[label] ?? label);
  const universeId = user?.id ? getActiveUniverseId(user.id) : 'primary';
  const [scenes,setScenes] = useState<Scene[]>([]);
  const [sceneToolsOpen,setSceneToolsOpen]=useState(false);
  const [formattingOpen,setFormattingOpen]=useState(false);
  const sceneFileRef=useRef<HTMLInputElement>(null);
  const [copiedSceneEventId,setCopiedSceneEventId]=useState<string|null>(null);
  const [events,setEvents] = useState<SceneEvent[]>([]);
  const [presence,setPresence] = useState<Record<string,'present'|'absent'|'left'>>({});
  const [title,setTitle] = useState('');
  const [premise,setPremise] = useState('');
  const [createMode,setCreateMode] = useState<'automatic'|'manual'>('manual');
  const [createView, setCreateView] = useState<SceneView>('text');
  const [canon,setCanon] = useState<'main'|'alternate'>('main');
  const [participants,setParticipants] = useState<string[]>([]);
  const [message,setMessage] = useState('');
  const [scenePhoto, setScenePhoto] = useState<{ sceneId: string; file: File } | null>(null);
  const sceneMessageRef = useAutosizeComposer(message);
  const sceneEventsScrollRef = useRef<HTMLDivElement>(null);
  useEffect(()=>{if(selected && events.length){const container=sceneEventsScrollRef.current;if(container)container.scrollTo({top:container.scrollHeight,behavior:'smooth'});}},[selected,events.length]);
  const [nextSpeaker,setNextSpeaker] = useState('');
  const [sceneKindroidGroupId,setSceneKindroidGroupId] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [showCreate,setShowCreate] = useState(false);
  const [showSceneSettings,setShowSceneSettings] = useState(false);
  const wallpaperKey = user?.id && selected ? `echo:scene-wallpaper:${user.id}:${universeId}:${me.id}:${selected}` : '';
  const preferenceScope = user?.id ? `echo:scene-visual:${user.id}:${universeId}:${me.id}:` : '';
  const visualPreferenceKey = preferenceScope && selected ? preferenceScope + selected : '';
  const [sceneViews, setSceneViews] = useState<Record<string, SceneView>>({});
  let sceneView: SceneView = sceneViews[visualPreferenceKey] ?? 'text';
  if (visualPreferenceKey && !sceneViews[visualPreferenceKey]) {
    try {
      if (localStorage.getItem(visualPreferenceKey) === '1') sceneView = 'visual';
    } catch {
      // Text is the default when storage is unavailable.
    }
  }
  const showVisualScene = sceneView === 'visual';

  function saveSceneView(sceneId: string, view: SceneView) {
    if (!preferenceScope) return;
    const key = preferenceScope + sceneId;
    setSceneViews(previous => ({ ...previous, [key]: view }));
    try {
      if (view === 'visual') localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch {
      // Keep the selection available for this visit when storage is unavailable.
    }
  }

  const [sceneWallpaper,setSceneWallpaper] = useState('');
  const resolveMedia = useMediaResolver();
  const [groupBackgroundId,setGroupBackgroundId] = useState('');
  const [matchingGroups,setMatchingGroups] = useState<Array<{id:string;name:string;participantIds:string[]}>>([]);
  useEffect(()=>{const scene=scenes.find(item=>item.sceneId===selected);setMatchingGroups([]);if(!scene||!user?.id)return;let cancelled=false;customFetch<{groups:Array<{id:string;name:string;participantIds:string[]}>}>(`/api/group-dms?${new URLSearchParams({universeId,actorId:me.id})}`,{method:'GET',responseType:'json'}).then(result=>{if(cancelled)return;const sceneMembers=new Set(scene.participantIds);const observedMembers=new Set(scene.participantIds.filter(id=>id!==me.id));setMatchingGroups(result.groups.filter(g=>{const members=new Set(g.participantIds);const expected=members.has(me.id)?sceneMembers:observedMembers;return members.size===expected.size&&[...members].every(id=>expected.has(id));}));}).catch(()=>{if(!cancelled)setMatchingGroups([]);});return()=>{cancelled=true;};},[selected,scenes,user?.id,universeId,me.id]);
  useEffect(()=>{
    if(!wallpaperKey){setSceneWallpaper('');return;}
    try{setSceneWallpaper(localStorage.getItem(wallpaperKey)??'');}catch{setSceneWallpaper('');}
  },[wallpaperKey]);
  useEffect(()=>{if(!selected||!user?.id){setGroupBackgroundId('');return;}const key=`echo:scene-source-group:${user.id}:${universeId}:${me.id}:${selected}`;try{setGroupBackgroundId(localStorage.getItem(key)??'');}catch{setGroupBackgroundId('');}},[selected,user?.id,universeId,me.id]);
  const effectiveGroupBackgroundId=groupBackgroundId==='none'?'':matchingGroups.some(g=>g.id===groupBackgroundId)?groupBackgroundId:(matchingGroups.length===1?matchingGroups[0].id:'');
  // A spectator can open a group using a different character identity than the
  // one that originally customized its wallpaper. Only inspect local keys for
  // participants of a group the API has already authorized and returned.
  const linkedGroupWallpaperKeys=effectiveGroupBackgroundId&&user?.id
    ? [me.id,...(matchingGroups.find(group=>group.id===effectiveGroupBackgroundId)?.participantIds??[])]
        .filter((actorId,index,actors)=>actors.indexOf(actorId)===index)
        .map(actorId=>`echo:group-wallpaper:${user.id}:${universeId}:${actorId}:${effectiveGroupBackgroundId}`)
    : [];
  const linkedGroupWallpaperKeysSignature=linkedGroupWallpaperKeys.join('|');
  const [linkedGroupWallpaper,setLinkedGroupWallpaper]=useState('');
  useEffect(()=>{
    const keys=linkedGroupWallpaperKeysSignature?linkedGroupWallpaperKeysSignature.split('|'):[];
    const refresh=()=>{try{setLinkedGroupWallpaper(keys.map(key=>localStorage.getItem(key)).find(Boolean)??'');}catch{setLinkedGroupWallpaper('');}};
    refresh();
    window.addEventListener('focus',refresh);
    window.addEventListener('storage',refresh);
    const onVisibility=()=>{if(document.visibilityState==='visible')refresh();};
    document.addEventListener('visibilitychange',onVisibility);
    return()=>{window.removeEventListener('focus',refresh);window.removeEventListener('storage',refresh);document.removeEventListener('visibilitychange',onVisibility);};
  },[linkedGroupWallpaperKeysSignature]);
  const [wallpaperUploading,setWallpaperUploading] = useState(false);
  const changeSceneWallpaper = async (file?:File) => {
    if(!wallpaperKey)return;
    if(!file){try{localStorage.removeItem(wallpaperKey);}catch{}setSceneWallpaper('');setError('');return;}
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10_000_000){
      setError(es?'Elegí una imagen JPG, PNG o WebP de hasta 10 MB.':'Choose a JPG, PNG or WebP image up to 10 MB.');return;
    }
    setWallpaperUploading(true);
    try{
      const uploaded=await uploadPrivateFile(file);
      localStorage.setItem(wallpaperKey,uploaded.url);
      setSceneWallpaper(uploaded.url);
      setError('');
    }catch{setError(es?'No se pudo subir el fondo. Intentá nuevamente.':'Could not upload wallpaper. Try again.');}
    finally{setWallpaperUploading(false);}
  };
  const [sourceMessage, setSourceMessage] = useState<{messageId:string;peerName:string}|null>(null);
  useEffect(() => {
    if (!user?.id || new URLSearchParams(window.location.search).get('fromDm') !== '1') return;
    try {
      const raw = sessionStorage.getItem('echo:scene-from-dm');
      if (!raw) return;
      const origin = JSON.parse(raw) as {universeId:string;messageId:string;peerId:string;peerName:string;history:{sender:string;text:string}[]};
      if (origin.universeId !== universeId || !state.characters.some(c => c.id === origin.peerId)) return;
      setSourceMessage({messageId:origin.messageId,peerName:origin.peerName});
      setParticipants([origin.peerId]);
      setTitle(es ? `Continuación con ${origin.peerName}` : `Continuing with ${origin.peerName}`);
      const context = origin.history.map(entry => `${entry.sender}: ${entry.text}`).join('\n');
      setPremise(`Continue naturally from the following DM conversation, ending at message ${origin.messageId}. This is background context, not dialogue to replay. Preserve established events and character relationships; do not assume additional participants witnessed the private messages.\n\n${context}`.slice(0, 4000));
      setShowCreate(true);
      sessionStorage.removeItem('echo:scene-from-dm');
      window.history.replaceState(null, '', '/scenes');
    } catch { /* Invalid or expired handoff: normal scene creation remains available. */ }
  }, [user?.id, universeId]);
  useEffect(()=>{
    if(!user?.id||new URLSearchParams(window.location.search).get('fromChannel')!=='1')return;
    try{
      const raw=sessionStorage.getItem('echo:scene-from-channel');if(!raw)return;
      const origin=JSON.parse(raw) as {universeId:string;actorId:string;participantIds:string[];title:string;ownText:string};
      if(origin.universeId!==universeId||origin.actorId!==me.id)return;
      setParticipants(origin.participantIds.filter(pid=>pid!==me.id&&state.characters.some(c=>c.id===pid&&!c.archived)));
      setTitle((es?'Continuación de ':'Continuation of ')+origin.title);
      setPremise(('Continue from this earlier turn (reference only):\n\n'+origin.ownText).slice(0,4000));setCanon('alternate');setSelected(null);setShowCreate(true);
      sessionStorage.removeItem('echo:scene-from-channel');window.history.replaceState(null,'','/scenes');
    }catch{/* Ignore invalid or expired handoff. */}
  },[user?.id,universeId,me.id]);
  const characters = state.characters.filter(c => !c.archived && c.id !== me.id);
  const refresh = async () => {
    const result = await customFetch<{scenes:Scene[]}>(`/api/scenes?${new URLSearchParams({universeId})}`,{method:'GET',responseType:'json',cache:'no-store'});
    setScenes(result.scenes);
  };
  useEffect(()=>{ if(user?.id) void refresh().catch(()=>setError(es?'No se pudieron cargar las escenas.':'Could not load scenes.')); },[user?.id,universeId]);
  useEffect(()=>{if(!selected)return; let active=true;
    void customFetch<{events:SceneEvent[]}>(`/api/scenes/${encodeURIComponent(selected)}/events?${new URLSearchParams({universeId,viewerId:me.id})}`,{method:'GET',responseType:'json',cache:'no-store'})
      .then(r=>{if(active)setEvents(r.events)}).catch(()=>{if(active)setError(es?'No se pudieron cargar los eventos.':'Could not load events.')});
    return()=>{active=false};
  },[selected,universeId,me.id]);
  useEffect(()=>{if(!selected)return;let mounted=true;
    void customFetch<{presence:{characterId:string;presence:'present'|'absent'|'left'}[]}>(`/api/scenes/${encodeURIComponent(selected)}/presence?${new URLSearchParams({universeId})}`,{method:'GET',responseType:'json'})
      .then(r=>{if(mounted)setPresence(Object.fromEntries(r.presence.map(p=>[p.characterId,p.presence])));})
      .catch(()=>{});
    return()=>{mounted=false};
  },[selected,universeId]);
  const updatePresence=async(characterId:string,value:'present'|'absent'|'left')=>{
    if(!selected)return;setBusy(true);setError('');
    try{await customFetch(`/api/scenes/${encodeURIComponent(selected)}/presence`,{
      method:'PUT',responseType:'json',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({universeId,characterId,presence:value})
    });setPresence(old=>({...old,[characterId]:value}));}
    catch{setError(es?'No se pudo actualizar la presencia.':'Could not update presence.')}
    finally{setBusy(false)}
  };
  const create = async (e:FormEvent) => {e.preventDefault();if(!participants.length)return;setBusy(true);setError('');
    try { const r=await customFetch<{sceneId:string}>('/api/scenes',{method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,title,premise,canon,participantIds:[me.id,...participants]})});await customFetch(`/api/scenes/${encodeURIComponent(r.sceneId)}/turns`,{method:'PUT',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,mode:createMode,order:[me.id,...participants],nextCharacterId:null,autoReply:createMode==='automatic'})});saveSceneView(r.sceneId, createView);await refresh();setSelected(r.sceneId);setCreateView('text');setTitle('');setPremise('');setParticipants([]);setSourceMessage(null);setShowCreate(false);}
    catch{setError(es?'No se pudo crear la escena.':'Could not create scene.')}finally{setBusy(false)}
  };
  const pendingPhoto = scenePhoto?.sceneId === selected ? scenePhoto.file : null;
  const send = async (e:FormEvent) => {e.preventDefault();if(!selected||(!message.trim()&&!pendingPhoto))return;setBusy(true);setError('');
    if (active?.turnSettings?.kindroidGroupId && message.trim().length > 1500) {
      setBusy(false);
      setError(es ? 'Kindroid admite hasta 1500 caracteres por mensaje. Separá el texto en dos envíos.' : 'Kindroid allows up to 1,500 characters per message. Split the text into two messages.');
      return;
    }
    try {const photo = pendingPhoto ? await uploadPrivateFile(pendingPhoto) : undefined;
      const delivery = await customFetch<{ kindroidDelivery?: 'not_linked' | 'sent' | 'failed' }>('/api/scenes/events',{method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,sceneId:selected,actorId:me.id,text:message.trim(),visibility:'participants',audienceIds:[],photo:photo ? { id: photo.id, url: photo.url } : undefined})});setMessage('');setScenePhoto(null);
      const r=await customFetch<{events:SceneEvent[]}>(`/api/scenes/${encodeURIComponent(selected)}/events?${new URLSearchParams({universeId,viewerId:me.id})}`,{method:'GET',responseType:'json'});setEvents(r.events);
      if (delivery.kindroidDelivery === 'failed') {
        setError(es ? 'El mensaje quedó guardado en ECHO. No se pudo confirmar la entrega a Kindroid.' : 'The message was saved in ECHO. Delivery to Kindroid could not be confirmed.');
        return;
      }
      if(active?.turnSettings?.autoReply && active?.status==='active' && active.turnSettings?.mode!=='manual'){
        const ai=active.participantIds.filter(id=>id!==me.id && (presence[id]??'present')==='present');
        const turn=active.turnSettings;
        const chosen=turn?.nextCharacterId && ai.includes(turn.nextCharacterId)?turn.nextCharacterId:
          turn?.mode==='ordered' ? (turn.order??[]).filter(id=>ai.includes(id))[(turn.cursor??0)%Math.max(1,(turn.order??[]).filter(id=>ai.includes(id)).length)]:
          ai[(ai.indexOf(r.events.filter(ev=>ai.includes(ev.actorId)).at(-1)?.actorId ?? '')+1)%ai.length]??ai[0];
        if(chosen){
          await customFetch(`/api/scenes/${encodeURIComponent(selected)}/reply`,{
            method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({universeId,characterId:chosen})
          });
          const after=await customFetch<{events:SceneEvent[]}>(`/api/scenes/${encodeURIComponent(selected)}/events?${new URLSearchParams({universeId,viewerId:me.id})}`,{method:'GET',responseType:'json'});
          setEvents(after.events);
          await refresh();
        }
      }
    }catch{setError(es?'No se pudo enviar.':'Could not send.')}finally{setBusy(false)}
  };
  const active=scenes.find(s=>s.sceneId===selected);
  const visualCast = active?.participantIds.filter(id => (presence[id] ?? 'present') === 'present') ?? [];
  useEffect(()=>{setSceneKindroidGroupId(active?.turnSettings?.kindroidGroupId??'');},[active?.sceneId,active?.turnSettings?.kindroidGroupId]);
  const saveSceneKindroidGroup = async () => {
    if(!active)return;
    const groupId=sceneKindroidGroupId.trim();
    if(groupId&&!/^[A-Za-z0-9_-]{10,120}$/.test(groupId)){setError(es?'ID de grupo Kindroid inválido.':'Invalid Kindroid group ID.');return;}
    setBusy(true);setError('');
    try{
      await customFetch(`/api/scenes/${encodeURIComponent(active.sceneId)}/kindroid-link`,{method:'PUT',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,kindroidGroupId:groupId||null})});
      await refresh();
    }catch(e){setError((es?'No se pudo vincular Kindroid. ':'Could not link Kindroid. ')+(e instanceof Error?e.message:''));}
    finally{setBusy(false);}
  };
  const updateTurns = async (mode: 'automatic'|'manual'|'ordered', nextCharacterId: string|null = null, options: {style?: 'natural'|'cinematic'|'literary'|'concise';autoReply?:boolean} = {}) => {
    if (!active) return;
    setBusy(true);setError('');
    try {
      const result=await customFetch<{turnSettings:NonNullable<Scene['turnSettings']>}>(`/api/scenes/${encodeURIComponent(active.sceneId)}/turns`,{
        method:'PUT',responseType:'json',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({universeId,mode,order:active.turnSettings?.order??active.participantIds,nextCharacterId,style:options.style??active.turnSettings?.style??'natural',autoReply:mode==='manual'?false:(options.autoReply??active.turnSettings?.autoReply??false)})
      });
      setScenes(previous=>previous.map(scene=>scene.sceneId===active.sceneId?{...scene,turnSettings:result.turnSettings}:scene));
      setNextSpeaker('');
    }catch{setError(es?'No se pudieron guardar los turnos.':'Could not save turn settings.')}
    finally{setBusy(false)}
  };
  const generateReply = async (characterId:string)=>{
    if(!active || busy)return;
    if((presence[characterId]??'present')!=='present'){setError(es?'Ese personaje no está presente en la escena.':'That character is not present in the scene.');return;}
    setBusy(true);setError('');
    try{
      if(active.turnSettings?.mode==='manual' && active.turnSettings?.nextCharacterId!==characterId){
        const result=await customFetch<{turnSettings:NonNullable<Scene['turnSettings']>}>(`/api/scenes/${encodeURIComponent(active.sceneId)}/turns`,{method:'PUT',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,mode:'manual',order:active.turnSettings?.order??active.participantIds,nextCharacterId:characterId,style:active.turnSettings?.style??'natural',autoReply:false})});
        setScenes(previous=>previous.map(scene=>scene.sceneId===active.sceneId?{...scene,turnSettings:result.turnSettings}:scene));
      }
      await customFetch(`/api/scenes/${encodeURIComponent(active.sceneId)}/reply`,{
        method:'POST',responseType:'json',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({universeId,characterId})
      });
      const [history,listing]=await Promise.all([
        customFetch<{events:SceneEvent[]}>(`/api/scenes/${encodeURIComponent(active.sceneId)}/events?${new URLSearchParams({universeId,viewerId:me.id})}`,{method:'GET',responseType:'json'}),
        customFetch<{scenes:Scene[]}>(`/api/scenes?${new URLSearchParams({universeId})}`,{method:'GET',responseType:'json'})
      ]);
      setEvents(history.events);setScenes(listing.scenes);
    }catch(error){const detail=error instanceof Error?error.message:"";setError((es?"No se pudo generar la respuesta. ":"Could not generate a reply. ")+detail.slice(0,220))}
    finally{setBusy(false)}
  };
  const continueScene = async () => {
    if(!active || active.status!=='active' || busy)return;
    const ai = active.participantIds.filter(id=>id!==me.id && (presence[id]??'present')==='present');
    if(!ai.length){setError(es?'No hay personajes presentes disponibles para responder.':'No present characters are available to reply.');return;}
    const turn=active.turnSettings;
    let target=turn?.nextCharacterId && ai.includes(turn.nextCharacterId)?turn.nextCharacterId:null;
    if(!target && turn?.mode==='ordered'){
      const order=(turn.order??[]).filter(id=>ai.includes(id));
      target=order.length?order[(turn.cursor??0)%order.length]:null;
    }
    if(!target){
      // Prefer the character explicitly named in a narrative opening.
      const latest=events.at(-1);
      const mentioned=latest && latest.actorId===me.id
        ? ai.find(id=>{
            const firstName=state.characters.find(c=>c.id===id)?.name?.split(' ')[0];
            return !!firstName && latest.text.toLowerCase().split(/[^a-zA-ZÀ-ÿ]+/).includes(firstName.toLowerCase());
          })
        : undefined;
      const last=events.filter(e=>ai.includes(e.actorId)).at(-1)?.actorId;
      target=mentioned??ai[(ai.indexOf(last??'')+1)%ai.length]??ai[0];
    }
    if(target)await generateReply(target);
  };
  const rewindScene=async(anchorId:string)=>{
    if(!active||busy||active.status!=="paused")return;
    const expectedIds=events.slice(events.findIndex(e=>e.eventId===anchorId)+1).map(e=>e.eventId);
    if(!expectedIds.length||!window.confirm(es?"Rewind: conservar este turno y eliminar los "+expectedIds.length+" posteriores. Se reconstruirá la memoria local de esta escena. ¿Continuar?":"Keep this turn and remove the following "+expectedIds.length+"? Local scene memory will be rebuilt."))return;
    setBusy(true);setError("");
    try{
      await customFetch("/api/scenes/"+encodeURIComponent(active.sceneId)+"/rewind",{method:"POST",responseType:"json",headers:{"Content-Type":"application/json"},body:JSON.stringify({universeId,actorId:me.id,anchorId,expectedIds})});
      const r=await customFetch<{events:SceneEvent[]}>("/api/scenes/"+encodeURIComponent(active.sceneId)+"/events?"+new URLSearchParams({universeId,viewerId:me.id}),{method:"GET",responseType:"json",cache:"no-store"});
      setEvents(r.events);await refresh();
    }catch{setError(es?"Rewind no confirmado: revisá los turnos pendientes, la visibilidad y el canon aprobado.":"Rewind not confirmed: check pending turns, visibility and approved canon.");}finally{setBusy(false);}
  };
  const updateSceneMessageAction=async(ev:SceneEvent,patch:{reaction?:string;favorite?:boolean;text?:string})=>{
    if(!active)return;
    try{
      const result=await customFetch<Partial<SceneEvent>>('/api/scenes/'+encodeURIComponent(active.sceneId)+'/events/'+encodeURIComponent(ev.eventId)+'/actions',{method:'PATCH',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,actorId:me.id,...patch})});
      setEvents(old=>old.map(item=>item.eventId===ev.eventId?{...item,...result}:item));
    }catch{setError(es?'No se pudo guardar la acción. La edición requiere un último turno local, pausado y sin memoria o canon confirmado.':'Could not save action. Editing requires a paused, local latest turn without approved memory or canon.');}
  };
  const forkSceneMessage=(ev:SceneEvent)=>{
    if(!active)return;
    // Fork only the selected author's own words, never another participant's private turn.
    setParticipants(active.participantIds.filter(pid=>pid!==me.id));
    setTitle((es?'Continuación de ':'Continuation of ')+active.title);
    setPremise(('Continue from this earlier turn (reference only):\n\n'+ev.text).slice(0,4000));
    setCanon('alternate');setSourceMessage(null);setSelected(null);setShowCreate(true);
  };
  const deleteScene = async (sceneToDelete?: Scene) => {
    const target = sceneToDelete ?? active;
    if (!target || busy || !window.confirm(es
      ? '¿Eliminar esta escena definitivamente? Se borrarán también sus mensajes y recuerdos. Esta acción no se puede deshacer.'
      : 'Permanently delete this scene? Its messages and memories will also be erased. This cannot be undone.')) return;
    setBusy(true); setError('');
    try {
      await customFetch(`/api/scenes/${encodeURIComponent(target.sceneId)}?${new URLSearchParams({universeId})}`, { method:'DELETE', responseType:'json' });
      setScenes(previous => previous.filter(scene => scene.sceneId !== target.sceneId));
      if (selected === target.sceneId) { setSelected(null); setEvents([]); setPresence({}); }
    } catch { setError(es ? 'No se pudo eliminar la escena.' : 'Could not delete scene.'); }
    finally { setBusy(false); }
  };
  const finishScene = async () => {
    if (!active || active.status === 'finished' || busy) return;
    if (!window.confirm(es
      ? '¿Terminar esta escena? Se conservarán sus mensajes y recuerdos, y los personajes volverán a estar disponibles para sus DMs y autonomía.'
      : 'Finish this scene? Messages and memories will be preserved, and characters will be available for DMs and autonomy again.')) return;
    await updateStatus('finished');
  };
  const updateStatus = async (status:'active'|'paused'|'finished')=>{
    if(!active)return;setBusy(true);setError('');
    try{await customFetch(`/api/scenes/${encodeURIComponent(active.sceneId)}/status`,{
      method:'PUT',responseType:'json',headers:{'Content-Type':'application/json'},body:JSON.stringify({universeId,status})
    });setScenes(previous=>previous.map(scene=>scene.sceneId===active.sceneId?{...scene,status}:scene));}
    catch{setError(es?'No se pudo actualizar la escena.':'Could not update scene.')}
    finally{setBusy(false)}
  };
  return <main className={active ? "echo-v2-chat echo-scene-chat relative isolate mx-auto flex h-[100dvh] w-full min-w-0 flex-col overflow-hidden bg-[#09090b]" : "echo-v2-inbox mx-auto w-full max-w-2xl min-w-0 space-y-4 overflow-x-hidden px-4 pt-[calc(env(safe-area-inset-top,0px)+1.5rem)] pb-[calc(env(safe-area-inset-bottom,0px)+7rem)]"}>
    {!active&&<div className="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-3 backdrop-blur"><div className="flex min-w-0 flex-1 items-center gap-1"><Link href={backToMessages} aria-label={st("Volver a mensajes")} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-secondary" data-testid="button-scenes-back"><ChevronLeft className="size-6" strokeWidth={1.6}/></Link><h1 className="truncate text-xl font-semibold">ECHO Scenes</h1></div><button type="button" onClick={()=>setShowCreate(v=>!v)} aria-label={st("Crear nueva escena")} aria-expanded={showCreate} className="grid h-11 w-11 place-items-center rounded-full"><PenSquare size={19}/></button></div>}
    {!active&&<nav className="echo-inbox-tabs flex gap-1 rounded-2xl bg-secondary/50 p-1" aria-label={es?"Tipo de conversaciones":"Conversation type"}><Link href="/messages" className="flex min-h-10 flex-1 items-center justify-center rounded-xl text-sm text-muted-foreground">{es?"Mensajes":"Messages"}</Link><Link href="/messages?view=groups" className="flex min-h-10 flex-1 items-center justify-center rounded-xl text-sm text-muted-foreground">{es?"Grupos":"Groups"}</Link><span aria-current="page" className="flex min-h-10 flex-1 items-center justify-center rounded-xl bg-background text-sm font-medium">{es?"Escenas":"Scenes"}</span></nav>}
    {!active&&showCreate&&<form onSubmit={create} className="space-y-3 rounded-2xl border border-border p-4">
      <h2 className="font-semibold">{st("Crear escena")}</h2>
      <input required maxLength={160} value={title} onChange={e=>setTitle(e.target.value)} placeholder={st("Título")} className="w-full rounded-xl border border-border bg-background p-3"/>
      <textarea maxLength={4000} value={premise} onChange={e=>setPremise(e.target.value)} placeholder={st("Premisa")} className="w-full resize-none rounded-xl border border-border bg-background p-3"/>
      <select value={canon} onChange={e=>setCanon(e.target.value as 'main'|'alternate')} className="w-full rounded-xl border border-border bg-background p-3"><option value="main">{st("Canon principal")}</option><option value="alternate">{st("Universo alternativo")}</option></select>
      <label className="block space-y-1 text-sm font-medium">
        <span>{es ? 'Formato de la escena' : 'Scene format'}</span>
        <select value={createView} onChange={event => setCreateView(event.target.value === 'visual' ? 'visual' : 'text')}
          className="w-full rounded-xl border border-border bg-background p-3">
          <option value="text">{es ? 'Texto' : 'Text'}</option>
          <option value="visual">Visual</option>
        </select>
      </label>
      <div className="text-sm font-medium">{st("Participantes")}</div>
      <div className="max-h-40 space-y-2 overflow-y-auto">{characters.map(c=><label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={participants.includes(c.id)} onChange={e=>setParticipants(old=>e.target.checked?[...old,c.id]:old.filter(x=>x!==c.id))}/>{c.name}</label>)}</div>
      <fieldset className="space-y-2"><legend className="text-sm font-medium">{es?'Modo de turnos':'Turn mode'}</legend>
        <div className="grid grid-cols-2 gap-2">{(['manual','automatic'] as const).map(mode=><button key={mode} type="button" aria-pressed={createMode===mode} onClick={()=>setCreateMode(mode)} className={`rounded-xl border p-3 text-sm ${createMode===mode?'border-primary bg-primary/10':'border-border'}`}>{mode==='manual'?st('Manual'):st('Automático')}</button>)}</div>
        <p className="text-xs text-muted-foreground">{createMode==='manual'?(es?'Elegí quién responde tocando su avatar.':'Tap an avatar to choose who replies.'):(es?'Los personajes responden según el contexto.':'Characters reply based on context.')}</p>
      </fieldset>
      <button disabled={busy||!title.trim()||!participants.length} className="rounded-xl bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50">{st("Crear")}</button>
    </form>}
    {!active&&<section className="space-y-2"><h2 className="font-semibold">{st("Mis escenas")}</h2>{scenes.map(s=><div key={s.sceneId} className={`flex items-center gap-2 rounded-xl border p-2 ${selected===s.sceneId?'border-primary':'border-border'}`}>
      <button type="button" onClick={()=>setSelected(s.sceneId)} className="min-w-0 flex-1 p-1 text-left"><strong>{s.title}</strong><div className="text-xs text-muted-foreground">{s.canon==='main'?(es?'Principal':'Main'):(es?'Alternativo':'Alternate')} · {s.status}</div></button>
      <button type="button" disabled={busy} onClick={()=>void deleteScene(s)} aria-label={es?`Eliminar escena ${s.title}`:`Delete scene ${s.title}`} title={es?'Eliminar escena':'Delete scene'} className="shrink-0 rounded-lg border border-destructive/50 px-3 py-2 text-xs text-destructive disabled:opacity-50">{es?'Eliminar':'Delete'}</button>
    </div>)}</section>}
    {active&&<section className="relative isolate flex min-h-0 flex-1 flex-col gap-2 overflow-hidden bg-transparent px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-[calc(env(safe-area-inset-top,0px)+12px)]">
      {(sceneWallpaper||linkedGroupWallpaper)&&<div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 bg-cover bg-center bg-no-repeat" style={{backgroundImage:`linear-gradient(rgba(0,0,0,.12),rgba(0,0,0,.28)),url("${(sceneWallpaper||linkedGroupWallpaper).startsWith("data:") ? (sceneWallpaper||linkedGroupWallpaper) : resolveMedia(sceneWallpaper||linkedGroupWallpaper)}")`}} />}
      <div className="relative z-20 grid shrink-0 grid-cols-[48px_minmax(0,1fr)_48px] items-center gap-2 px-1 py-1 text-white">
        <button type="button" onClick={()=>{setSelected(null);setEvents([]);}} aria-label={es?"Volver a escenas":"Back to scenes"} className="grid h-11 w-11 place-items-center rounded-full border border-white/25 bg-black/25 text-2xl backdrop-blur-md">‹</button>
        <div className="flex min-w-0 flex-col items-center gap-1 text-center">
          <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border border-white/30 bg-black/25 shadow-sm">{(()=>{const photos=active.participantIds.slice(0,4).map(id=>{const c=state.characters.find(c=>c.id===id);return c?.avatar?resolveMedia(c.avatar,{sourceType:"avatar",sourceContentId:c.id,sourceCharacterId:c.id}):"";}).filter(Boolean);return photos.length?photos.map((src,i)=><img key={i} src={src} alt="" className="h-full min-w-0 flex-1 object-cover"/>):<UsersRound size={22} className="text-muted-foreground" strokeWidth={1.5}/>;})()}</div>
          <h2 className="max-w-full truncate px-1 text-sm font-semibold drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]">{active.title}</h2>
        </div>
        <button type="button" aria-expanded={showSceneSettings} onClick={()=>setShowSceneSettings(v=>!v)} aria-label={es?"Opciones":"Options"} className="grid h-11 w-11 place-items-center rounded-full border border-white/25 bg-black/25 text-xl backdrop-blur-md">···</button>
      </div>
      <div className="relative z-20 flex shrink-0 justify-center">
        <select aria-label={es ? 'Formato de la escena' : 'Scene format'} value={sceneView}
          onChange={event => saveSceneView(active.sceneId, event.target.value === 'visual' ? 'visual' : 'text')}
          className="rounded-full border border-white/25 bg-black/70 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md">
          <option value="text">{es ? 'Texto' : 'Text'}</option>
          <option value="visual">Visual</option>
        </select>
      </div>
      {showVisualScene && visualCast.length > 0 && (
        <SceneStage key={visualPreferenceKey} storageScope={visualPreferenceKey} sceneId={active.sceneId} universeId={universeId} viewerId={me.id} es={es} turn={events.at(-1)} cast={visualCast.map(id => {
          const character = state.characters.find(item => item.id === id);
          return { id, name: character?.name ?? '?', avatar: character?.avatar ? resolveMedia(character.avatar) : '' };
        })} />
      )}
      {active.status === 'finished'
        ? <div className="relative z-20 mx-2 rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-center text-xs text-white/80" role="status">{es ? 'Escena terminada · Guardada para releer · Personajes liberados' : 'Scene finished · Saved for reading · Characters released'}</div>
        : <div className="relative z-20 flex justify-end px-2 pb-1"><button type="button" disabled={busy} onClick={()=>void finishScene()} className="rounded-full border border-white/30 bg-black/50 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md disabled:opacity-50" data-testid="finish-scene-button">{es ? 'Terminar escena' : 'Finish scene'}</button></div>}
      {showSceneSettings&&<div className="relative z-20 max-h-[38dvh] space-y-2 overflow-y-auto rounded-2xl border border-white/15 bg-black/35 p-2 backdrop-blur-lg"><div className="flex flex-wrap items-center gap-2">{matchingGroups.length>0&&<label className="flex items-center gap-2 text-xs">{es?"Fondo del grupo":"Group background"}<select className="max-w-40 rounded-xl border border-white/20 bg-black/60 p-2" value={effectiveGroupBackgroundId} onChange={e=>{const value=e.target.value;setGroupBackgroundId(value);try{localStorage.setItem(`echo:scene-source-group:${user!.id}:${universeId}:${me.id}:${selected}`,value);}catch{}}}><option value="none">{es?"Sin fondo de grupo":"No group background"}</option>{matchingGroups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}          {showSceneSettings&&<label className="cursor-pointer rounded-full border border-white/20 bg-background/40 px-3 py-2 text-xs backdrop-blur-xl">
            {wallpaperUploading?(es?'Subiendo fondo…':'Uploading wallpaper…'):(es?'Cambiar fondo':'Change wallpaper')}
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={wallpaperUploading} className="sr-only" onChange={e=>{changeSceneWallpaper(e.target.files?.[0]);e.target.value='';}} />
          </label>}
          {showSceneSettings&&sceneWallpaper&&<button type="button" onClick={()=>changeSceneWallpaper()} className="rounded-full border border-white/20 bg-background/40 px-3 py-2 text-xs backdrop-blur-xl">{es?'Quitar':'Remove'}</button>}</div><details className="relative z-10 rounded-2xl border border-white/15 bg-background/35 p-2 backdrop-blur-xl"><summary className="cursor-pointer text-xs font-medium">{es?"Descripción e instrucciones":"Description and instructions"}</summary><p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{active.premise}</p></details><details className="relative z-10 rounded-2xl border border-white/15 bg-background/50 p-3 backdrop-blur-xl"><summary className="cursor-pointer text-sm font-semibold">{st("Turnos y estado")}</summary>
        <div className="space-y-3 pt-3">
          <div className="space-y-2 rounded-xl border border-white/15 p-3 text-sm">
            <HybridChannelPanel key={active.sceneId} universeId={universeId} kind="scene" channelId={active.sceneId}/>
            <label htmlFor="scene-kindroid-group" className="block font-medium">{es?'Grupo Kindroid exclusivo de esta escena':'Dedicated Kindroid group for this scene'}</label>
            <p className="text-xs text-muted-foreground">{es?'Creá un grupo separado en Kindroid con los personajes de la escena y pegá su ID. No uses el grupo de un DM privado.':'Create a separate Kindroid group with the scene characters and paste its ID. Do not reuse a private DM group.'}</p>
            <input id="scene-kindroid-group" value={sceneKindroidGroupId} onChange={e=>setSceneKindroidGroupId(e.target.value)} placeholder="Kindroid group ID" className="w-full rounded-xl border border-border bg-background p-2" />
            <button type="button" disabled={busy||active.status==='finished'} onClick={()=>void saveSceneKindroidGroup()} className="rounded-xl border border-border px-3 py-2 text-xs disabled:opacity-50">{es?'Guardar vínculo Kindroid':'Save Kindroid link'}</button>
            {active.turnSettings?.kindroidGroupId&&<p className="text-xs text-muted-foreground">{es?'Grupo vinculado':'Group linked'}</p>}
          </div>
          <label className="block space-y-1 text-sm"><span className="font-medium">{st("Estilo de escritura de IA")}</span>
            <select disabled={busy||active.status==='finished'} value={active.turnSettings?.style??'natural'}
              onChange={e=>void updateTurns(active.turnSettings?.mode??'automatic',active.turnSettings?.nextCharacterId??null,{style:e.target.value as 'natural'|'cinematic'|'literary'|'concise'})}
              className="w-full rounded-xl border border-border bg-background p-3">
              <option value="natural">{st("Natural / Conversacional")}</option>
              <option value="cinematic">{st("Cinematográfico")}</option>
              <option value="literary">{st("Literario / Descriptivo")}</option>
              <option value="concise">{st("Breve / Directo")}</option>
            </select>
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm">
            <input type="checkbox" className="mt-1" disabled={busy||active.status==='finished'||active.turnSettings?.mode==='manual'} checked={active.turnSettings?.autoReply??false}
              onChange={e=>void updateTurns(active.turnSettings?.mode??'automatic',active.turnSettings?.nextCharacterId??null,{autoReply:e.target.checked})}/>
            <span><strong>{st("Autonomía de respuesta")}</strong><span className="mt-1 block text-xs text-muted-foreground">{es?'La IA responde automáticamente una vez después de que escribís. Para continuar sin escribir, usá «Continuar escena».':'AI replies once after you send a message. To continue without writing, use Continue scene.'}</span></span>
          </label>
          <select disabled={busy||active.status==='finished'} value={active.turnSettings?.mode??'automatic'} onChange={e=>void updateTurns(e.target.value as 'automatic'|'manual'|'ordered')} className="w-full rounded-xl border border-border bg-background p-2">
            <option value="automatic">{st("Automático")}</option><option value="manual">{st("Manual")}</option><option value="ordered">{st("Por orden")}</option>
          </select>
          <select value={nextSpeaker} onChange={e=>setNextSpeaker(e.target.value)} className="w-full rounded-xl border border-border bg-background p-2">
            <option value="">{st("Elegir personaje")}</option>
            {active.participantIds.filter(id=>id!==me.id && (presence[id]??'present')==='present').map(id=><option key={id} value={id}>{state.characters.find(c=>c.id===id)?.name??id}</option>)}
          </select>
          <button type="button" disabled={busy||!nextSpeaker||active.status!=='active'} onClick={()=>void updateTurns(active.turnSettings?.mode??'automatic',nextSpeaker)} className="rounded-xl border border-border px-3 py-2 text-sm">{st("Elegir próximo turno")}</button>
          <div className="space-y-2"><div className="text-sm font-medium">{st("Presencia narrativa")}</div>
            {active.participantIds.map(id=><label key={id} className="flex items-center justify-between gap-2 text-sm">
              <span>{state.characters.find(c=>c.id===id)?.name??id}</span>
              <select disabled={busy||active.status==='finished'} value={presence[id]??'present'} onChange={e=>void updatePresence(id,e.target.value as 'present'|'absent'|'left')} className="rounded-lg border border-border bg-background p-2">
                <option value="present">{st("Presente")}</option>
                <option value="absent">{st("Ausente")}</option>
                <option value="left">{st("Se retiró")}</option>
              </select>
            </label>)}
          </div>
          <div className="flex gap-2">
            {active.status==='active'&&<button type="button" disabled={busy} onClick={()=>void updateStatus('paused')} className="rounded-xl border border-border px-3 py-2 text-sm">{st("Pausar")}</button>}
            {active.status==='paused'&&<button type="button" disabled={busy} onClick={()=>void updateStatus('active')} className="rounded-xl border border-border px-3 py-2 text-sm">{st("Reanudar")}</button>}
            {active.status!=='finished'&&<button type="button" disabled={busy} onClick={()=>void finishScene()} className="rounded-xl border border-border px-3 py-2 text-sm">{es ? 'Terminar escena' : 'Finish scene'}</button>}
            <button type="button" disabled={busy} onClick={()=>void deleteScene()} className="rounded-xl border border-destructive px-3 py-2 text-sm text-destructive disabled:opacity-50">{st("Eliminar escena definitivamente")}</button>
          </div>
        </div>
      </details></div>}{showSceneSettings && active.canon === "main" && <SceneCanonReview key={`${universeId}:${active.sceneId}`} universeId={universeId} sceneId={active.sceneId} />}<div ref={sceneEventsScrollRef} className="relative z-10 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-transparent px-1 py-2">{events.length===0&&<div className="flex min-h-full flex-col items-center justify-center gap-3 px-5 text-center"><div className="flex -space-x-3">{active.participantIds.slice(0,4).map(id=>{const c=state.characters.find(ch=>ch.id===id);return <div key={id} className="grid h-12 w-12 place-items-center overflow-hidden rounded-full border-2 border-black/50 bg-background/65">{c?<CharacterAvatar character={c} size={44}/>:<UserRound className="size-5 text-muted-foreground"/>}</div>})}</div><p className="font-semibold">{es?"La escena está lista":"Scene is ready"}</p><p className="max-w-xs text-sm text-white/65">{es?"Podés continuar la escena sin escribir, o elegir quién habla tocando su avatar.":"Continue the scene without writing, or tap a character avatar to choose who speaks."}</p></div>}{events.map(ev=><HeldMessage key={ev.eventId} text={ev.text} mine={ev.actorId===me.id} reaction={ev.reactions?.[me.id]} onReact={value=>void updateSceneMessageAction(ev,{reaction:value})} actions={close=>ev.actorId===me.id?<OwnMessageActions es={es} rewind={active.status==="paused"&&!active.turnSettings?.kindroidGroupId&&me.id===state.primaryCharacterId&&ev.eventId!==events.at(-1)?.eventId&&!busy?()=>{close();void rewindScene(ev.eventId);}:undefined} favorite={()=>{close();void updateSceneMessageAction(ev,{favorite:!ev.savedByIds?.includes(me.id)});}} favorited={ev.savedByIds?.includes(me.id)} edit={active.status==="paused"&&!active.turnSettings?.kindroidGroupId&&ev.eventId===events.at(-1)?.eventId&&!busy?()=>{close();const value=window.prompt(es?'Editar mensaje':'Edit message',ev.text);if(value?.trim()&&value!==ev.text)void updateSceneMessageAction(ev,{text:value});}:undefined} scene={()=>{close();forkSceneMessage(ev);}} copy={ev.text?()=>{void navigator.clipboard.writeText(ev.text).then(close).catch(()=>setError(es?'No se pudo copiar.':'Could not copy.'));}:undefined}/>:<ChatActionMenu actions={[
 {id:'copy',label:es?'Copiar':'Copy',disabled:!ev.text,run:()=>{void navigator.clipboard.writeText(ev.text).then(close).catch(()=>setError(es?'No se pudo copiar.':'Could not copy.'));}},
 {id:'favorite',label:es?'Favorito':'Favorite',selected:ev.savedByIds?.includes(me.id),run:()=>{close();void updateSceneMessageAction(ev,{favorite:!ev.savedByIds?.includes(me.id)});}},
 ...(active.status==="paused"&&!active.turnSettings?.kindroidGroupId&&me.id===state.primaryCharacterId&&ev.eventId!==events.at(-1)?.eventId?[{id:'rewind' as const,label:'Rewind',disabled:busy,run:()=>{close();void rewindScene(ev.eventId);}}]:[]),
 ]}/>}><article className={`rounded-[20px] p-3.5 text-[15px] leading-[1.65] ${ev.actorId===me.id?"echo-chat-own text-foreground":"echo-chat-peer text-white"}`}><div className="mb-2 flex items-center gap-2"><div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary">{(()=>{const actor=ev.actorId===me.id?me:state.characters.find(c=>c.id===ev.actorId);return actor?<CharacterAvatar character={actor} size={36}/>:<UserRound className="size-5 text-muted-foreground"/>})()}</div><strong className="min-w-0 truncate">{ev.actorId===me.id?me.name:state.characters.find(c=>c.id===ev.actorId)?.name??ev.actorId}</strong></div>{ev.text&&<p className="whitespace-pre-wrap"><SocialText text={ev.text} /></p>}{ev.reactions&&Object.keys(ev.reactions).length>0&&<span className="mt-1 inline-flex rounded-full bg-black/20 px-2 py-0.5 text-sm">{Object.values(ev.reactions).join(" ")}</span>}{ev.savedByIds?.includes(me.id)&&<span className="ml-1 text-xs text-muted-foreground">☆</span>}{ev.photoPath&&<img src={resolveMedia(ev.photoPath)} alt={es?'Foto adjunta':'Attached photo'} className="mt-2 max-h-80 rounded-xl object-contain" loading="lazy"/>}<time className="mt-2 block text-right text-[10px] text-muted-foreground">{new Date(ev.createdAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</time></article></HeldMessage>)}</div><div className="relative z-20 flex shrink-0 items-start justify-center gap-3 overflow-x-auto overscroll-x-contain bg-transparent px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label={es?"Elegir quién habla":"Choose who speaks"}>
        {active.status==='active'&&active.participantIds.filter(id=>id!==me.id && (presence[id]??'present')==='present').map(id=><button type="button" key={id} disabled={busy} onClick={()=>void generateReply(id)}
          title={es?'Tocar para responder':'Tap to reply'} aria-label={es?`Responder como ${state.characters.find(c=>c.id===id)?.name??id}`:`Reply as ${state.characters.find(c=>c.id===id)?.name??id}`} className="flex w-14 shrink-0 flex-col items-center gap-1 bg-transparent px-0.5 py-1 text-[10px] font-semibold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] disabled:opacity-50">
          <span className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full border border-white/25 bg-black/20 text-lg shadow-md">{(()=>{const c=state.characters.find(c=>c.id===id);return c?<CharacterAvatar character={c} size={46}/>:<UserRound className="size-5 text-muted-foreground"/>})()}</span>
          {state.characters.find(c=>c.id===id)?.name??id}
        </button>)}
      </div>{active.status !== 'finished' && <form onSubmit={send} className="echo-chat-composer relative z-30 flex min-w-0 shrink-0 flex-wrap items-end gap-2 border-0 bg-transparent px-1 pb-1 pt-2"><ChatIdentity allowed={active.participantIds} disabled={busy||active.status!=='active'} hasDraft={!!message.trim()||!!pendingPhoto}/>{formattingOpen&&<FormattingToolbar inputRef={sceneMessageRef} value={message} onChange={setMessage} maxLength={5000} className="w-full" />}{pendingPhoto&&<button type="button" disabled={busy} onClick={()=>setScenePhoto(null)} className="w-full truncate text-left text-xs">{pendingPhoto.name} ×</button>}
        <div className="relative shrink-0"><input ref={sceneFileRef} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||active.status!=='active'} aria-label={es?'Adjuntar foto':'Attach photo'} hidden onChange={e=>{const file=e.currentTarget.files?.[0];if(file)setScenePhoto({sceneId:active.sceneId,file});e.currentTarget.value='';}}/>
          {sceneToolsOpen&&<div className="echo-chat-message-menu absolute bottom-full left-0 z-50 mb-2 w-56 rounded-2xl p-2"><button type="button" onClick={()=>{setSceneToolsOpen(false);sceneFileRef.current?.click();}} className="rounded-xl px-3 py-2 text-sm">{es?'Adjuntar foto':'Attach photo'}</button><button type="button" onClick={()=>{setSceneToolsOpen(false);setFormattingOpen(v=>!v);}} className="rounded-xl px-3 py-2 text-sm">{es?'Formato de texto':'Text formatting'}</button><div className="echo-dm-meme-option"><MemeMaker key={universeId+":"+me.id+":"+active.sceneId} universeId={universeId} characterId={me.id} es={es} disabled={busy||active.status!=="active"} onUse={file=>{setScenePhoto({sceneId:active.sceneId,file});setSceneToolsOpen(false);}}/></div></div>}
          <button type="button" aria-label={es?'Más opciones':'More options'} aria-expanded={sceneToolsOpen} onClick={()=>setSceneToolsOpen(v=>!v)} className="grid size-11 place-items-center rounded-full border border-white/20 text-2xl">+</button></div>
        <textarea ref={sceneMessageRef} rows={1} value={message} onChange={event => setMessage(event.target.value)} maxLength={5000} placeholder={st("Escribí en la escena…")} className="echo-dm-input box-border max-h-40 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto rounded-[24px] border border-white/15 bg-black/25 px-3.5 py-2.5 text-base leading-[22px] text-white placeholder:text-white/55"/><button disabled={busy||active.status!=='active'||(!message.trim()&&!pendingPhoto)} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-50" aria-label={st("Enviar")}><span aria-hidden="true" className="text-xl">➤</span></button></form>}</section>}
    {error&&<p role="alert" className="relative z-20 px-3 text-sm text-destructive">{error}</p>}
  </main>;
}
