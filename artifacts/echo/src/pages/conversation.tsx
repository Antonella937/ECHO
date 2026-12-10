import {ChatIdentity,ChatContext} from '@/components/echo/chat-controls';
import MemeMaker from '@/components/echo/meme-maker';
import { useAutosizeComposer } from '@/hooks/use-autosize-composer';
import { DmAppearanceSettings, readDmAppearance, dmBackgroundStyle } from '@/components/echo/dm-appearance';
import { DmVideoCall } from '@/components/echo/dm-video-call';
import { DmCanonReview } from '@/components/echo/dm-canon-review';
import { FormattingToolbar } from '@/components/echo/formatting-toolbar';
import { SocialText } from '@/components/echo/social-text';
import { useConversationText } from '@/lib/conversation-translations';
import { VerifiedBadge } from '@/components/echo/verified-badge';
import { MusicLibraryPicker } from '@/components/echo/music-library-picker';
import { SharedMusicPlayer } from '@/components/echo/shared-music-player';
import { DmAiPreferencesPanel } from '@/components/echo/dm-ai-preferences-panel';
import { customFetch } from '@workspace/api-client-react';
import { useUser } from '@clerk/react';
import { getActiveUniverseId } from '@/store/persistence';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useParams } from 'wouter';
import { Clapperboard, Copy, Check, ChevronLeft, CornerUpLeft, Headphones, MoreHorizontal, Bookmark, Pencil, Sparkles, Mic, Plus, Camera, ImagePlus, Music2, Palette, Send, Smile, Square, Smartphone, Trash2, Video, X, Settings, Heart, CheckCheck } from 'lucide-react';
import { rewindTail } from '@/domain/dm-rewind';
import { useSocial } from '@/store/social-store';
import { useStoryViewer } from '@/components/echo/story-viewer';
import { canViewStory, isStoryActive } from '@/domain/social-features';
import { useThreadMessages } from '@/hooks/use-social-selectors';
import { CharacterAvatar } from '@/components/echo/avatar';
import { EmptyState } from '@/components/echo/skeletons';
import { AttachmentView } from '@/components/echo/dm-attachment-view';
import { VoicePreview } from '@/components/echo/voice-preview';
import { useMediaResolver, timeAgo } from '@/lib/media';
import { formatDuration, kindOf, uploadAttachment, validateAttachments, MAX_RECORDING_MS } from '@/lib/dm-attachments';
import { useVoiceRecorder } from '@/lib/use-voice-recorder';
import { cn } from '@/lib/utils';
import { postMedia } from '@/domain/post-media';
import type { Message, MessageAttachment } from '@/domain/types';

const REACTIONS = ['❤', '😂', '😮', '😢', '🔥', '👏'];
const SHARED_PROFILE = /\[ECHO_PROFILE:([a-zA-Z0-9_-]{1,120})\]/g;

function splitVoiceTranscript(text: string, hasAudio: boolean): { visibleText: string; transcript: string | null } {
  if (!hasAudio) return { visibleText: text, transcript: null };
  const marker = '[Transcripción de nota de voz]:';
  const index = text.indexOf(marker);
  if (index < 0) return { visibleText: text, transcript: null };
  return {
    visibleText: text.slice(0, index).trim(),
    transcript: text.slice(index + marker.length).trim() || null,
  };
}

interface Pending { key: string; kind: MessageAttachment['type']; preview: string; name: string; uploading: boolean; file: File | Blob; durationSeconds?: number; attachment?: MessageAttachment; transcript?: string; transcriptionWarning?: string; error?: string }

export default function ConversationPage() {
  const {id}=useParams<{id:string}>();const {me,universeId}=useSocial();const {user}=useUser();
  return <ConversationView key={JSON.stringify([user?.id,universeId,me.id,id])}/>;
}
function ConversationView() {
  const t = useConversationText();
  const { id } = useParams<{ id: string }>();
  const { user } = useUser();
  const [otherTyping, setOtherTyping] = useState(false);
  const [bridgePending,setBridgePending]=useState(false);
  const [bridgePhase,setBridgePhase]=useState<string|undefined>();
  const [aiPreferencesOpen, setAiPreferencesOpen] = useState(false);
  const { me, character, actions, state } = useSocial();
  const identityId = me.id;
  const [videoCallKey, setVideoCallKey] = useState<string | null>(null);
  const appearanceKey = `echo:dm-appearance:${user?.id??'anonymous'}:${getActiveUniverseId(user?.id??'')}:${identityId}:${id??''}`;
  const legacyAppearanceKey = `echo:dm-appearance:${user?.id??'anonymous'}:${getActiveUniverseId(user?.id??'')}:${id??''}`;
  // Only the universe's original identity inherits legacy wallpapers. Never share them with other personas.
  const isOriginalIdentity = identityId === state.characters[0]?.id;
  // Founder's original identity uses Kindroid immediate replies; the AI timing panel
  // remains available for other identities and other ECHO accounts.
  const showAiPreferences = !(user?.id === "user_3LeoBfUicTthDVixNbkPlqXFkdZ" && isOriginalIdentity);
  const [appearance,setAppearance] = useState(()=>readDmAppearance(appearanceKey));
  const resolveWallpaper = useMediaResolver();
  const wallpaperAppearance = appearance.background === 'photo' && appearance.image
    ? (() => { const image = resolveWallpaper(appearance.image); return image ? { ...appearance, image } : { ...appearance, background: 'none' as const }; })()
    : appearance;
  useEffect(()=>{
    const scopedCached = localStorage.getItem(appearanceKey);
    const legacyCached = isOriginalIdentity ? localStorage.getItem(legacyAppearanceKey) : null;
    if (!scopedCached && legacyCached) {
      try { localStorage.setItem(appearanceKey, legacyCached); } catch { /* optional cache */ }
    }
    setAppearance(readDmAppearance(appearanceKey));
    if(!user?.id || !id)return;
    let active=true;
    customFetch<{appearance:typeof appearance}>(`/api/dm/appearance?${new URLSearchParams({universeId:getActiveUniverseId(user.id),identityId,characterId:id})}`,
      {method:'GET',responseType:'json',cache:'no-store'})
      .then(result=>{if(active&&result.appearance){setAppearance(result.appearance);
        try{localStorage.setItem(appearanceKey,JSON.stringify(result.appearance));}catch{/* optional cache */}
      }}).catch(()=>{/* use cached appearance while offline */});
    return()=>{active=false;};
  },[appearanceKey,legacyAppearanceKey,isOriginalIdentity,user?.id,id,identityId]);
  const other = character(id);
  const messages = useThreadMessages(id);
  const videoCallOpen = videoCallKey === appearanceKey;
  // Opening a DM should reconcile messages written by server-side autonomy
  // even when this browser has been idle on an older universe revision.
  // The existing sync coordinator merges remote messages with unsaved local edits;
  // never replace the thread state or mark an incoming message read here.
  const refreshDmRef = useRef(actions.refreshAfterApproval);
  refreshDmRef.current = actions.refreshAfterApproval;
  useEffect(() => {
    if (!id || !user?.id) return;
    void refreshDmRef.current().catch(() => {
      // The sync coordinator retains and surfaces conflicts/errors globally.
      // A failed refresh must not discard locally composed messages.
    });
  }, [id, user?.id, identityId]);
  const [, navigate] = useLocation();
  const back = () => navigate('/messages');
  const [text, setText] = useState('');
  const [historyOnly, setHistoryOnly] = useState(false);
  const composerRef = useAutosizeComposer(text);

  const [showMusicLibrary, setShowMusicLibrary] = useState(false);
  const [attachmentsMenuOpen,setAttachmentsMenuOpen] = useState(false);
  const [chatSettingsOpen,setChatSettingsOpen]=useState(false);
  const [formattingOpen,setFormattingOpen]=useState(false);
  useEffect(()=>{setChatSettingsOpen(false);setAttachmentsMenuOpen(false);setFormattingOpen(false);},[id,identityId]);
  const [profilePickerOpen,setProfilePickerOpen] = useState(false);
  const [appearanceMenuOpen,setAppearanceMenuOpen] = useState(false);
  const [eventsMenuOpen,setEventsMenuOpen] = useState(false);
  const [musicDraftStatus, setMusicDraftStatus] = useState('');
  const [savingMusicDraft, setSavingMusicDraft] = useState(false);
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [listeningId, setListeningId] = useState<string | null>(null);
  const [voiceRequest, setVoiceRequest] = useState(false);
  const playbackRef = useRef<HTMLAudioElement | null>(null);
  const [recordingTip, setRecordingTip] = useState(false);
  const [reacting, setReacting] = useState<string | null>(null);
  const [hiding, setHiding] = useState<string | null>(null);
  const rewindFrom = (anchorId:string) => {
    if(!id||otherTyping||bridgePending)return;
    try {
      const tail=rewindTail(state,me.id,id,anchorId);
      if(!tail.length)return;
      if(!window.confirm(`Rewind: conservar este mensaje y eliminar ${tail.length} posteriores de este chat en ECHO. No modifica el historial nativo de Kindroid ni sus recuerdos. ¿Continuar?`))return;
      actions.rewindMessage(id,anchorId,tail);if(quoteId&&tail.includes(quoteId))setQuoteId(null);
    }catch(e){setError((e as Error).message);}
  };
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  useEffect(()=>{followLatest.current=true;},[id,identityId]);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pendingRef = useRef(pending); pendingRef.current = pending;
  const activeThreadRef = useRef(id); activeThreadRef.current = id;
  const unreadCount = messages.filter((m) => m.recipientId === me.id && !m.readBy.includes(me.id)).length;
  const byId = useMemo(() => new Map(messages.map(m => [m.id, m])), [messages]);

  useEffect(() => {
    if (unreadCount > 0) actions.markThreadRead(id);
  }, [unreadCount, id, me.id, actions]);

  useEffect(() => {
    if(followLatest.current)endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length,id,identityId]);

  useEffect(() => {
    if (!id || !user?.id) { setOtherTyping(false);setBridgePending(false);setBridgePhase(undefined); return; }
    let active = true, checking=false, wasTyping=false, lastPhase:string|undefined;
    setOtherTyping(false);setBridgePending(false);setBridgePhase(undefined);
    const check = async () => {
      if(checking||document.visibilityState==="hidden")return;
      checking=true;
      try {
        const universeId = getActiveUniverseId(user.id);
        const result = await customFetch<{ typing: boolean;phase?:string }>(`/api/autonomy/typing?${new URLSearchParams({ universeId, characterId: id, identityId })}`, { method: 'GET', responseType: 'json', cache: 'no-store' });
        if (active) {setOtherTyping(result.typing);setBridgePhase(result.phase);setBridgePending(["queued","generating","saving","uncertain"].includes(result.phase??""));if((wasTyping&&!result.typing)||(result.phase==="saving"&&lastPhase!=="saving"))void refreshDmRef.current().catch(()=>{});wasTyping=result.typing;lastPhase=result.phase;}
      } catch { if (active) setOtherTyping(false); } finally {checking=false;}
    };
    void check();
    const timer = window.setInterval(() => void check(), 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, [id, user?.id, identityId]);

  const [kindroidFailure, setKindroidFailure] = useState<string | null>(null);
  const [recoveringKindroidReply, setRecoveringKindroidReply] = useState(false);
  const [kindroidRecoveryNotice, setKindroidRecoveryNotice] = useState<string | null>(null);
  const retryKindroidReply = async () => {
    if (!user?.id || !id || recoveringKindroidReply) return;
    const latest = [...messages].sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (!latest || latest.senderId !== identityId || latest.recipientId !== id) return;
    setRecoveringKindroidReply(true); setKindroidRecoveryNotice(null);
    try {
      if(bridgePhase==="uncertain"||bridgePhase==="unknown"){
        await customFetch("/api/autonomy/recover-kindroid-reply",{method:"POST",responseType:"json",body:JSON.stringify({universeId:getActiveUniverseId(user.id),characterId:id,messageId:latest.id})});
        await refreshDmRef.current();setKindroidRecoveryNotice("Respuesta recuperada sin volver a generar.");return;
      }
      await customFetch('/api/autonomy/retry-dm-reply', {
        method: 'POST', responseType: 'json',
        body: JSON.stringify({ universeId: getActiveUniverseId(user.id), characterId: id, messageId: latest.id }),
      });
      setKindroidRecoveryNotice('Reintento solicitado. No se creó otro mensaje en ECHO.');
    } catch {
      setKindroidRecoveryNotice(bridgePhase==='uncertain'||bridgePhase==='unknown'?'La respuesta todavía no pudo confirmarse. No se volvió a generar.':'No se pudo solicitar el reintento.');
    } finally { setRecoveringKindroidReply(false); }
  };
  useEffect(() => {
    if (!id || !user?.id) { setKindroidFailure(null); return; }
    let active = true, checking=false;
    const check = async () => {
      if(!active||checking||document.visibilityState==='hidden')return;
      checking=true;
      try {
        const params = new URLSearchParams({ universeId: getActiveUniverseId(user.id), characterId: id });
        const result = await customFetch<{ error: { code: string; at: string } | null }>(
          `/api/autonomy/dm-error?${params}`, { method: 'GET', responseType: 'json', cache: 'no-store' });
        if (!active) return;
        const code = result.error?.code;
        setKindroidFailure(code === 'KINDROID_RATE_LIMITED'
          ? 'Kindroid alcanzó temporalmente su límite. Esperá un poco antes de volver a escribir.'
          : code?.startsWith('KINDROID_')
            ? 'Kindroid no pudo responder. Revisá la conexión antes de enviar otro mensaje; ECHO no lo reenvió automáticamente.'
            : null);
      } catch { /* Keep the last confirmed error during a transient network failure. */ }
      finally {checking=false;}
    };
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [id, user?.id]);

  // Revoke local previews on unmount / route change.
  useEffect(() => () => pendingRef.current.forEach(p => URL.revokeObjectURL(p.preview)), [id]);
  useEffect(() => { setQuoteId(null); setPending([]); setError(null); }, [id]);

  // Keep the composer above the on-screen keyboard where visualViewport is available.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      root.style.setProperty('--echo-keyboard-inset', `${Math.round(inset)}px`);
    };
    // Recalculate on keyboard resize, but do not force-scroll on every visual viewport event:
    // iOS fires viewport scroll events while the user is reading older messages.
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      root.style.removeProperty('--echo-keyboard-inset');
    };
  }, []);

  // On-demand TTS is opt-in per tap. No provider configured => no paid request.
  const listenToMessage = async (messageId: string) => {
    if (listeningId) return;
    setListeningId(messageId);
    setError(null);
    try {
      if (!user?.id || !other) throw new Error('No se pudo identificar el personaje.');
      const audio = await customFetch<Blob>('/api/voices/basic/listen', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ universeId: getActiveUniverseId(user.id), characterId: other.id, messageId }),
        responseType: 'blob',
      });
      if (!(audio instanceof Blob) || audio.size === 0) throw new Error('El motor no devolvió audio.');
      playbackRef.current?.pause();
      const url = URL.createObjectURL(audio);
      const player = new Audio(url);
      playbackRef.current = player;
      player.onended = () => { URL.revokeObjectURL(url); if (playbackRef.current === player) playbackRef.current = null; };
      player.onerror = () => { URL.revokeObjectURL(url); setError('No se pudo reproducir la voz.'); };
      await player.play();
    } catch (e) {
      const message = (e as Error).message ?? '';
      setError(message.includes('VOICE_ENGINE_NOT_CONFIGURED') ? 'Las voces reales estarán disponibles cuando conectemos el motor de voz.' : 'No se pudo generar la voz. No se modificó el mensaje.');
    } finally { setListeningId(null); }
  };
  useEffect(() => () => { playbackRef.current?.pause(); }, []);

  const transcribeAudio = async (attachment: MessageAttachment): Promise<string> => {
    const result = await customFetch<{ transcript: string }>('/api/storage/audio/transcribe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ objectPath: attachment.url }), responseType: 'json',
    });
    return result.transcript;
  };

  const processUpload = async (key: string, file: File | Blob, threadId: string, durationSeconds?: number) => {
    try {
      const a = await uploadAttachment(file);
      let transcript: string | undefined;
      let transcriptionWarning: string | undefined;
      if (a.type === 'audio') {
        try { transcript = await transcribeAudio(a); }
        catch { transcriptionWarning = 'El audio se guardó, pero no se pudo transcribir. Podés reintentar o escribir lo que dijiste.'; }
      }
      if (activeThreadRef.current === threadId) setPending(items => items.map(p => p.key === key ? {
        ...p, uploading: false, error: undefined, transcript, transcriptionWarning,
        attachment: { ...a, ...(durationSeconds && !a.durationSeconds ? { durationSeconds: Math.round(durationSeconds) } : {}) },
      } : p));
    } catch (error) {
      if (activeThreadRef.current === threadId) setPending(items => items.map(p => p.key === key ? {
        ...p, uploading: false, error: (error as Error).message || 'No se pudo subir.',
      } : p));
    }
  };

  const addFiles = useCallback((files: (File | Blob)[], meta?: { durationSeconds?: number }) => {
    setError(null);
    try { validateAttachments(files, pendingRef.current.length); }
    catch (e) { setError((e as Error).message); return; }
    const threadAtStart = activeThreadRef.current;
    for (const f of files) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const entry: Pending = { key, kind: kindOf(f.type)!, preview: URL.createObjectURL(f), name: f instanceof File ? f.name : 'Nota de voz', uploading: true, file: f, durationSeconds: meta?.durationSeconds };
      setPending(p => [...p, entry]);
      void processUpload(key, f, threadAtStart, meta?.durationSeconds);
    }
  }, []);

  const retryUpload = (key: string) => {
    const item = pendingRef.current.find(p => p.key === key);
    if (!item || item.uploading || !item.error) return;
    setPending(items => items.map(p => p.key === key ? { ...p, uploading: true, error: undefined } : p));
    void processUpload(key, item.file, activeThreadRef.current, item.durationSeconds);
  };

  const retryTranscription = async (key: string) => {
    const item = pendingRef.current.find(p => p.key === key);
    if (!item?.attachment || item.uploading || item.attachment.type !== 'audio') return;
    const threadAtStart = activeThreadRef.current;
    setPending(items => items.map(p => p.key === key ? { ...p, uploading: true, transcriptionWarning: undefined } : p));
    try {
      const transcript = await transcribeAudio(item.attachment);
      if (activeThreadRef.current === threadAtStart) setPending(items => items.map(p => p.key === key ? {
        ...p, uploading: false, transcript, transcriptionWarning: undefined,
      } : p));
    } catch {
      if (activeThreadRef.current === threadAtStart) setPending(items => items.map(p => p.key === key ? {
        ...p, uploading: false, transcriptionWarning: 'No se pudo transcribir. Podés volver a intentar o escribir lo que dijiste.',
      } : p));
    }
  };

  const recorder = useVoiceRecorder(
    (blob, secs) => { setRecordingTip(false); addFiles([blob], { durationSeconds: secs }); },
    (msg) => { setRecordingTip(false); setError(msg); },
  );

  const remove = (key: string) => setPending(p => {
    const hit = p.find(x => x.key === key);
    if (hit) URL.revokeObjectURL(hit.preview);
    return p.filter(x => x.key !== key);
  });

  if (!other || other.id === me.id)
    return <EmptyState title={t("Conversación no disponible")} body={t("No puedes escribirte a ti mismo, aunque a veces apetezca.")} />;

  const uploading = pending.some(p => p.uploading);
  const failed = pending.some(p => p.error);
  const ready = pending.filter(p => p.attachment).map(p => p.attachment!);
  const canSend = !uploading && !failed && recorder.status === 'idle' && (!!text.trim() || ready.length > 0);
  const quoted = quoteId ? byId.get(quoteId) : undefined;

  const requestVoiceReply = (quote?: Message) => {
    // Explicit request, not a fabricated audio reply. Production TTS is not connected yet.
    setQuoteId(quote?.id ?? null);
    setVoiceRequest(true);
    setText('¿Me respondés con una nota de voz?');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    try {
      const spoken = pending.filter(p => p.transcript).map(p => `[Transcripción de nota de voz]: ${p.transcript}`).join('\n');
      const messageText = [text.trim(), spoken].filter(Boolean).join('\n\n');
      followLatest.current=true;
      actions.sendMessage(other.id, messageText, { ...(historyOnly ? { historyOnly: true } : {}), ...(quoted ? { quoteMessageId: quoted.id } : {}), ...(ready.length ? { attachments: ready } : {}) });
      pending.forEach(p => URL.revokeObjectURL(p.preview));
      setText(''); setPending([]); setQuoteId(null); setVoiceRequest(false); setHistoryOnly(false); setError(null);
    } catch (err) {
      setError((err as Error).message || 'No se pudo enviar. Tu borrador sigue aquí.');
    }
  };

  const jumpTo = (mid: string) => {
    const el = document.querySelector(`[data-message-id="${mid}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('ring-2', 'ring-primary/50', 'rounded-2xl');
    window.setTimeout(() => el.classList.remove('ring-2', 'ring-primary/50', 'rounded-2xl'), 1400);
  };

  useEffect(() => {
    const savedId = new URLSearchParams(window.location.search).get('saved');
    if (!savedId || !messages.some(m => m.id === savedId)) return;
    const frame = window.requestAnimationFrame(() => jumpTo(savedId));
    return () => window.cancelAnimationFrame(frame);
  }, [id, messages.length]);

  return (
    <div className="echo-v2-chat echo-private-chat relative isolate flex h-[100dvh] min-h-0 min-w-0 flex-col overflow-hidden bg-transparent">
      {appearance.background !== "none" && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0" style={{...dmBackgroundStyle(wallpaperAppearance),backgroundPosition:"center",backgroundSize:"cover",backgroundRepeat:"no-repeat"}} />}
      <header className="relative z-30 border-0 bg-transparent pt-safe">
        <div className="echo-dm-header flex min-h-[62px] items-center gap-2 px-3 py-2">
          <button onClick={back} aria-label={t("Volver")} className="tap grid size-9 shrink-0 place-items-center rounded-full hover:bg-secondary/50" data-testid="button-back"><ChevronLeft className="size-6" strokeWidth={1.6}/></button>
          <Link href={`/profile/${other.id}`} className="flex min-w-0 flex-1 items-center gap-2.5" data-testid="link-conversation-profile">
            <CharacterAvatar character={other} size={38}/>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1 text-[15px] font-semibold"><span className="truncate">{other.name}</span><VerifiedBadge account={other} className="size-3.5 shrink-0"/></div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">@{other.handle}</div>
            </div>
          </Link>
          {!other.archived&&<Link href={`/phone/${encodeURIComponent(other.id)}`} aria-label={t("Abrir celular")} title={t("Abrir celular")} className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-secondary/50" data-testid="link-dm-phone"><Smartphone size={21} strokeWidth={1.7}/></Link>}
          <div className="relative shrink-0">
            <button type="button" onClick={()=>{setChatSettingsOpen(v=>!v);setAttachmentsMenuOpen(false);}} aria-label={t("Configuración del chat")} aria-expanded={chatSettingsOpen} className="grid size-10 place-items-center rounded-full hover:bg-secondary/50" data-testid="button-dm-settings"><Settings size={22} strokeWidth={1.6}/></button>
            {chatSettingsOpen&&<><button type="button" aria-label={t("Cerrar")} className="fixed inset-0 z-30 cursor-default" onClick={()=>setChatSettingsOpen(false)}/><div role="menu" className="echo-chat-message-menu absolute right-0 top-full z-40 mt-2 w-56 rounded-2xl p-2 shadow-xl">
              {([{label:'Apariencia del chat',icon:Palette,action:()=>setAppearanceMenuOpen(true)},{label:'Acontecimientos',icon:Bookmark,action:()=>setEventsMenuOpen(true)},...(!other.archived?[{label:'Videollamada',icon:Video,action:()=>{playbackRef.current?.pause();setVideoCallKey(appearanceKey);}}]:[]),...(showAiPreferences?[{label:'Configuración de IA',icon:Sparkles,action:()=>setAiPreferencesOpen(true)}]:[])]).map(option=><button key={option.label} type="button" role="menuitem" className="flex items-center gap-3 rounded-xl px-3 py-2" onClick={()=>{setChatSettingsOpen(false);option.action();}}><option.icon size={18}/>{t(option.label)}</button>)}
            </div></>}
          </div>
        </div>
      </header>

      {videoCallOpen && !other.archived && <DmVideoCall key={appearanceKey} storageScope={appearanceKey} universeId={getActiveUniverseId(user?.id ?? '')} me={me} peer={other} messages={messages}
        onSend={dialogue => { actions.sendMessage(other.id, dialogue); }}
        onClose={() => setVideoCallKey(null)} />}

      {showAiPreferences && <DmAiPreferencesPanel open={aiPreferencesOpen} onClose={() => setAiPreferencesOpen(false)} characterId={other.id} universeId={user?.id ? getActiveUniverseId(user.id) : 'primary'} peers={state.characters.filter(c => !c.archived).map(c => ({ id: c.id, name: c.name }))} />}

      <div ref={scrollRef} onScroll={()=>{const el=scrollRef.current;if(el)followLatest.current=el.scrollHeight-el.scrollTop-el.clientHeight<100;}} className="relative z-10 min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain bg-transparent px-3 pb-4 pt-6 sm:px-4 [scrollbar-color:theme(colors.muted.foreground)_transparent] [scrollbar-width:thin]" data-testid="list-conversation-messages">
        <div className="mb-8 flex flex-col items-center text-center">
          <CharacterAvatar character={other} size={72} />
          <div className="mt-3 inline-flex items-center gap-1.5 font-display text-lg">{other.name}<VerifiedBadge account={other} /></div>
          <div className="text-xs text-muted-foreground">{other.occupation} · {other.location}</div>
        </div>
        {messages.length === 0 && <p className="text-center text-sm text-muted-foreground" data-testid="text-conversation-empty">{t("Todavía no os habéis escrito. Envía el primer mensaje para empezar.")}</p>}
        <ul className="flex flex-col gap-3">
          {messages.map((m, i) => (
            <Bubble
              key={m.id} m={m} layout={appearance.layout??'chat'} mine={m.senderId === me.id} meId={me.id} otherId={other.id}
              showTime={i === 0 || new Date(m.createdAt).getTime() - new Date(messages[i - 1].createdAt).getTime() > 3 * 3600_000}
              state={state} quoted={m.quoteMessageId ? byId.get(m.quoteMessageId) ?? null : undefined}
              names={{ [me.id]: me.name, [other.id]: other.name }}
              reacting={reacting === m.id}
              onToggleReacting={() => setReacting(r => r === m.id ? null : m.id)}
              onReact={(v) => { try { actions.reactMessage(m.id, v); } catch (e) { setError((e as Error).message); } setReacting(null); }}
              canListen={m.senderId === other.id && !!other.configuration?.voice?.basicVoiceId && !!m.text.trim() && !m.attachments?.some(a => a.type === 'audio') && m.text.length <= 500}
              listening={listeningId === m.id}
              onListen={() => void listenToMessage(m.id)}
              onRequestVoice={() => requestVoiceReply(m)}
              onCreateScene={() => {
                const history = messages.slice(Math.max(0, i - 11), i + 1).map(item => ({
                  sender: item.senderId === me.id ? me.name : other.name,
                  text: item.text.slice(0, 1200),
                }));
                sessionStorage.setItem('echo:scene-from-dm', JSON.stringify({
                  universeId: user?.id ? getActiveUniverseId(user.id) : 'primary',
                  messageId: m.id, peerId: other.id, peerName: other.name, history,
                }));
                navigate('/scenes?fromDm=1');
              }}
              onReply={() => setQuoteId(m.id)}
              onRewind={i<messages.length-1&&!otherTyping&&!bridgePending?()=>rewindFrom(m.id):undefined}
              onSave={() => { try { actions.toggleSaveMessage(m.id); } catch (e) { setError((e as Error).message); } }}
              onEdit={(value) => { try { actions.editMessage(m.id, value); } catch (e) { setError((e as Error).message); } }}
              onApplyTweak={(expected, value) => { try { actions.applyTweakedMessage(m.id, expected, value); return true; } catch (e) { setError((e as Error).message); return false; } }}
              universeId={user?.id ? getActiveUniverseId(user.id) : 'primary'}
              onJump={jumpTo}
              hiding={hiding === m.id}
              onToggleHiding={() => setHiding(h => h === m.id ? null : m.id)}
              onHide={() => { try { actions.hideMessage(m.id); if (quoteId === m.id) setQuoteId(null); } catch (e) { setError((e as Error).message); } setHiding(null); }}
            />
          ))}
        </ul>
        {otherTyping && (
          <div className="mt-2 flex items-center gap-2" role="status" aria-label={`${other.name} ${t("está escribiendo")}`} data-testid="dm-typing-indicator">
            <CharacterAvatar character={other} size={26} />
            <div className="echo-chat-typing flex items-center gap-1 rounded-[20px] rounded-bl-md px-4 py-3" aria-hidden="true">
              {[0, 1, 2].map(i => <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground" style={{ animationDelay: `${i * 160}ms`, animationDuration: "900ms" }} />)}
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>


    <form onSubmit={submit} className="echo-chat-composer relative bottom-[var(--echo-keyboard-inset,0px)] z-40 border-0 bg-transparent px-3 pb-safe pt-2" data-testid="form-composer">
        {(bridgePhase==="uncertain"||bridgePhase==="unknown")&&<div role="status" className="mb-2 rounded-xl bg-secondary px-3 py-2 text-xs">La respuesta todavía no está confirmada. ECHO conserva el mensaje original.<button type="button" disabled={recoveringKindroidReply} onClick={()=>void retryKindroidReply()} className="mt-1 block font-semibold underline">Consultar respuesta guardada</button></div>}
        {kindroidFailure && (
          <div role="alert" className="mb-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive" data-testid="kindroid-dm-error">
            {kindroidFailure}
            <button type="button" disabled={recoveringKindroidReply} onClick={() => void retryKindroidReply()} className="mt-2 block font-semibold underline disabled:opacity-50">Reintentar mensaje original</button>
          </div>
        )}
        {kindroidRecoveryNotice && <div role="status" className="mb-2 rounded-xl bg-secondary px-3 py-2 text-xs">{kindroidRecoveryNotice}</div>}

        {error && (
          <div role="alert" className="mb-2 flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive" data-testid="text-composer-error">
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label={t("Cerrar aviso")} data-testid="button-dismiss-composer-error"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}
        {voiceRequest && <p className="mb-2 rounded-xl bg-secondary/70 px-3 py-2 text-xs text-muted-foreground">{t("Petición de audio: se enviará como mensaje. La generación de voz todavía requiere conectar el motor.")}</p>}
        {quoteId && (
          <div className="mb-2 flex items-center gap-2 rounded-xl border-l-2 border-primary bg-secondary/70 px-3 py-2" data-testid="composer-quote">
            <CornerUpLeft className="h-3.5 w-3.5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1 text-xs">
              <div className="font-semibold">{t('Respondiendo a')} {quoted ? (quoted.senderId === me.id ? t('ti') : other.name.split(' ')[0]) : t('un mensaje')}</div>
              <div className="truncate text-muted-foreground">{quoted ? summarize(quoted, t) : 'Mensaje no disponible'}</div>
            </div>
            <button type="button" onClick={() => setQuoteId(null)} aria-label={t("Cancelar cita")} className="tap grid h-8 w-8 place-items-center rounded-full hover:bg-background" data-testid="button-cancel-quote"><X className="h-4 w-4" /></button>
          </div>
        )}
        {recorder.status === 'recording' && recordingTip && <p className="mb-2 text-center text-xs text-muted-foreground">{t("Grabando… Tocá el cuadrado para terminar y escuchar antes de enviar. El tacho descarta la nota.")}</p>}
        {pending.length > 0 && (
          <ul className="mb-2 flex gap-2 overflow-x-auto pb-1" data-testid="list-pending-attachments">
            {pending.map(p => (
              <li key={p.key} className={cn('relative shrink-0 overflow-hidden rounded-xl border bg-card', p.error ? 'border-destructive' : 'border-border')} data-testid={`pending-attachment-${p.key}`}>
                {p.kind === 'image' && <img src={p.preview} alt="" className="h-20 w-20 object-cover" />}
                {p.kind === 'video' && <video src={p.preview} muted playsInline preload="metadata" className="h-20 w-20 object-cover" />}
                {p.kind === 'audio' && <VoicePreview src={p.preview} durationSeconds={p.durationSeconds} uploading={p.uploading} error={p.error} onRetry={() => retryUpload(p.key)} onDiscard={() => remove(p.key)} />}
                {p.kind !== 'audio' && p.error && <button type="button" onClick={() => retryUpload(p.key)} className="mx-2 mb-1 rounded-md bg-secondary px-2 py-1 text-xs font-semibold" data-testid={`button-retry-attachment-${p.key}`}>{t("Reintentar subida")}</button>}
                {p.kind !== 'audio' && (p.uploading || p.error) && (
                  <span className={cn('absolute inset-x-0 bottom-0 px-1.5 py-0.5 text-[10px]', p.error ? 'bg-destructive text-destructive-foreground' : 'bg-background/80 text-muted-foreground')}>
                    {p.error ? t('Error al subir') : t('Subiendo…')}
                  </span>
                )}
                {p.kind !== 'audio' && <button type="button" onClick={() => remove(p.key)} aria-label={`Quitar ${p.name}`} className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-background/90" data-testid={`button-remove-attachment-${p.key}`}>
                  <X className="h-3.5 w-3.5" />
                </button>}
              </li>
            ))}
          </ul>
        )}
        {pending.some(p => p.kind === 'audio' && !p.uploading && p.attachment && !p.error) && (
          <div className="mb-2 space-y-2" data-testid="voice-transcript-editor">
            {pending.filter(p => p.kind === 'audio' && !p.uploading && p.attachment && !p.error).map(p => (
              <div key={p.key} className="rounded-xl border border-border bg-card p-3">
                <label htmlFor={`voice-transcript-${p.key}`} className="mb-1 block text-xs font-semibold">
                  Transcripción de la nota de voz (podés corregirla)
                </label>
                <textarea
                  id={`voice-transcript-${p.key}`}
                  value={p.transcript ?? ''}
                  maxLength={10000}
                  rows={2}
                  placeholder={t("Escribí acá lo que dijiste si la transcripción falló…")}
                  onChange={e => setPending(items => items.map(item =>
                    item.key === p.key ? { ...item, transcript: e.target.value, transcriptionWarning: undefined } : item))}
                  className="w-full resize-none rounded-lg border border-input bg-background p-2 text-sm focus:border-primary/60 focus:outline-none"
                  data-testid={`input-voice-transcript-${p.key}`}
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  El personaje usará este texto para responder y recordar. El audio original no cambia.
                </p>
              </div>
            ))}
          </div>
        )}
        {pending.some(p => p.transcriptionWarning && !p.uploading) && (
          <div className="mb-2 space-y-1">
            {pending.filter(p => p.transcriptionWarning && !p.uploading).map(p => (
              <div key={p.key} className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs">
                <p>{p.transcriptionWarning}</p>
                {p.attachment?.type === 'audio' && (
                  <button type="button" onClick={() => void retryTranscription(p.key)}
                    className="mt-1 rounded-md bg-secondary px-2 py-1 font-medium" data-testid={`button-retry-transcription-${p.key}`}>
                    Reintentar transcripción
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {pending.some(p => p.error) && (
          <div role="alert" className="mb-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive" data-testid="attachment-upload-error">
            {pending.filter(p => p.error).map(p => <p key={p.key} className="break-words">{p.error}</p>)}
          </div>
        )}
        {(appearanceMenuOpen||eventsMenuOpen)&&<div className="relative z-50 mb-2 flex justify-start">
          {appearanceMenuOpen&&<DmAppearanceSettings storageKey={appearanceKey} value={appearance} onChange={setAppearance} externalOpen onExternalClose={()=>setAppearanceMenuOpen(false)}/>}
          {eventsMenuOpen&&id&&<DmCanonReview universeId={getActiveUniverseId(user?.id??'')} peerId={id} externalOpen onExternalClose={()=>setEventsMenuOpen(false)}/>}
        </div>}
        {musicDraftStatus && <p role="status" className="mb-2 text-xs text-muted-foreground">{musicDraftStatus}</p>}
        {showMusicLibrary && <div className="mb-3">
          <MusicLibraryPicker characterId={me.id} onCancel={() => setShowMusicLibrary(false)} onSelect={async selection => {
            if (savingMusicDraft || !other) return;
            setSavingMusicDraft(true); setMusicDraftStatus('');
            try {
              await customFetch('/api/music/share-reference', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ trackId: selection.id, surface: 'dm', targetId: other.id,
                  clipStartSeconds: selection.clipStartSeconds, clipDurationSeconds: selection.clipDurationSeconds }),
                responseType: 'json',
              });
              const published = await customFetch<{ items: Array<{ id: string }> }>('/api/music/published', { responseType: 'json' });
              if (!published.items.some(item => item.id === selection.id)) {
                setMusicDraftStatus('Publicá primero esta canción desde ECHO Music para enviarla.');
                return;
              }
              actions.sendMessage(other.id, '', { musicTrackId: selection.id, musicTitle: selection.title });
              setMusicDraftStatus('Canción enviada. No se gastaron créditos de generación.');
              setShowMusicLibrary(false);
            } catch {
              setMusicDraftStatus('No se pudo preparar la canción para este chat.');
            } finally { setSavingMusicDraft(false); }
          }} />
        </div>}
        {recorder.status !== 'idle' ? (
          <div className="flex items-center gap-2 pb-1" data-testid="status-recording">
            <button type="button" onClick={() => { recorder.cancel(); setRecordingTip(false); }} aria-label={t("Descartar grabación")} className="tap grid h-12 w-12 place-items-center rounded-full bg-secondary" data-testid="button-cancel-recording"><Trash2 className="h-5 w-5" /></button>
            <div className="flex h-12 flex-1 items-center gap-2 rounded-full border border-primary/50 bg-card px-5 text-[15px]">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-destructive" />
              <span role="status" aria-live="off">{recorder.status === 'requesting' ? t('Pidiendo micrófono…') : `${formatDuration(recorder.elapsed)} / ${formatDuration(MAX_RECORDING_MS / 1000)}`}</span>
            </div>
            <button type="button" onClick={() => { recorder.stop(); setRecordingTip(false); }} disabled={recorder.status !== 'recording'} aria-label={t("Detener grabación")} className="tap grid h-12 w-12 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-35" data-testid="button-stop-recording"><Square className="h-4 w-4 fill-current" /></button>
          </div>
        ) : (
          <div>
          {([...text.matchAll(SHARED_PROFILE)].map(match => state.characters.find(c => c.id === match[1])).filter((c): c is NonNullable<typeof c> => !!c)).map(c => <div key={c.id} className="mb-2 flex items-center justify-between rounded-2xl border border-border bg-card px-3 py-2 text-sm" data-testid="composer-shared-profile"><div><span className="block font-semibold">{c.name}</span><span className="text-xs text-muted-foreground">@{c.handle} · Se enviará junto con tu mensaje</span></div><button type="button" className="rounded-lg px-2 py-1 text-xs text-muted-foreground" onClick={()=>setText(prev=>prev.replace(`[ECHO_PROFILE:${c.id}]`, '').trim())}>Quitar</button></div>)}
           <ChatIdentity excluded={other.id} disabled={bridgePending||otherTyping||uploading||recorder.status!=='idle'} hasDraft={!!text.trim()||pending.length>0}/>
           {historyOnly&&<div className="mb-2 flex items-center justify-between rounded-xl bg-secondary/70 px-3 py-2 text-xs" data-testid="history-only-mode"><span>Solo historial · No solicita respuesta IA</span><button type="button" onClick={()=>setHistoryOnly(false)} aria-label="Cancelar modo historial">Cancelar</button></div>}
           {formattingOpen&&<FormattingToolbar inputRef={composerRef} value={text} onChange={setText} maxLength={10000} className="mb-2" />}
          <div className="flex min-w-0 items-end gap-2 pb-1">
            <input ref={fileRef} type="file" multiple hidden accept="image/*,video/mp4,video/webm,audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav,audio/x-wav"
              onChange={(e) => { addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} data-testid="input-attachment-file" />
            <div className="relative shrink-0">
              {attachmentsMenuOpen&&<div className="absolute bottom-full left-0 z-50 mb-3 w-[min(19rem,calc(100vw-2rem))] rounded-3xl border border-white/20 bg-background/85 p-2 shadow-2xl backdrop-blur-2xl" role="menu" aria-label="Opciones del chat">
                {([
                  {label:'Formato de texto',icon:Pencil,action:()=>setFormattingOpen(v=>!v)},
                  {label:historyOnly?'Volver a enviar normalmente':'Insertar como historial (sin IA)',icon:Pencil,action:()=>setHistoryOnly(v=>!v)},
                  {label:'Adjuntar fotos o archivos',icon:ImagePlus,action:()=>fileRef.current?.click()},
                  {label:'Sacar foto',icon:Camera,action:()=>cameraRef.current?.click()},
                  {label:'ECHO Music',icon:Music2,action:()=>{setShowMusicLibrary(true);setMusicDraftStatus('');}},
                  {label:'Compartir perfil',icon:Send,action:()=>setProfilePickerOpen(true)},
                ]).map(option=><button key={option.label} type="button" role="menuitem" onClick={()=>{setAttachmentsMenuOpen(false);option.action();}} className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm hover:bg-white/10"><option.icon className="h-5 w-5 shrink-0"/>{t(option.label)}</button>)}
                <div className="echo-dm-meme-option"><MemeMaker key={getActiveUniverseId(user?.id??"")+":"+me.id} universeId={getActiveUniverseId(user?.id??"")} characterId={me.id} onUse={file=>{addFiles([file]);setAttachmentsMenuOpen(false);}}/></div>
              </div>}
              {profilePickerOpen && <div className="absolute bottom-full left-0 z-50 mb-3 max-h-72 w-[min(19rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border border-border bg-background p-2 shadow-2xl" role="dialog" aria-label="Compartir perfil">
                <button type="button" className="w-full rounded-xl px-3 py-2 text-left text-xs text-muted-foreground" onClick={()=>setProfilePickerOpen(false)}>Cerrar</button>
                {state.characters.filter(c=>!c.archived && (!c.privateAccount || c.id===me.id)).map(c=><button key={c.id} type="button" className="w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-secondary" onClick={()=>{setText(prev=>[prev.trim(),`[ECHO_PROFILE:${c.id}]`].filter(Boolean).join('\n\n'));setProfilePickerOpen(false);composerRef.current?.focus();}}>@{c.handle} · {c.name}</button>)}
              </div>}
              <button type="button" onClick={()=>setAttachmentsMenuOpen(v=>!v)} aria-label="Más opciones" aria-expanded={attachmentsMenuOpen} className="tap grid h-11 w-11 place-items-center rounded-full border border-white/25 bg-background/45 shadow-sm backdrop-blur-xl" data-testid="button-attach">
                <Plus className={cn('h-6 w-6 transition-transform',attachmentsMenuOpen&&'rotate-45')} strokeWidth={1.7}/>
              </button>
            </div>
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={e=>{addFiles(Array.from(e.target.files??[]));e.target.value='';}} />
            <textarea
              ref={composerRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={`${t("Escribir como")} ${me.name.split(' ')[0]}…`}
              rows={1}
              maxLength={10000}
              className="echo-dm-input box-border max-h-40 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto rounded-[24px] border border-white/15 bg-background/60 px-3.5 py-2.5 text-base leading-[22px] placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
              aria-label={`${t("Mensaje para")} ${other.name}`}
              data-testid="input-message"
            />
            {!text.trim() && ready.length === 0 && !uploading ? (
              <button type="button" onClick={() => { setRecordingTip(true); void recorder.start(); }} aria-label={t("Grabar nota de voz")} className="tap grid h-12 w-12 shrink-0 place-items-center rounded-full border border-white/20 bg-background/35 shadow-sm backdrop-blur-xl" data-testid="button-record-voice">
                <Mic className="h-5 w-5" strokeWidth={1.8} />
              </button>
            ) : (
              <button type="submit" disabled={!canSend} aria-label={t("Enviar mensaje")} className="tap grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-35" data-testid="button-send-message">
                <Send className="h-5 w-5" strokeWidth={1.8} />
              </button>
            )}
          </div>
          </div>
        )}
      </form>
    </div>
  );
}

function summarize(m: Message, t: (key: string) => string): string {
  if (m.text) return m.text;
  const a = m.attachments?.[0];
  if (a) return t(a.type === 'image' ? 'Foto' : a.type === 'video' ? 'Video' : 'Nota de voz');
  if (m.musicTrackId) return '🎵 ' + (m.musicTitle || 'ECHO Music');
  if (m.postId) return t('Publicación compartida');
  if (m.storyId) return t('Historia');
  return t('Mensaje');
}

function Bubble({ m, layout, mine, meId, otherId, showTime, state, quoted, names, reacting, onToggleReacting, onReact, onReply, onCreateScene, onJump, hiding, onToggleHiding, onHide, canListen, listening, onListen, onRequestVoice, onRewind, onSave, onEdit, onApplyTweak, universeId }: {
  m: Message; layout: 'chat' | 'narrative'; mine: boolean; meId: string; otherId: string; showTime: boolean; state: ReturnType<typeof useSocial>['state'];
  quoted: Message | null | undefined; names: Record<string, string>;  reacting: boolean;
  onToggleReacting(): void; onReact(v: string): void; onReply(): void; onCreateScene(): void; onJump(id: string): void;
  hiding: boolean; onToggleHiding(): void; onHide(): void;
  canListen: boolean; listening: boolean; onListen(): void; onRequestVoice(): void;
  onRewind?:()=>void;
  onSave(): void; onEdit(value: string): void;
  onApplyTweak(expected: string, value: string): boolean; universeId: string;
}) {
  const t = useConversationText();
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.text);
  const [tweakOpen, setTweakOpen] = useState(false);
  const [tweakInstruction, setTweakInstruction] = useState('');
  const [tweakPreview, setTweakPreview] = useState('');
  const [tweakOriginal, setTweakOriginal] = useState('');
  const [tweakBusy, setTweakBusy] = useState(false);
  const [tweakError, setTweakError] = useState(false);
  const generateTweak = async () => {
    if (!tweakInstruction.trim() || tweakBusy) return;
    setTweakBusy(true); setTweakError(false); setTweakPreview(''); setTweakOriginal(m.text);
    try {
      const result = await customFetch<{ text: string }>('/api/ai-engine/tweak-message', { method: 'POST', responseType: 'json', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ universeId, messageId: m.id, instructions: tweakInstruction.trim() }) });
      setTweakPreview(result.text);
    } catch { setTweakError(true); } finally { setTweakBusy(false); }
  };
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gesture = useRef<{ x: number; y: number; opened: boolean; swiped: boolean } | null>(null);
  const clearPress = () => { if (pressTimer.current) clearTimeout(pressTimer.current); pressTimer.current = null; };
  const startGesture = (x: number, y: number) => {
    clearPress();
    gesture.current = { x, y, opened: false, swiped: false };
    pressTimer.current = setTimeout(() => {
      if (gesture.current && !gesture.current.swiped) {
        gesture.current.opened = true;
        setMenuOpen(true);
      }
    }, 550);
  };
  const moveGesture = (x: number, y: number) => {
    const start = gesture.current;
    if (!start) return;
    const dx = x - start.x;
    const dy = y - start.y;
    if (Math.abs(dy) > 12 || dx < -15 || Math.abs(dx) > 15) clearPress();
    if (Math.abs(dy) > 25) start.swiped = true;
  };
  const endGesture = (x: number, y: number) => {
    clearPress();
    const start = gesture.current;
    gesture.current = null;
    if (!start || start.opened || start.swiped) return;
    const dx = x - start.x;
    const dy = y - start.y;
    if (dx > 65 && Math.abs(dy) < 35) onReply();
  };
  useEffect(() => () => clearPress(), []);
  const resolveMedia = useMediaResolver();
  const { openStoryList } = useStoryViewer();
  const story = m.storyId ? state.stories.find((s) => s.id === m.storyId) : undefined;
  const post = m.postId ? state.posts.find((p) => p.id === m.postId) : undefined;
  const reactions = m.reactions ?? [];
  const mineReaction = reactions.find(r => r.actorId === meId)?.value;
  const { visibleText, transcript } = splitVoiceTranscript(m.text, !!m.attachments?.some(a => a.type === 'audio'));
  const sharedProfileIds = [...visibleText.matchAll(SHARED_PROFILE)].map(match=>match[1]);
  const [copied, setCopied] = useState(false);
  const cleanVisibleText = visibleText.replace(SHARED_PROFILE, '').trim();
  return (
    <li onContextMenu={(e) => { e.preventDefault(); if (window.matchMedia('(min-width: 640px)').matches) { clearPress(); setMenuOpen(true); } }} onTouchStart={(e) => { const touch = e.touches[0]; if (touch && !(e.target as HTMLElement).closest("button,a,input,textarea,video,audio,details")) startGesture(touch.clientX,touch.clientY); }} onTouchEnd={(e) => { const touch = e.changedTouches[0]; if (touch) endGesture(touch.clientX, touch.clientY); else clearPress(); }} onTouchCancel={() => { clearPress(); gesture.current = null; }} onTouchMove={(e) => { const touch = e.touches[0]; if (touch) moveGesture(touch.clientX, touch.clientY); }} className={cn('fade-up group flex min-w-0 max-w-full flex-col transition-shadow', mine ? 'items-end' : 'items-start')} data-testid={`message-${m.id}`} data-message-id={m.id}>
      {showTime && <span className="my-3 self-center text-[11px] text-muted-foreground">{timeAgo(m.createdAt)}</span>}
      {m.storyId && (
        <div className={cn('mb-1 flex flex-col gap-1', mine ? 'items-end' : 'items-start')}>
          <span className="text-[11px] text-muted-foreground">{story?.reactions?.some(r => r.actorId === m.senderId && r.value === m.text) || REACTIONS.includes(m.text)
            ? (mine ? t('Reaccionaste a su historia') : t('Reaccionó a tu historia'))
            : !m.text ? t('Historia compartida') : (mine ? t('Respondiste a su historia') : t('Respondió a tu historia'))}</span>
          {story && canViewStory(story, meId, state) && isStoryActive(story) ? (
            <button type="button" onClick={() => openStoryList(story.authorId, [story.id])} aria-label={t("Historia")}><img src={resolveMedia(story.image, { sourceType: 'story', sourceContentId: story.id })} alt="Historia" className="h-36 w-24 rounded-xl object-cover opacity-90" /></button>
          ) : (
            <span className="rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground">{t("Historia no disponible")}</span>
          )}
        </div>
      )}
      {sharedProfileIds.map(profileId => { const profile = state.characters.find(c=>c.id===profileId && !c.archived); return profile ? <Link key={profileId} href={`/profile/${profile.id}`} className="mb-1 block rounded-2xl border border-border bg-card px-4 py-3 text-sm" data-testid={`link-shared-profile-${m.id}`}><span className="block font-semibold">{profile.name}</span><span className="text-muted-foreground">@{profile.handle} · Ver perfil</span></Link> : null; })}
      {post && (
        <Link href={`/p/${post.id}`} className="mb-1 block w-48 overflow-hidden rounded-2xl border border-border bg-card" data-testid={`link-shared-post-${m.id}`}>
          {postMedia(post).length > 0 && <img src={resolveMedia(post.image, { sourceType: 'post', sourceContentId: post.id })} alt="" className="aspect-[4/5] w-full object-cover" />}
          <p className="truncate px-3 py-2 text-xs text-muted-foreground">{post.caption}</p>
        </Link>
      )}
      {quoted !== undefined && (
        <button type="button" disabled={!quoted} onClick={() => quoted && onJump(quoted.id)}
          className={cn('mb-0.5 max-w-[70%] rounded-2xl border-l-2 border-primary/70 bg-secondary/60 px-3 py-1.5 text-left text-xs', mine ? 'mr-1' : 'ml-1')}
          data-testid={`button-quote-${m.id}`}>
          <span className="block font-semibold text-muted-foreground">{quoted ? names[quoted.senderId] ?? '' : ''}</span>
          <span className="line-clamp-2 text-muted-foreground">{quoted ? summarize(quoted, t) : 'Mensaje no disponible'}</span>
        </button>
      )}
      {editing && <form onSubmit={(e) => { e.preventDefault(); if (!draft.trim()) return; onEdit(draft); setEditing(false); }} className="my-2 flex w-full max-w-xl flex-col gap-2 rounded-xl border border-primary/40 bg-card p-3" data-testid={`edit-message-${m.id}`}>
        <textarea autoFocus maxLength={10000} value={draft} onChange={e => setDraft(e.target.value)} className="min-h-20 w-full resize-none rounded-lg border border-input bg-background p-2 text-sm" aria-label={t('Editar mensaje')} />
        <div className="flex justify-end gap-2"><button type="button" onClick={() => setEditing(false)} className="rounded-lg bg-secondary px-3 py-2 text-xs">{t('Cancelar')}</button><button type="submit" disabled={!draft.trim()} className="rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground disabled:opacity-50">{t('Guardar cambios')}</button></div>
      </form>}
      {tweakOpen && <div className="my-2 w-full max-w-xl space-y-2 rounded-xl border border-primary/40 bg-card p-3" data-testid={`tweak-message-${m.id}`}>
        <label className="block text-xs font-semibold">{t('Instrucciones para la IA')}</label>
        <textarea maxLength={1200} value={tweakInstruction} onChange={e => setTweakInstruction(e.target.value)} placeholder={t('¿Qué querés cambiar de esta respuesta?')} className="min-h-20 w-full resize-none rounded-lg border border-input bg-background p-2 text-sm" />
        {tweakBusy && <p role="status" className="text-xs text-muted-foreground">{t('Generando ajuste…')}</p>}
        {tweakError && <p role="alert" className="text-xs text-destructive">{t('No se pudo generar el ajuste. Intentá nuevamente.')}</p>}
        {tweakPreview && <div className="rounded-xl bg-secondary p-3"><p className="mb-1 text-xs font-semibold">{t('Vista previa')}</p><p className="whitespace-pre-wrap text-sm"><SocialText text={tweakPreview} /></p></div>}
        <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => { setTweakOpen(false); setTweakPreview(''); }} className="rounded-lg bg-secondary px-3 py-2 text-xs">{t('Cancelar')}</button><button type="button" disabled={tweakBusy || !tweakInstruction.trim()} onClick={() => void generateTweak()} className="rounded-lg bg-secondary px-3 py-2 text-xs disabled:opacity-50">{t(tweakPreview ? 'Regenerar ajuste' : 'Generar ajuste')}</button>{tweakPreview && <button type="button" onClick={() => { if (onApplyTweak(tweakOriginal, tweakPreview)) { setTweakOpen(false); setTweakPreview(''); } }} className="rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground">{t('Aplicar ajuste')}</button>}</div>
      </div>}
      {m.musicTrackId && <div className="mb-2 rounded-xl border border-border bg-card p-3 text-foreground">
        <p className="mb-2 text-xs font-semibold">🎵 {m.musicTitle || 'ECHO Music'}</p>
        <SharedMusicPlayer trackId={m.musicTrackId} />
        <MusicDmSaveButton trackId={m.musicTrackId} characterId={meId} />
      </div>}
      <div className={cn('flex w-full min-w-0 max-w-full flex-col gap-0.5', mine ? 'items-end' : 'items-start')}>
        {visibleText && (
          <p
            className={cn(
              'min-w-0 max-w-[86%] whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-3.5 py-3 text-[15px] leading-[1.55]', layout==='narrative'?'rounded-lg border-l-2 border-primary/60 bg-card/90 italic leading-relaxed backdrop-blur-md':'rounded-[22px]',
              mine ? 'echo-chat-own rounded-br-md text-foreground' : 'echo-chat-peer rounded-bl-md text-white',
            )}
          >
            <SocialText text={cleanVisibleText} />
          </p>
        )}
        <span className="echo-chat-legacy-actions hidden max-w-full shrink-0 flex-wrap gap-0.5">
          {canListen && <button type="button" disabled={listening} onClick={onListen} aria-label={t(listening ? "Generando voz" : "Escuchar mensaje")} title={t("Escuchar con la voz elegida")} className="tap grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary disabled:opacity-50" data-testid={`button-listen-${m.id}`}><Headphones className="h-4 w-4" /></button>}
          {!mine && !!cleanVisibleText && <button type="button" onClick={() => { void navigator.clipboard.writeText(cleanVisibleText).then(() => setCopied(true)).catch(() => setCopied(false)); }} aria-label={copied ? 'Copiado' : 'Copiar respuesta'} title={copied ? 'Copiado' : 'Copiar respuesta'} className="tap grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary" data-testid={`button-copy-${m.id}`}>{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</button>}
          <button type="button" onClick={onCreateScene} aria-label={t("Crear escena desde aquí")} title={t("Crear escena desde aquí")} className="tap grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary" data-testid={`button-scene-${m.id}`}><Clapperboard className="h-4 w-4" /></button>
          <button type="button" onClick={onReply} aria-label={t("Responder")} title={t("Responder")} className="tap grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary" data-testid={`button-reply-${m.id}`}><CornerUpLeft className="h-4 w-4" /></button>
          <button type="button" onClick={onToggleReacting} aria-label={t("Reaccionar")} title={t("Reaccionar")} aria-expanded={reacting} className="tap grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary" data-testid={`button-react-${m.id}`}><Smile className="h-4 w-4" /></button>
          <button type="button" onClick={onSave} aria-label={t(m.savedByIds?.includes(meId) ? 'Quitar de favoritos' : 'Guardar en favoritos')} title={t(m.savedByIds?.includes(meId) ? 'Quitar de favoritos' : 'Guardar en favoritos')} className="tap grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary" data-testid={`button-save-${m.id}`}><Bookmark className={cn('h-4 w-4', m.savedByIds?.includes(meId) && 'fill-primary text-primary')} /></button>
          {!mine && m.origin !== 'user' && <button type="button" onClick={() => { setTweakOpen(v => !v); setTweakPreview(''); }} aria-label={t('Ajustar con IA')} title={t('Ajustar con IA')} className="tap grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary" data-testid={`button-tweak-${m.id}`}><Sparkles className="h-4 w-4" /></button>}
          {mine && <button type="button" onClick={() => { setDraft(m.text); setEditing(true); }} aria-label={t('Editar mensaje')} title={t('Editar mensaje')} className="tap grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary" data-testid={`button-edit-${m.id}`}><Pencil className="h-4 w-4" /></button>}
          <button type="button" onClick={onToggleHiding} aria-label={t("Eliminar para mí")} title={t("Eliminar para mí")} aria-expanded={hiding} className="tap grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-secondary" data-testid={`button-hide-${m.id}`}><Trash2 className="h-4 w-4" /></button>
        </span>
      </div>
      {m.attachments?.length ? (
        <div className={cn('mt-1 flex flex-col gap-1.5', mine ? 'items-end' : 'items-start')}>
          {m.attachments.map(a => <AttachmentView key={a.id} a={a} mine={mine} messageId={m.id} />)}
        </div>
      ) : null}
      {menuOpen && (
        <ChatContext text={cleanVisibleText} mine={mine} onClose={()=>setMenuOpen(false)}><div data-testid={`menu-message-${m.id}`} className="contents">
          {!!cleanVisibleText && <button type="button" onClick={()=>{void navigator.clipboard.writeText(cleanVisibleText).then(()=>{setCopied(true);setMenuOpen(false);}).catch(()=>setCopied(false));}} className="rounded-xl bg-secondary px-3 py-2 text-xs">{copied?"Copiado":"Copiar"}</button>}
          {canListen && <button type="button" disabled={listening} onClick={() => { setMenuOpen(false); onListen(); }} className="rounded-xl bg-secondary px-3 py-2 text-xs">{t("Escuchar con su voz")}</button>}
          {!mine && <button type="button" onClick={() => { setMenuOpen(false); onRequestVoice(); }} className="rounded-xl bg-secondary px-3 py-2 text-xs">{t("Pedir respuesta en audio")}</button>}
          <button type="button" onClick={() => { setMenuOpen(false); onReply(); }} className="rounded-xl bg-secondary px-3 py-2 text-xs">{t("Responder")}</button>
          <button type="button" onClick={() => { setMenuOpen(false); onCreateScene(); }} className="rounded-xl bg-secondary px-3 py-2 text-xs" data-testid={`create-scene-from-${m.id}`}>{t("Crear escena desde aquí")}</button>
          <button type="button" onClick={() => { setMenuOpen(false); onToggleReacting(); }} className="rounded-xl bg-secondary px-3 py-2 text-xs">{t("Reaccionar")}</button>
          {onRewind&&<button type="button" onClick={()=>{setMenuOpen(false);onRewind();}} className="rounded-xl px-3 py-2 text-xs text-destructive">Rewind</button>}
          <button type="button" onClick={() => { setMenuOpen(false); onSave(); }} className="rounded-xl bg-secondary px-3 py-2 text-xs">{t(m.savedByIds?.includes(meId) ? 'Quitar de favoritos' : 'Guardar en favoritos')}</button>
          {!mine && m.origin !== 'user' && <button type="button" onClick={() => { setMenuOpen(false); setTweakOpen(true); }} className="rounded-xl bg-secondary px-3 py-2 text-xs">{t('Ajustar con IA')}</button>}
          {mine && <button type="button" onClick={() => { setMenuOpen(false); setDraft(m.text); setEditing(true); }} className="rounded-xl bg-secondary px-3 py-2 text-xs">{t('Editar mensaje')}</button>}
          <button type="button" onClick={()=>{setMenuOpen(false);onToggleHiding();}} className="rounded-xl px-3 py-2 text-xs text-destructive">{t("Eliminar para mí")}</button>
          <button type="button" onClick={() => setMenuOpen(false)} className="rounded-xl px-3 py-2 text-xs">{t("Cerrar")}</button>
        </div></ChatContext>
      )}
      {transcript && (
        <details className={cn('mt-1 max-w-[min(20rem,85vw)] rounded-xl border border-border/60 px-3 py-2 text-xs', mine ? 'bg-primary/5' : 'bg-secondary/50')}
          data-testid={`audio-transcript-${m.id}`}>
          <summary className="cursor-pointer font-medium text-muted-foreground">{t("Ver transcripción del audio")}</summary>
          <p className="mt-2 whitespace-pre-wrap break-words leading-relaxed">{transcript}</p>
        </details>
      )}
      {hiding && (
        <div role="alertdialog" aria-label={t("Eliminar mensaje para mí")} className="mt-1 flex items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2 text-xs shadow-sm" data-testid={`confirm-hide-${m.id}`}>
          <span className="text-muted-foreground">{t("Se oculta solo para ti; la otra cuenta lo sigue viendo.")}</span>
          <button type="button" onClick={onToggleHiding} className="h-9 rounded-full bg-secondary px-3 font-semibold" data-testid={`button-hide-cancel-${m.id}`}>{t("Cancelar")}</button>
          <button type="button" onClick={onHide} className="h-9 rounded-full bg-destructive px-3 font-semibold text-destructive-foreground" data-testid={`button-hide-confirm-${m.id}`}>{t("Eliminar")}</button>
        </div>
      )}
      {reacting && (
        <div role="menu" className="mt-1 flex gap-0.5 rounded-full border border-border bg-card px-1.5 py-1 shadow-sm" data-testid={`menu-reactions-${m.id}`}>
          {REACTIONS.map((r, i) => (
            <button key={r} type="button" onClick={() => onReact(r)} className={cn('tap grid h-9 w-9 place-items-center rounded-full text-lg', mineReaction === r && 'bg-primary/20')} data-testid={`button-reaction-${m.id}-${i}`}>{r}</button>
          ))}
        </div>
      )}
      {reactions.length > 0 && (
        <div className="-mt-1 flex gap-1" data-testid={`reactions-${m.id}`}>
          {reactions.map(r => (
            <button key={r.id} type="button" onClick={() => r.actorId === meId && onReact(r.value)} disabled={r.actorId !== meId}
              title={names[r.actorId]} className={cn('rounded-full border border-border bg-card px-1.5 text-sm leading-6', r.actorId === meId && 'border-primary/50')}
              data-testid={`reaction-${m.id}-${r.actorId}`}>{r.value}</button>
          ))}
        </div>
      )}
      <div className={cn('echo-dm-meta flex min-w-0 max-w-[86%] items-center gap-2 px-1 text-[10px] text-muted-foreground',mine?'self-end':'self-start')}>
        {mine&&<span className="min-w-0 truncate">{names[meId]}</span>}
        <time className="shrink-0" title={new Date(m.createdAt).toLocaleString()}>{new Date(m.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}{m.editedAt ? ` · ${t('Editado')}` : ''}</time>
        {mine&&<span className={cn('flex shrink-0 items-center gap-0.5',m.readBy.includes(otherId)&&'text-primary')} data-testid={`status-read-${m.id}`}><CheckCheck size={14}/>{t(m.readBy.includes(otherId)?'Visto':'Enviado')}</span>}
        <button type="button" aria-label={t("Reaccionar")} onClick={onToggleReacting} className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-secondary"><Heart size={15} strokeWidth={1.5}/></button>
        <button type="button" onClick={()=>setMenuOpen(v=>!v)} aria-label={t("Opciones del mensaje")} aria-expanded={menuOpen} className="echo-chat-more grid size-7 shrink-0 place-items-center rounded-full" data-testid={`button-message-menu-${m.id}`}><MoreHorizontal size={16}/></button>
        {!mine&&<span className="min-w-0 truncate">{names[otherId]}</span>}
      </div>
    </li>
  );
}

function MusicDmSaveButton({ trackId, characterId }: { trackId: string; characterId: string }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  return <div className="mt-2">
    <button type="button" disabled={busy} className="rounded-lg bg-secondary px-3 py-2 text-xs font-semibold"
      onClick={async () => {
        setBusy(true); setStatus('');
        try {
          await customFetch('/api/music/library/save-to-character', {
            method: 'POST', responseType: 'json', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ trackId, characterId }),
          });
          setStatus('Guardada en tu biblioteca.');
        } catch { setStatus('No se pudo guardar esta canción.'); }
        finally { setBusy(false); }
      }}>Guardar en mi biblioteca</button>
    {status && <p role="status" className="mt-1 text-xs">{status}</p>}
  </div>;
}
