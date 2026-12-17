import MemeMaker from '@/components/echo/meme-maker';
import { usePostComposeText } from '@/lib/post-compose-translations';
import { useLanguage } from '@/lib/i18n';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useUser } from '@clerk/react';
import { Link, useLocation, useSearch } from 'wouter';
import { ChevronDown, ChevronLeft, ChevronRight, ImagePlus, MapPin, Music2, Plus, RefreshCw, Sparkles, Tag, Users, Settings2, X } from 'lucide-react';
import { AccountMultiPicker } from '@/components/echo/account-multi-picker';
import { MusicSelectorPreview } from '@/components/echo/music-selector-preview';
import { FormattingToolbar } from '@/components/echo/formatting-toolbar';
import { MentionSuggestions } from '@/components/echo/mention-suggestions';
import { MAX_POST_MEDIA, validatePostMedia } from '@/domain/post-media';
import type { PostMedia } from '@/domain/types';
import { useSocial } from '@/store/social-store';
import { TopBar, useBack } from '@/components/echo/top-bar';
import { CharacterAvatar } from '@/components/echo/avatar';
import { Switch } from '@/components/ui/switch';
import { compressImage, useMediaResolver, uploadPrivateFile, uploadPrivateImage, uploadPublicationImage } from '@/lib/media';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { customFetch } from '@workspace/api-client-react';
import { getActiveUniverseId } from '@/store/persistence';

type Mode = 'post' | 'story';
function ComposeDisclosure({label,icon,summary,children}:{label:string;icon:ReactNode;summary?:string;children:ReactNode}){
  return <details className="echo-compose-disclosure"><summary><span className="echo-compose-symbol">{icon}</span><span className="min-w-0 flex-1">{label}</span>{summary && <span className="max-w-[35%] truncate text-xs text-muted-foreground">{summary}</span>}<ChevronDown size={16} className="echo-compose-chevron shrink-0"/></summary><div className="echo-compose-content">{children}</div></details>;
}

export default function CreatePage() {
  const t = usePostComposeText();
  const language = useLanguage();
  const extraLabels: Record<string, string[]> = {
    es: ['Invitar colaboradores', 'La publicación aparecerá en sus perfiles cuando acepten.', 'Agregar encuesta', 'Pregunta', 'Opción', 'Agregar opción', 'Quitar opción', 'Completá la pregunta y al menos dos opciones.'],
    en: ['Invite collaborators', 'The post will appear on their profiles after they accept.', 'Add poll', 'Question', 'Option', 'Add option', 'Remove option', 'Enter a question and at least two options.'],
    pt: ['Convidar colaboradores', 'A publicação aparecerá nos perfis após aceitarem.', 'Adicionar enquete', 'Pergunta', 'Opção', 'Adicionar opção', 'Remover opção', 'Preencha a pergunta e pelo menos duas opções.'],
    fr: ['Inviter des collaborateurs', 'La publication apparaîtra sur leur profil après acceptation.', 'Ajouter un sondage', 'Question', 'Option', 'Ajouter une option', 'Retirer une option', 'Saisissez une question et au moins deux options.'],
    de: ['Mitwirkende einladen', 'Der Beitrag erscheint nach der Annahme auf ihren Profilen.', 'Umfrage hinzufügen', 'Frage', 'Option', 'Option hinzufügen', 'Option entfernen', 'Gib eine Frage und mindestens zwei Optionen ein.'],
    it: ['Invita collaboratori', 'Il post apparirà sui loro profili dopo che avranno accettato.', 'Aggiungi sondaggio', 'Domanda', 'Opzione', 'Aggiungi opzione', 'Rimuovi opzione', 'Inserisci una domanda e almeno due opzioni.'],
    ko: ['공동 작업자 초대', '수락하면 해당 프로필에도 게시물이 표시됩니다.', '투표 추가', '질문', '선택지', '선택지 추가', '선택지 삭제', '질문과 두 개 이상의 선택지를 입력하세요.'],
    ja: ['共同投稿者を招待', '承認後に相手のプロフィールにも表示されます。', 'アンケートを追加', '質問', '選択肢', '選択肢を追加', '選択肢を削除', '質問と2つ以上の選択肢を入力してください。'],
    zh: ['邀请共同创作者', '接受邀请后帖子将显示在他们的主页上。', '添加投票', '问题', '选项', '添加选项', '删除选项', '请输入问题和至少两个选项。'],
  };
  const extra = (index: number) => (extraLabels[language] ?? extraLabels.en)[index];
  const resolveMedia = useMediaResolver();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const initialMode: Mode = params.get('mode') === 'story' ? 'story' : 'post';
  const galleryPhotoId = params.get('galleryPhoto');
  const galleryCharacterId = params.get('galleryCharacter');
  const { me, state, actions, universeId } = useSocial();
  const galleryIdentityMismatch = !!galleryPhotoId && (galleryCharacterId !== me.id || params.get('galleryUniverse') !== universeId);
  const imageCoStarOptions = (state.characters ?? []).filter(c => !c.archived && c.id !== me.id);
  const { user } = useUser();
  const [, navigate] = useLocation();
  const back = useBack();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [mediaSource, setMediaSource] = useState<'upload' | 'ai'>('upload');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiCoStars, setAiCoStars] = useState<string[]>([]);
  const [aiReferenceChoices, setAiReferenceChoices] = useState<Record<string, string>>({});
  const [aiPreview, setAiPreview] = useState(false);
  const [aiPrepared, setAiPrepared] = useState<{ preparedPrompt: string; referenceCount: number; style: string } | null>(null);
  const [aiPreparing, setAiPreparing] = useState(false);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [echoImageMode, setEchoImageMode] = useState<'preview' | 'studio'>('preview');
  const [echoImageProgress, setEchoImageProgress] = useState<{stage:string;step?:number;total?:number} | null>(null);
  const [aiTransferAcknowledged, setAiTransferAcknowledged] = useState(false);
  const [aiGeneratedPath, setAiGeneratedPath] = useState<string | null>(null);
  const [aiEditSource, setAiEditSource] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<{ enabled: boolean; reason: string; provider?: string; prerequisites?: { falKeyConfigured: boolean; privateStorageConfigured: boolean; providerValidated: boolean; budgetActivated: boolean } } | null>(null);
  const [items, setItems] = useState<PostMedia[]>([]);
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [alsoStory, setAlsoStory] = useState(false);
  const [closeFriendsOnly, setCloseFriendsOnly] = useState(false);
  const [tagged, setTagged] = useState<string[]>([]);
  const [collaborators, setCollaborators] = useState<string[]>([]);
  const [pollEnabled, setPollEnabled] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollDuration, setPollDuration] = useState('24');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [mentioned, setMentioned] = useState<string[]>([]);
  const [depicted, setDepicted] = useState<string[]>([]);
  const [commentsEnabled, setCommentsEnabled] = useState(true);
  const [musicTitle, setMusicTitle] = useState('');
  const [musicArtist, setMusicArtist] = useState('');
  const [selectedMusicTrack, setSelectedMusicTrack] = useState<{ id: string; title: string; characterId: string; durationSeconds: number; startSeconds: number; clipSeconds: 15 | 30 } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [loadedGalleryPhoto, setLoadedGalleryPhoto] = useState<string>();
  const galleryLoading = !!galleryPhotoId && loadedGalleryPhoto !== galleryPhotoId && !galleryIdentityMismatch && !error;
  useEffect(() => {
    if (!galleryPhotoId || galleryIdentityMismatch || loadedGalleryPhoto === galleryPhotoId) return;
    let active = true;
    const query = new URLSearchParams({ universeId, characterId: me.id });
    void customFetch<{ photos: Array<{ id: string; mediaRef: string }> }>(`/api/character-gallery?${query}`, { responseType: 'json' })
      .then(result => {
        if (!active) return;
        const photo = result.photos.find(item => item.id === galleryPhotoId);
        if (!photo?.mediaRef) throw new Error('PHOTO_NOT_FOUND');
        setItems([{ id: photo.id, type: 'image', url: photo.mediaRef }]);
        setLoadedGalleryPhoto(galleryPhotoId);
      })
      .catch(() => {
        if (active) {
          setLoadedGalleryPhoto(galleryPhotoId);
          setError(language === 'es' ? 'La foto del Carrete no está disponible.' : 'The camera roll photo is unavailable.');
        }
      });
    return () => { active = false; };
  }, [galleryPhotoId, galleryIdentityMismatch, universeId, me.id, language, loadedGalleryPhoto]);
  const fileRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLTextAreaElement>(null);
  /** null = append, number = replace that index */
  const replaceAt = useRef<number | null>(null);
  const image = items[0]?.url ?? null;
  const previewUrl = image ? resolveMedia(image) : '';
  const [loadedPreviewUrl, setLoadedPreviewUrl] = useState<string | null>(null);
  const previewLoaded = Boolean(previewUrl && loadedPreviewUrl === previewUrl);
  const firstIsVideo = items[0]?.type === 'video';
  const tooManyForStory = mode === 'story' && items.length > 1;
  const musicPartial = mode === 'story' && !selectedMusicTrack && !!musicTitle.trim() !== !!musicArtist.trim();
  const musicClip = selectedMusicTrack ? { trackId: selectedMusicTrack.id, title: selectedMusicTrack.title, startSeconds: selectedMusicTrack.startSeconds, clipSeconds: selectedMusicTrack.clipSeconds } : undefined;

  const pick = (replace: number | null) => {
    if (busy) return;
    replaceAt.current = replace;
    if (fileRef.current) {
      fileRef.current.multiple = replace === null && mode === 'post';
      fileRef.current.click();
    }
  };

  const onFiles = async (list: FileList | File[] | null) => {
    const files = list ? Array.from(list) : [];
    if (fileRef.current) fileRef.current.value = '';
    if (!files.length || busy) return;
    const replace = replaceAt.current;
    setError(null);
    if (replace === null) {
      const limit = mode === 'story' ? 1 - items.length : MAX_POST_MEDIA - items.length;
      if (mode === 'story' && items.length) {
        // story: single photo, picking again replaces
      } else if (files.length > limit) {
        setError(`${t('Máximo')} ${MAX_POST_MEDIA} ${t('fotos. Te quedan')} ${Math.max(0, limit)}; ${t('elegiste')} ${files.length}. ${t('Elegí menos.')}`);
        return;
      }
    }
    setBusy(true);
    const failures: string[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        setProgress(files.length > 1 ? `${t('Subiendo')} ${i + 1} ${t('de')} ${files.length}…` : t('Subiendo de forma privada…'));
        try {
          const mid = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
          let item: PostMedia;
          if (files[i].type.startsWith('video/')) {
            const att = await uploadPrivateFile(files[i]);
            item = { id: mid, type: 'video', url: att.url, ...(att.mimeType ? { mimeType: att.mimeType } : {}) };
          } else if (files[i].type.toLowerCase() === 'image/gif') {
            item = { id: mid, type: 'image', url: await uploadPublicationImage(files[i]), mimeType: 'image/gif' };
          } else {
            const compressed = await compressImage(files[i], mode === 'story' ? 1280 : 1440);
            item = { id: mid, type: 'image', url: await uploadPrivateImage(compressed) };
          }
          setItems((cur) => {
            if (replace !== null && cur[replace]) return cur.map((c, j) => (j === replace ? item : c));
            if (mode === 'story') return [item];
            return cur.length >= MAX_POST_MEDIA ? cur : [...cur, item];
          });
        } catch (e) {
          failures.push(`${files[i].name || `${t('Foto')} ${i + 1}`}: ${(e as Error).message}`);
        }
      }
      if (failures.length) setError(`${t('No se pudieron subir')} ${failures.length} ${t('foto(s). Las demás se conservaron.')} ${failures.join(' ')}`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const checkAiStatus = async () => {
    try {
      const status = await customFetch<{ enabled: boolean; reason: string; provider?: string; prerequisites?: { falKeyConfigured: boolean; privateStorageConfigured: boolean; providerValidated: boolean; budgetActivated: boolean } }>('/api/ai-engine/images/status', { responseType: 'json' });
      setAiStatus(status);
    } catch {
      setAiStatus(null);
    }
  };

  useEffect(() => {
    if (mediaSource !== 'ai') return;
    let active = true;
    void customFetch<{ enabled: boolean; reason: string; provider?: string; prerequisites?: { falKeyConfigured: boolean; privateStorageConfigured: boolean; providerValidated: boolean; budgetActivated: boolean } }>('/api/ai-engine/images/status', { responseType: 'json' })
      .then((status) => { if (active) setAiStatus(status); })
      .catch(() => { if (active) setAiStatus(null); });
    return () => { active = false; };
  }, [mediaSource]);

  const prepareAi = async () => {
    if (!aiPrompt.trim() || aiPreparing) return;
    setAiPreparing(true);
    setAiPrepared(null);
    setError(null);
    try {
      const result = await customFetch<{ preparedPrompt: string; referenceCount?: number; style: string; generationEnabled: boolean }>(aiEditSource ? '/api/ai-engine/images/prepare-edit' : '/api/ai-engine/images/prepare', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ universeId: getActiveUniverseId(user?.id ?? ''), characterId: me.id, prompt: aiPrompt.trim(), ...(!aiEditSource && aiCoStars.length ? { selectedCharacterIds: aiCoStars } : {}), ...(!aiEditSource && Object.keys(aiReferenceChoices).length ? { selectedReferencePaths: aiReferenceChoices } : {}), ...(aiEditSource ? { sourceObjectPath: aiEditSource } : {}) }), responseType: 'json',
      });
      if (result.generationEnabled) throw new Error(t('La preparación no debe generar imágenes.'));
      setAiPrepared({ preparedPrompt: result.preparedPrompt, referenceCount: result.referenceCount ?? (aiEditSource ? 1 : 0), style: result.style });
      setAiPreview(true);
      void checkAiStatus();
    } catch (err) { setError((err as Error).message || t('No se pudo preparar la imagen.')); }
    finally { setAiPreparing(false); }
  };

  const generateAi = async () => {
    if (!aiPrepared || !aiStatus?.enabled || !aiTransferAcknowledged || aiGenerating || !aiPrompt.trim()) return;
    setAiGenerating(true);
    setEchoImageProgress({stage:'preparing'});
    setAiGeneratedPath(null);
    setError(null);
    try {
      let result = await customFetch<{ objectPath?: string; status?: string; jobId?: string; progress?: {stage:string;step?:number;total?:number};error?: string }>('/api/ai-engine/images/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ universeId: getActiveUniverseId(user?.id ?? ''), characterId: me.id, prompt: aiPrompt.trim(), ...(!aiEditSource && aiCoStars.length ? { selectedCharacterIds: aiCoStars } : {}), ...(!aiEditSource && Object.keys(aiReferenceChoices).length ? { selectedReferencePaths: aiReferenceChoices } : {}), imageTransferAcknowledgement: aiStatus.provider === 'runpod' ? 'runpod-transfer-preview-v1' : 'image-transfer-preview-v1', ...(aiStatus.provider === 'runpod' ? {echoImageMode} : {}), ...(aiEditSource ? { sourceObjectPath: aiEditSource } : {}) }), responseType: 'json',
      });
      if (result.status === 'pending' && result.jobId) {
        const jobId = result.jobId;
        const deadline = Date.now() + 420_000;
        while (result.status === 'pending' && Date.now() < deadline) {
          if (result.progress) setEchoImageProgress(result.progress);
          await new Promise(resolve => setTimeout(resolve, 2500));
          result = await customFetch<typeof result>('/api/ai-engine/images/jobs/' + encodeURIComponent(jobId), {responseType:'json'});
        }
        if (result.status !== 'generated') throw Error(t('La generación no terminó. No se reenvió automáticamente.'));
      }
      if (!result.objectPath || !/^\/objects\/(?:uploads|r2)\/[0-9a-f-]{36}$/i.test(result.objectPath)) throw Error(t('El generador devolvió una imagen inválida.'));
      setAiGeneratedPath(result.objectPath);
    } catch (err) { setError((err as Error).message || t('No se pudo generar la imagen.')); }
    finally { setAiGenerating(false); setEchoImageProgress(null); void checkAiStatus(); }
  };

  const acceptAi = () => {
    if (!aiGeneratedPath) return;
    const media: PostMedia = { id: `ai_${Date.now().toString(36)}`, type: 'image', url: aiGeneratedPath };
    setItems([media]);
    if (!aiEditSource) setDepicted([me.id,...aiCoStars]);
    setMediaSource('upload');
    setAiGeneratedPath(null);
    setError(null);
  };

  const move = (i: number, d: -1 | 1) =>
    setItems((cur) => {
      const j = i + d;
      if (j < 0 || j >= cur.length) return cur;
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const remove = (i: number) => setItems((cur) => cur.filter((_, j) => j !== i));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || galleryLoading || galleryIdentityMismatch) return;
    if (caption.length > (mode === "story" ? 600 : 5000)) { setError(language === "es" ? "Acortá el texto antes de publicar." : "Shorten the caption before publishing."); return; }
    if (mediaSource === 'ai') { setError(t("La generación IA está en modo preparación. Cambiá a Subir foto o video para publicar.")); return; }
    if (!image) {
      setError(t('Elige una foto para continuar.'));
      return;
    }
    try {
      if (mode === 'story') {
        if (tooManyForStory) {
          setError(t("Las historias admiten un solo archivo. Quitá archivos hasta dejar uno."));
          return;
        }
        if (musicPartial) { setError(t("Completá título y artista de la música, o dejá ambos vacíos.")); return; }
        if (!musicClip && musicTitle.trim()) {
          setError('La canción figura solo como título y artista. Elegí un fragmento reproducible de ECHO Music antes de publicar la historia.');
          return;
        }
        actions.createStory({ image, caption, closeFriendsOnly, mediaMimeType: items[0]?.mimeType, ...(musicClip ? { musicClip } : {}), ...(mentioned.length ? { mentionedAccountIds: mentioned } : {}), ...(depicted.length ? { depictedCharacterIds: depicted } : {}),
          ...(musicTitle.trim() ? { music: { title: musicTitle.trim().slice(0, 160), artist: musicArtist.trim().slice(0, 160) } } : {}) });
        toast({ title: t('Historia publicada'), description: `${t('Como')} ${me.name}` });
        navigate('/');
        return;
      }
      validatePostMedia(items);
      if (pollEnabled && (!pollQuestion.trim() || pollOptions.filter(v => v.trim()).length < 2 || pollOptions.some(v => !v.trim()))) {
        setError(extra(7)); return;
      }
      const poll = pollEnabled ? { question: pollQuestion.trim().slice(0, 200), options: pollOptions.map((text, i) => ({ id: `option_${i}`, text: text.trim().slice(0, 100) })), votes: {} as Record<string, string>, closesAt: new Date(Date.now() + Number(pollDuration) * 60 * 60_000).toISOString() } : undefined;
      const id = actions.createPost({ image, media: items, caption, location, ...(tagged.length ? { taggedAccountIds: tagged } : {}), ...(depicted.length ? { depictedCharacterIds: depicted } : {}), ...(collaborators.length ? { collaborationInvites: collaborators } : {}), ...(poll ? { poll } : {}), commentsEnabled, ...(musicClip ? { musicClip } : {}) });
      const cover = items[0];
      if (alsoStory && cover) actions.createStory({ image: cover.url, mediaMimeType: cover.mimeType, caption: '', ...(items.length === 1 && depicted.length ? { depictedCharacterIds: depicted } : {}) });
      toast({ title: t('Publicado'), description: `${t('Como')} ${me.name}` });
      navigate(`/p/${id}`, { replace: true });
    } catch (err) {
      setError((err as Error).message || t('No se pudo publicar.'));
    }
  };

  return (
    <div className="echo-v2-compose">
      <TopBar title={t(mode === 'story' ? 'Nueva historia' : 'Nueva publicación')} onBack={back} />
      <form onSubmit={submit} className="echo-compose-form px-4 pb-6 pt-3">
        <div className="mb-3 grid grid-cols-2 rounded-2xl bg-secondary/50 p-1" role="tablist" aria-label={t("Tipo de contenido")}>
          {(['post', 'story'] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              disabled={busy}
              onClick={() => { setMode(m); setError(null); }}
              className={cn('h-11 rounded-xl text-sm font-semibold transition-colors', mode === m ? 'bg-secondary text-foreground' : 'text-muted-foreground')}
              data-testid={`tab-mode-${m}`}
            >
              {t(m === 'post' ? 'Publicación' : 'Historia')}
            </button>
          ))}
        </div>

        <div className="mb-3 flex items-center gap-3 rounded-2xl border border-border/60 p-3">
          <CharacterAvatar character={me} size={40} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{t("Publicando como")}</div>
            <div className="truncate text-sm font-semibold" data-testid="text-posting-as">{me.name} · @{me.handle}</div>
          </div>
          <Link href="/settings" className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-secondary px-4 text-xs font-semibold" data-testid="link-create-switch">
            <RefreshCw className="h-3.5 w-3.5" /> {t("Cambiar")}
          </Link>
        </div>

        {mode === 'story' && <div className="echo-compose-audience mb-3 rounded-2xl border border-border/60 p-3" data-testid="story-audience">
          <p className="text-sm font-semibold">{t("¿Quién puede ver esta historia?")}</p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={!closeFriendsOnly} onClick={() => setCloseFriendsOnly(false)} className={cn('min-h-9 rounded-full px-3 text-xs', !closeFriendsOnly ? 'bg-primary text-primary-foreground' : 'bg-secondary')} data-testid="button-story-audience-everyone">{t("Todos")}</button>
            <button type="button" aria-pressed={closeFriendsOnly} onClick={() => setCloseFriendsOnly(true)} className={cn('min-h-9 rounded-full px-3 text-xs', closeFriendsOnly ? 'bg-primary text-primary-foreground' : 'bg-secondary')} data-testid="button-story-audience-close-friends">★ {t("Mejores amigos")}</button>
          </div>
          {closeFriendsOnly && <p className="mt-2 text-xs text-muted-foreground">{state.closeFriends?.[me.id]?.length ?? 0} {t('mejores amigos seleccionados. Podés editarlos en Ajustes.')}</p>}
        </div>}
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-2xl bg-card p-1" role="tablist" aria-label={t("Origen de imagen")}>
          <button type="button" role="tab" aria-selected={mediaSource === 'upload'} onClick={() => setMediaSource('upload')}
            className={cn('flex h-11 items-center justify-center gap-2 rounded-xl text-xs font-semibold', mediaSource === 'upload' ? 'bg-secondary text-foreground' : 'text-muted-foreground')}
            data-testid="tab-media-upload"><ImagePlus className="h-4 w-4" /> {t("Subir foto o video")}</button>
          <button type="button" role="tab" aria-selected={mediaSource === 'ai'} onClick={() => setMediaSource('ai')}
            className={cn('flex h-11 items-center justify-center gap-2 rounded-xl text-xs font-semibold', mediaSource === 'ai' ? 'bg-secondary text-foreground' : 'text-muted-foreground')}
            data-testid="tab-media-ai"><Sparkles className="h-4 w-4" /> {t("Generar con IA")}</button>
        </div>
        {mediaSource === 'ai' && <section className="mb-5 rounded-2xl border border-border bg-card/60 p-4" data-testid="section-ai-image-compose">
          <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-primary" /> {t('Crear una imagen para')} {me.name}</div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{t("Describí la escena. Cuando conectemos el modelo, usará las referencias visuales del personaje y el estilo de Ajustes.")}</p>
          {aiEditSource && <div className="mt-3 rounded-xl border border-border p-3 text-xs" data-testid="ai-edit-source"><p className="font-semibold">{t("Modo edición · vista previa gratuita")}</p><img src={resolveMedia(aiEditSource)} alt={t("Imagen original para editar")} className="mt-2 max-h-44 w-full rounded-lg object-contain" /><button type="button" className="mt-2 underline" onClick={() => { setAiEditSource(null); setAiPrepared(null); setAiPreview(false); setAiTransferAcknowledged(false); }}>{t("Volver a imagen nueva")}</button></div>}
          {!aiEditSource && <div className="mt-3 space-y-2 rounded-xl border border-border bg-background/40 p-3">
            <p className="text-xs font-semibold">{t('Personajes que aparecen en la foto')}</p>
            <p className="text-xs text-muted-foreground">{t('El personaje activo aparece siempre. Elegí hasta tres personajes más; ECHO usará sus identidades visuales individuales.')}</p>
            <div className="flex flex-wrap gap-2">
              {imageCoStarOptions.map(character => {
                const chosen = aiCoStars.includes(character.id);
                return <button key={character.id} type="button" aria-pressed={chosen}
                  disabled={!chosen && aiCoStars.length >= 3}
                  onClick={() => { setAiCoStars(current => chosen ? current.filter(id => id !== character.id) : current.length < 3 ? [...current, character.id] : current); if (chosen) setAiReferenceChoices(previous => { const next = { ...previous }; delete next[character.id]; return next; }); setAiPrepared(null); setAiPreview(false); setAiGeneratedPath(null); setAiTransferAcknowledged(false); }}
                  className={cn('rounded-lg border px-3 py-2 text-xs disabled:opacity-40', chosen ? 'border-primary bg-primary/10 text-primary' : 'border-border')}>
                  {chosen ? '✓ ' : '+ '}{character.name}
                </button>;
              })}
            </div>
            <p className="text-xs text-muted-foreground">{1 + aiCoStars.length}/4 {t('personajes seleccionados')}</p>
            {[me, ...imageCoStarOptions.filter(character => aiCoStars.includes(character.id))].map(character => {
              const choices = [...new Set([character.avatar, ...(character.identity?.referenceImages ?? [])].filter((path): path is string => typeof path === 'string' && /^\/objects\/uploads\/[0-9a-f-]{36}$/i.test(path)))];
              if (!choices.length) return <p key={character.id} className="text-xs text-muted-foreground">{character.name}: {t('Sin referencias visuales guardadas')}</p>;
              return <label key={character.id} className="block text-xs text-muted-foreground">
                {character.name} · {t('Referencia principal')}
                <select className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-xs"
                  value={aiReferenceChoices[character.id] ?? ''} onChange={e => {
                    const value = e.target.value;
                    setAiReferenceChoices(previous => { const next = { ...previous }; if (value) next[character.id] = value; else delete next[character.id]; return next; });
                    setAiPrepared(null); setAiPreview(false); setAiGeneratedPath(null); setAiTransferAcknowledged(false);
                  }}>
                  <option value="">{t('Automática')}</option>
                  {choices.map((path, index) => <option key={path} value={path}>{index === 0 ? t('Foto de perfil') : `${t('Referencia')} ${index}`}</option>)}
                </select>
              </label>;
            })}

          </div>}
          <textarea aria-label={t("Descripción de imagen IA")} value={aiPrompt} onChange={e => { setAiPrompt(e.target.value.slice(0, 2000)); setAiPreview(false); setAiPrepared(null); setAiGeneratedPath(null); setAiTransferAcknowledged(false); }}
            rows={4} maxLength={2000} placeholder={`${t('Ej.:')} ${me.name} ${t('sacándose una selfie en el backstage después de un concierto, luz tenue, expresión espontánea.')}`}
            className="mt-3 min-h-28 w-full resize-none rounded-xl border border-input bg-background px-3 py-3 text-sm focus:border-primary/60 focus:outline-none"
            data-testid="input-ai-image-prompt" />
          <div className="mt-3 rounded-xl border border-border bg-background/40 p-3 text-xs">
            <div className="font-semibold">{t("Estilo:")} {t(({ natural: 'Realismo natural', phone: 'Cámara de celular', analog: 'Analógica / 35 mm', editorial: 'Editorial', cinematic: 'Cinematográfica' } as const)[state.imageStyle ?? 'natural'])}</div>
            <div className="mt-1 text-muted-foreground">{t("Referencia facial:")} {t(me.avatar ? 'foto de perfil' : 'sin foto')} · {t('Referencias adicionales:')} {me.identity?.referenceImages?.length ?? 0}/5</div>
            <div className="mt-1 text-muted-foreground">{t("Descripciones:")} {t(me.identity?.facialDescription ? 'rostro ✓' : 'rostro pendiente')} · {t(me.identity?.bodyDescription ? 'cuerpo ✓' : 'cuerpo pendiente')}</div>
            <Link href={`/characters/${me.id}/edit`} className="mt-2 inline-block text-primary underline">{t("Editar identidad visual")}</Link>
          </div>
          {aiStatus && <div className="mt-3 rounded-xl border border-border bg-background/40 p-3 text-xs" data-testid="ai-provider-status">
            <div className="font-semibold">{t(aiStatus.enabled ? 'Generador disponible' : 'Generador pendiente de activación')}</div>
            {!aiStatus.enabled && <p className="mt-1 text-muted-foreground">{t("La vista previa es gratuita. Todavía no se envían solicitudes pagas.")}</p>}
            {aiStatus.prerequisites && <p className="mt-1 text-muted-foreground">
              {t('Clave API:')} {aiStatus.prerequisites.falKeyConfigured ? t('configurada') : t('pendiente')} · {t('Almacenamiento:')} {aiStatus.prerequisites.privateStorageConfigured ? t('configurado') : t('pendiente')} · {t('Proveedor:')} {aiStatus.prerequisites.providerValidated ? t('validado') : t('pendiente')} · {t('Presupuesto:')} {aiStatus.prerequisites.budgetActivated ? t('habilitado') : t('bloqueado')}
            </p>}
          </div>}
          <button type="button" disabled={!aiPrompt.trim() || aiPreparing} onClick={() => void prepareAi()}
            className="mt-3 h-11 w-full rounded-xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-40"
            data-testid="button-ai-image-preview">{t(aiPreparing ? 'Preparando…' : 'Preparar vista previa · gratis')}</button>
          <label className="mt-3 flex items-start gap-3 rounded-xl border border-border bg-background/40 p-3 text-xs leading-relaxed" data-testid="label-ai-transfer-acknowledgement">
            <input type="checkbox" className="mt-0.5" checked={aiTransferAcknowledged} onChange={e => setAiTransferAcknowledged(e.target.checked)} data-testid="checkbox-ai-transfer-acknowledgement" />
            <span>{t(aiStatus?.provider === "runpod" ? "Autorizo enviar esta escena y hasta cuatro referencias privadas autorizadas al worker de Echo Image alojado en RunPod. No debo usar fotografías ajenas sin autorización ni datos sensibles. La GPU tiene un costo de procesamiento." : "Entiendo que, si activo una generación real, ECHO enviará mi descripción de la escena y hasta cuatro imágenes privadas de referencia del personaje a fal.ai para crear la imagen. No debo incluir fotografías ajenas sin autorización ni datos sensibles. Esta confirmación es específica de la prueba de imágenes, no reemplaza los documentos legales definitivos ni habilita por sí sola el servicio.")}</span>
          </label>
          {aiPreview && aiPrepared && <div className="mt-3 rounded-xl border border-primary/40 bg-primary/5 p-3" data-testid="ai-image-preview">
            <div className="text-sm font-semibold">{t("Vista previa de la solicitud")}</div>
            <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{aiPrepared.preparedPrompt}</p><p className="mt-2 text-xs text-muted-foreground">{t("Referencias privadas seleccionadas:")} {aiPrepared.referenceCount ?? (aiEditSource ? 1 : 0)} · Estilo: {aiPrepared.style}</p>
            {aiStatus?.provider === 'runpod' && <div className="mt-3 flex gap-2" aria-label="Echo Image">
              {(['preview','studio'] as const).map(mode => <button key={mode} type="button" disabled={aiGenerating} aria-pressed={echoImageMode === mode} onClick={() => setEchoImageMode(mode)} className={`flex-1 rounded-xl border p-2 text-xs ${echoImageMode === mode ? 'border-primary font-semibold' : 'border-border'}`}>{mode === 'preview' ? t('Rápida') : t('Studio')}</button>)}
            </div>}
            {aiGenerating && aiStatus?.provider === 'runpod' && echoImageProgress && <div className="my-3 rounded-xl border border-border p-3 text-xs" role="status" aria-live="polite">
              {t(({queued:'En cola / activando GPU',preparing:'Preparando referencias',loading:'Cargando modelo',generating:'Generando imagen',encoding:'Procesando imagen',saving:'Guardando en ECHO'} as Record<string,string>)[echoImageProgress.stage] ?? 'Generando imagen')}
              {typeof echoImageProgress.step === 'number' && !!echoImageProgress.total && <div className="mt-2"><progress className="w-full" max={echoImageProgress.total} value={echoImageProgress.step} />{echoImageProgress.step}/{echoImageProgress.total}</div>}
            </div>}
            {aiGeneratedPath ? <div className="mt-3 space-y-3" data-testid="ai-generated-result">
              <img src={resolveMedia(aiGeneratedPath)} alt={t("Imagen generada para revisar")} className="mx-auto max-h-80 w-full rounded-xl object-contain" />
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={acceptAi} className="h-11 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground" data-testid="button-ai-accept">{t("Aprobar y continuar")}</button>
                <button type="button" onClick={() => { setAiEditSource(aiGeneratedPath); setAiGeneratedPath(null); setAiPrepared(null); setAiPreview(false); setAiTransferAcknowledged(false); }} className="h-11 rounded-xl border border-border px-3 text-xs font-semibold" data-testid="button-ai-edit">{t("Editar esta imagen")}</button>
                <button type="button" onClick={() => { setAiGeneratedPath(null); setAiPrepared(null); setAiPreview(false); setAiTransferAcknowledged(false); }} className="h-11 rounded-xl border border-border px-3 text-xs font-semibold" data-testid="button-ai-regenerate">{t("Otra versión")}</button>
              </div>
            </div> : <div className="mt-3 space-y-2">
              <button type="button" disabled={!aiStatus?.enabled || !aiTransferAcknowledged || aiGenerating} onClick={() => void generateAi()}
                className="h-11 w-full rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-40" data-testid="button-ai-generate">
                {t(aiGenerating ? 'Generando…' : aiStatus?.enabled ? (aiEditSource ? 'Generar edición' : 'Generar imagen') : aiEditSource ? 'Edición pendiente de activación' : 'Generación pendiente de activación')}
              </button>
              <p className="text-xs text-muted-foreground">{t(aiStatus?.enabled ? 'Generar puede consumir créditos. Revisá el presupuesto antes de continuar.' : 'Todavía no se envían solicitudes pagas. Podés subir una foto desde la otra pestaña.')}</p>
            </div>}
          </div>}
        </section>}
        <MemeMaker key={universeId+":"+me.id} universeId={universeId} characterId={me.id} es={language==="es"} disabled={busy} onUse={file=>void onFiles([file])}/>
        <input ref={fileRef} type="file" accept="image/*,video/mp4,video/webm" multiple={mode === 'post'} className="hidden" disabled={busy} onChange={(e) => onFiles(e.target.files)} data-testid="input-file" />
        {mediaSource === 'upload' && (image ? (
          <div className="relative overflow-hidden rounded-[22px] bg-card py-0">
            {!previewLoaded && <div className="absolute inset-0 z-10 flex items-center justify-center bg-card" role="status" aria-label={t("Procesando vista previa")}><span className="text-sm text-muted-foreground">{t('Procesando…')}</span></div>}
            {firstIsVideo ? (
              <video src={previewUrl} onLoadedData={() => setLoadedPreviewUrl(previewUrl)} controls playsInline preload="metadata" className="mx-auto block h-[min(240px,34dvh)] w-full bg-black object-contain" data-testid="video-preview" />
            ) : (
              <img src={previewUrl} onLoad={() => setLoadedPreviewUrl(previewUrl)} alt={items.length > 1 ? `${t('Vista previa, elemento 1 de')} ${items.length}` : t('Vista previa')} className={cn('mx-auto block object-cover', mode === 'story' ? 'aspect-[9/16] h-[min(320px,42dvh)] rounded-[18px] object-contain' : 'max-h-[min(360px,48dvh)] w-full object-contain')} data-testid="img-preview" />
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => pick(0)}
              className="absolute bottom-3 right-3 z-20 h-11 rounded-full bg-[hsl(240_8%_3%/0.7)] px-4 text-xs font-semibold backdrop-blur disabled:opacity-50"
              data-testid="button-change-image"
            >
              {t(busy ? 'Procesando…' : 'Cambiar foto')}
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => pick(null)}
            className={cn('flex w-full flex-col items-center justify-center gap-3 rounded-[22px] border border-dashed border-[hsl(240_4%_24%)] bg-card/60 transition-colors hover:border-primary/50', 'h-[min(150px,25dvh)]')}
            data-testid="button-pick-image"
          >
            <span className="grid h-12 w-12 place-items-center rounded-full bg-accent text-accent-foreground">
              <ImagePlus className="h-6 w-6" strokeWidth={1.5} />
            </span>
            <span className="font-display text-lg font-light">{t(busy ? 'Procesando…' : mode === 'post' ? 'Elige fotos o videos' : 'Elige una foto')}</span>
            <span className="px-4 text-center text-xs text-muted-foreground">{busy ? progress ?? t('Subiendo de forma privada…') : mode === 'post' ? `${t('Fotos o videos, hasta')} ${MAX_POST_MEDIA}. ${t('Se guardan en privado.')}` : t('JPG, PNG o HEIC compatible. Se guardará en tu cuenta.')}</span>
          </button>
        ))}

        {mediaSource === 'upload' && items.length > 0 && (mode === 'post' || items.length > 1) && (
          <div className="mt-3">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span data-testid="text-media-count">{items.length}/{MAX_POST_MEDIA} · {t('fotos y videos MP4/WebM')}</span>
              {busy && <span aria-live="polite" data-testid="text-upload-progress">{progress}</span>}
            </div>
            <ol className="no-scrollbar flex gap-2 overflow-x-auto pb-1" aria-label={t("Orden de las fotos")}>
              {items.map((m, i) => (
                <li key={m.id} data-media-id={m.id} className="w-[132px] shrink-0 rounded-2xl border border-border bg-card p-1.5" data-testid={`item-media-${i}`}>
                  <div className="relative">
                    {m.type === 'video' ? (
                      <video src={resolveMedia(m.url)} muted playsInline preload="metadata" aria-label={`${t('Video')} ${i + 1} ${t('de')} ${items.length}`} className="aspect-[4/5] w-full rounded-xl bg-black object-cover" data-testid={`video-media-preview-${i}`} />
                    ) : (
                      <img src={resolveMedia(m.url)} alt={`${t('Foto')} ${i + 1} ${t('de')} ${items.length}`} className="aspect-[4/5] w-full rounded-xl object-cover" data-testid={`img-media-preview-${i}`} />
                    )}
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-[hsl(240_8%_3%/0.7)] px-2 py-0.5 text-[11px] font-semibold">{i + 1}</span>
                  </div>
                  <div className="mt-1 flex justify-between">
                    <button type="button" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`${t('Mover foto')} ${i + 1} ${t('a la izquierda')}`} className="grid h-11 w-11 place-items-center rounded-full hover:bg-secondary disabled:opacity-30" data-testid={`button-media-left-${i}`}><ChevronLeft className="h-4 w-4" /></button>
                    <button type="button" disabled={busy} onClick={() => remove(i)} aria-label={`${t('Quitar foto')} ${i + 1}`} className="grid h-11 w-11 place-items-center rounded-full text-destructive hover:bg-secondary disabled:opacity-30" data-testid={`button-media-remove-${i}`}><X className="h-4 w-4" /></button>
                    <button type="button" disabled={busy || i === items.length - 1} onClick={() => move(i, 1)} aria-label={`${t('Mover foto')} ${i + 1} ${t('a la derecha')}`} className="grid h-11 w-11 place-items-center rounded-full hover:bg-secondary disabled:opacity-30" data-testid={`button-media-right-${i}`}><ChevronRight className="h-4 w-4" /></button>
                  </div>
                </li>
              ))}
              {mode === 'post' && items.length < MAX_POST_MEDIA && (
                <li className="shrink-0">
                  <button type="button" disabled={busy} onClick={() => pick(null)} className="flex h-full min-h-[160px] w-[96px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[hsl(240_4%_24%)] text-xs text-muted-foreground hover:border-primary/50 disabled:opacity-40" data-testid="button-add-media">
                    <Plus className="h-5 w-5" /> Añadir
                  </button>
                </li>
              )}
            </ol>
            {tooManyForStory && (
              <p className="mt-2 text-xs text-primary" data-testid="text-story-too-many">{t("Las historias admiten una sola foto. Quitá fotos hasta dejar una o volvé a Publicación.")}</p>
            )}
          </div>
        )}

        <label className="mt-4 block">
          <span className="sr-only">{t("Pie de foto")}</span>
          <textarea
            ref={captionRef}
            maxLength={mode === "story" ? 600 : 5000}
            value={caption}
            onChange={(e) => setCaption(e.target.value.slice(0, mode === 'story' ? 600 : 5000))}
            rows={4}
            placeholder={t(mode === 'story' ? 'Texto sobre la historia (opcional)' : 'Escribe un pie de foto…')}
            className="min-h-[76px] w-full resize-none rounded-2xl border border-input bg-card px-4 py-3 text-[15px] leading-relaxed placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
            data-testid="input-caption"
          />
        </label>
        <div className="mt-1.5 flex items-center justify-between gap-2"><FormattingToolbar inputRef={captionRef} value={caption} onChange={setCaption} maxLength={mode === "story" ? 600 : 5000}/><span className="text-xs tabular-nums text-muted-foreground">{caption.length}/{mode === "story" ? 600 : 5000}</span></div>
        <MentionSuggestions text={caption} onPick={(t) => setCaption(t.slice(0, mode === 'story' ? 600 : 5000))} excludeId={me.id} className="mt-2" />

        {mode === 'story' && (
          <div className="mt-3 grid gap-3">
            <ComposeDisclosure label={t("Mencionar cuentas")} icon={<Tag size={18}/>} summary={mentioned.length?String(mentioned.length):undefined}><AccountMultiPicker value={mentioned} onChange={setMentioned} label={t("Mencionar cuentas")} excludeId={me.id} max={50} testId="picker-story-mentions" /></ComposeDisclosure>
            {universeId === '94a3f816-b207-4bb6-9e08-c3db955a82e8' && <div><AccountMultiPicker value={depicted} onChange={setDepicted} label="Quién aparece en la foto / Who is pictured" peopleOnly max={50} testId="picker-story-depicted" /><p className="mt-1 text-xs text-muted-foreground">Incluí tu personaje si aparece. No es lo mismo que mencionar o dar créditos.</p></div>}
            <ComposeDisclosure label="ECHO Music" icon={<Music2 size={18}/>} summary={selectedMusicTrack?.title || musicTitle}><MusicSelectorPreview title={musicTitle} artist={musicArtist} onTitleChange={setMusicTitle} onArtistChange={setMusicArtist} story selectedTrack={selectedMusicTrack} onTrackChange={setSelectedMusicTrack} /></ComposeDisclosure>
          </div>
        )}

        {mode === 'post' && <div className="mt-3"><ComposeDisclosure label="ECHO Music" icon={<Music2 size={18}/>} summary={selectedMusicTrack?.title || musicTitle}><MusicSelectorPreview title={musicTitle} artist={musicArtist} onTitleChange={setMusicTitle} onArtistChange={setMusicArtist} story={false} selectedTrack={selectedMusicTrack} onTrackChange={setSelectedMusicTrack} /></ComposeDisclosure></div>}

        {mode === 'post' && (
          <>
            <div className="mt-3"><ComposeDisclosure label={t("Añadir ubicación")} icon={<MapPin size={18}/>} summary={location}><label className="flex items-center gap-3 rounded-xl border border-input px-3">
              <MapPin className="h-4 w-4 text-muted-foreground" strokeWidth={1.6} />
              <input
                aria-label={t("Ubicación")}
                value={location}
                onChange={(e) => setLocation(e.target.value.slice(0, 80))}
                placeholder={t("Añadir ubicación")}
                className="h-12 min-w-0 flex-1 bg-transparent text-[15px] placeholder:text-muted-foreground focus:outline-none"
                data-testid="input-location"
              />
            </label></ComposeDisclosure></div>
            <div className="mt-3"><ComposeDisclosure label={t("Etiquetar cuentas")} icon={<Tag size={18}/>} summary={tagged.length?String(tagged.length):undefined}><AccountMultiPicker value={tagged} onChange={setTagged} label={t("Etiquetar cuentas")} excludeId={me.id} testId="picker-post-tags" /></ComposeDisclosure></div>
            {universeId === '94a3f816-b207-4bb6-9e08-c3db955a82e8' && <div className="mt-3"><AccountMultiPicker value={depicted} onChange={setDepicted} label="Quién aparece en la publicación / Who is pictured" peopleOnly max={50} testId="picker-post-depicted" /><p className="mt-1 text-xs text-muted-foreground">Personajes que aparecen en al menos una foto, no créditos de diseño o fotografía.</p></div>}
            <div className="mt-3"><ComposeDisclosure label={extra(0)} icon={<Users size={18}/>} summary={collaborators.length?String(collaborators.length):undefined}><AccountMultiPicker value={collaborators} onChange={setCollaborators} label={extra(0)} excludeId={me.id} max={10} testId="picker-post-collaborators" />
              <p className="mt-1 text-xs text-muted-foreground">{extra(1)}</p></ComposeDisclosure>
            </div>
            <div className="mt-3"><ComposeDisclosure label={language==="es"?"Opciones adicionales":"Additional options"} icon={<Settings2 size={18}/>} summary={pollEnabled?extra(2):undefined}><section className="rounded-2xl border border-border p-3">
              <label className="flex items-center justify-between gap-3 text-sm font-medium">{extra(2)}<Switch checked={pollEnabled} onCheckedChange={setPollEnabled} /></label>
              {pollEnabled && <div className="mt-3 grid gap-2">
                <input value={pollQuestion} onChange={e => setPollQuestion(e.target.value.slice(0, 200))} maxLength={200} placeholder={extra(3)} className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm" />
                {pollOptions.map((option, i) => <input key={i} value={option} onChange={e => setPollOptions(old => old.map((v, j) => i === j ? e.target.value.slice(0, 100) : v))} maxLength={100} placeholder={`${extra(4)} ${i + 1}`} className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm" />)}
                <select aria-label="Poll duration" value={pollDuration} onChange={e => setPollDuration(e.target.value)} className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm">
                  <option value="1">1 h</option><option value="6">6 h</option><option value="24">24 h</option><option value="72">72 h</option><option value="168">7 d</option>
                </select>
                <div className="flex gap-2">{pollOptions.length < 4 && <button type="button" onClick={() => setPollOptions(old => [...old, ''])} className="rounded-lg bg-secondary px-3 py-2 text-xs">{extra(5)}</button>}{pollOptions.length > 2 && <button type="button" onClick={() => setPollOptions(old => old.slice(0, -1))} className="rounded-lg bg-secondary px-3 py-2 text-xs">{extra(6)}</button>}</div>
              </div>}
            </section>
            <label className="mt-3 flex items-center justify-between rounded-2xl border border-border px-4 py-3">
              <span className="block text-sm font-medium">{t("Permitir comentarios")}</span>
              <Switch checked={commentsEnabled} onCheckedChange={setCommentsEnabled} data-testid="switch-comments-enabled" />
            </label>
            <label className="mt-3 flex items-center justify-between rounded-2xl border border-border px-4 py-3">
              <span>
                <span className="block text-sm font-medium">{t("Compartir también en tu historia")}</span>
                <span className="text-xs text-muted-foreground">{t('Aparecerá en el círculo de')} {me.name.split(' ')[0]}{items.length > 1 ? t(' · se usa solo el primer archivo') : ''}</span>
              </span>
              <Switch checked={alsoStory} onCheckedChange={setAlsoStory} data-testid="switch-also-story" />
            </label></ComposeDisclosure></div>
          </>
        )}

        {galleryLoading && <p role="status" className="mt-4 text-sm text-muted-foreground">{language === 'es' ? 'Cargando foto del Carrete…' : 'Loading camera roll photo…'}</p>}
        {galleryIdentityMismatch && <p role="alert" className="mt-4 text-sm text-destructive">{language === 'es' ? 'Volvé al Carrete y activá la cuenta que va a publicar.' : 'Return to the camera roll and switch to the account that will publish.'}</p>}
        {error && (
          <p role="alert" className="mt-4 rounded-2xl bg-destructive/15 px-4 py-3 text-sm text-destructive" data-testid="text-create-error">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={mediaSource === 'ai' || !image || busy || galleryLoading || galleryIdentityMismatch || tooManyForStory || musicPartial}
          className="tap mt-5 h-12 w-full rounded-[20px] bg-primary text-[15px] font-semibold text-primary-foreground disabled:opacity-40"
          data-testid="button-publish"
        >
          {t(mode === 'story' ? 'Publicar historia' : 'Publicar')}
        </button>
      </form>
    </div>
  );
}
