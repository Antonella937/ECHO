import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import { musicDetailsText } from '@/lib/music-details-translations';
import { useUser } from '@clerk/react';
import {useMusicPlayer} from '@/store/music-player';
import {useMusicCollection} from '@/store/music-collection';

import { Music2, LockKeyhole, WandSparkles, ChevronDown, Play, Pause, Upload, Library, Trash2, Disc3, Download, SkipBack, SkipForward, Shuffle, Repeat2, MoreHorizontal, X, Mic2, Share2, Lock, Heart, ListMusic, Plus } from 'lucide-react';
import { TopBar, useBack } from '@/components/echo/top-bar';
import { customFetch } from '@workspace/api-client-react';
import { useSocial } from '@/store/social-store';
import { VoiceIdentityComparison } from '@/components/echo/voice-identity-comparison';
import { uploadPrivateFile, useMediaResolver } from '@/lib/media';
import { MusicTrackDetails, emptyTrackDetails, parseMusicCredits, parseLyrics, type TrackDetails } from '@/components/echo/music-track-details';

const musicEnglish: Record<string,string> = {
  "Elegí un archivo de audio compatible de hasta 30 MB.": "Choose a supported audio file up to 30 MB.",
  "No se pudo actualizar la publicación de esta canción.": "Could not update this track's publishing status.",
  "No se pudo cargar el audio compartido.": "Could not load the shared audio.",
  "Guardado en este dispositivo. La sincronización en la nube está pendiente.": "Saved on this device. Cloud sync is pending.",
  "No se pudo guardar el borrador en este dispositivo.": "Could not save the draft on this device.",
  "No se pudo guardar el audio.": "Could not save the audio.",
  "Eliminado de este dispositivo, pero no se pudo sincronizar la eliminación.": "Deleted on this device, but cloud deletion could not sync.",
  "No se pudo eliminar el borrador.": "Could not delete the draft.",
  "La preparación devolvió un estado inesperado.": "Preparation returned an unexpected status.",
  "No se pudo preparar la canción.": "Could not prepare the song.",
  "Volver al estudio": "Back to studio",
  "Reproduciendo": "Now playing",
  "Preparada": "Prepared",
  "Portada de ": "Cover art for ",
  "Elegir fragmento para compartir": "Choose a clip to share",
  "Inicio del fragmento": "Clip start",
  "Fragmento: ": "Clip: ",
  "Los fragmentos de canciones publicadas se pueden adjuntar desde Crear publicación o historia.": "Clips from published tracks can be added when creating a post or story.",
  "Escuchar fragmento": "Preview clip",
  "Progreso de la canción": "Song progress",
  "Pausar": "Pause",
  "Reproducir": "Play",
  "Guardando en almacenamiento privado…": "Saving to private storage…",
  "Guardar este audio en ECHO": "Save this audio to ECHO",
  "Audio guardado en almacenamiento privado. Aparece en tu biblioteca de este dispositivo.": "Audio saved in private storage. It appears in this device's library.",
  "Probar con un audio propio": "Try your own audio",
  "Audio local de prueba: no se guarda hasta que elijas guardarlo.": "Local test audio: it will not be saved unless you choose to save it.",
  "La canción está preparada, pero la generación de audio todavía no está activada. Cuando Mureka devuelva el archivo, podrás reproducirlo desde ECHO.": "Your song is prepared, but audio generation is not enabled yet. Once Mureka returns audio, you will be able to play it in ECHO.",
  "Ver prompt preparado": "View prepared prompt",
  "Secciones de ECHO Music": "ECHO Music sections",
  "Crear música": "Create music",
  "Mi biblioteca": "My library",
  " canciones guardadas · ": " saved tracks · ",
  " borradores": " drafts",
  "Biblioteca conectada a tu cuenta de ECHO.": "Library connected to your ECHO account.",
  "Sincronización pendiente: también se muestran los registros locales.": "Sync pending: local records are also shown.",
  "Canciones guardadas": "Saved tracks",
  "Borradores": "Drafts",
  "Todavía no guardaste canciones": "You haven't saved any tracks yet",
  "Todavía no tenés borradores": "You don't have any drafts yet",
  "Probá con un audio propio y guardalo en ECHO.": "Try your own audio and save it to ECHO.",
  "Prepará una canción con un prompt para verla acá.": "Prepare a song with a prompt to see it here.",
  "Ir al estudio": "Go to studio",
  "Audio guardado": "Saved audio",
  "Prompt preparado": "Prepared prompt",
  "Escuchar canción": "Play track",
  "Descargar": "Download",
  "Guardar voz": "Save voice",
  "Voz cantada vinculada": "Singing voice linked",
  "Identidad vocal": "Voice identity",
  "Voz hablada y cantada configuradas; timbre aún sin verificar": "Speech and singing voices configured; timbre not yet verified",
  "Voz hablada configurada; falta vincular la cantada": "Speech voice configured; singing voice not linked",
  "Voz cantada configurada; falta configurar la hablada": "Singing voice configured; speech voice not configured",
  "Sin identidad vocal configurada": "No voice identity configured",
  "Vincular voz existente": "Link existing voice",
  "ID de voz de Mureka": "Mureka voice ID",
  "Guardar vínculo": "Save voice link",
  "Solo ingresá un ID de voz de Mureka que hayas creado y tengas derecho a utilizar. Esto no clona voces ni consume créditos.": "Only enter a Mureka voice ID you created and have permission to use. This does not clone voices or use credits.",
  "Confirmo que tengo permiso para utilizar esta voz": "I confirm I have permission to use this voice",
  "No se pudo vincular la voz": "Could not link the voice",
  "Sin voz cantada configurada": "No singing voice configured",
  "Proteger identidad vocal": "Protect vocal identity",
  "Evita generar canciones cantadas con una voz diferente a la del personaje.": "Prevents generating sung tracks with a different voice from the character.",
  "Continuar con voz nueva": "Continue with a new voice",
  "Todavía no hay voz cantada vinculada. ¿Querés generar con una voz nueva?": "No singing voice is linked yet. Generate with a new voice?",
  "Preparar voz de Nela": "Prepare Nela voice",
  "Subir muestra vocal": "Upload vocal sample",
  "Desde una canción de mi biblioteca": "From a song in my library",
  "Consultar costo sin generar": "Check price without generating",
  "Desde un archivo de audio": "From an audio file",
  "Elegí cómo preparar la voz permanente": "Choose how to prepare the permanent voice",
  "La canción debe contener una voz clara y autorizada; el fragmento todavía no se extrae ni se envía al proveedor.": "The track must contain a clear, authorized vocal; the clip is not yet extracted or sent to the provider.",
  "Confirmo que tengo permiso para utilizar esta voz y crear una identidad vocal reutilizable": "I confirm I have permission to use this voice and create a reusable vocal identity",
  "Referencia seleccionada. La creación de la voz requiere un paso de clonación confirmado.": "Reference selected. Creating the voice requires a confirmed cloning step.",
  "Muestra vocal lista": "Vocal sample ready",
  "Seleccioná un MP3 o M4A de menos de 10 MB y entre 15 y 30 segundos.": "Choose an MP3 or M4A under 10 MB, between 15 and 30 seconds.",
  "El audio debe ser tuyo o contar con autorización para usar esa voz.": "You must own the audio or have permission to use this voice.",
  "Archivo incompatible o demasiado grande.": "Unsupported file or file too large.",
  "Duración incompatible: usá entre 15 y 30 segundos.": "Invalid duration: use 15 to 30 seconds.",
  "La muestra está preparada. La clonación no se ejecutará sin confirmar el costo.": "Sample ready. Cloning will not run without confirming the cost.",
  "Elegí 15 a 30 segundos donde se escuche claramente la cantante.": "Choose 15 to 30 seconds where the singer is clearly audible.",
  "Crear la voz clonada cuesta aproximadamente USD 5 en fal.ai. Esta pantalla no realiza el cargo ni crea el clon.": "Creating a cloned voice costs approximately USD 5 on fal.ai. This screen does not charge or create a clone.",
  "Referencia vocal preparada. Falta activar la clonación con confirmación de pago.": "Vocal reference prepared. Cloning requires payment confirmation before activation.",
  "Cerrar": "Close",
  "Descargando…": "Downloading…",
  "No se pudo descargar la canción.": "Could not download this track.",
  "Ver borrador": "View draft",
  "Dejar privado": "Make private",
  "Compartir": "Share",
  "Eliminar ": "Delete ",
  " de la biblioteca": " from library",
  "Canciones compartidas en ECHO": "Tracks shared on ECHO",
  "Solo se escuchan las canciones que sus propietarios publicaron expresamente.": "Only tracks explicitly published by their owners can be played.",
  "Todavía no hay canciones compartidas.": "No shared tracks yet.",
  "Cargando…": "Loading…",
  "Eliminar un registro no borra todavía el archivo privado del almacenamiento.": "Deleting a library entry does not yet delete its private stored file.",
  "Configurá una canción original para ECHO Music. La vista previa prepara tu solicitud sin generar audio ni consumir créditos.": "Set up an original song for ECHO Music. The preview does not call fal.ai or consume credits.",
  "Título": "Title",
  "Nombre de tu canción": "Your song title",
  "Describí tu canción": "Describe your song",
  "Una canción de rock alternativo con batería potente...": "An alternative rock track with powerful drums...",
  "Género": "Genre",
  "Ambiente": "Mood",
  "Oscuro, alegre...": "Dark, upbeat...",
  "Instrumentos (separados por comas)": "Instruments (comma-separated)",
  "Batería, bajo, guitarra eléctrica": "Drums, bass, electric guitar",
  "Idioma de la voz": "Vocal language",
  "Inglés": "English",
  "Español": "Spanish",
  "Coreano": "Korean",
  "Portugués": "Portuguese",
  "Japonés": "Japanese",
  "Francés": "French",
  "Alemán": "German",
  "Duración estimada": "Estimated duration",
  " segundos": " seconds",
  " minuto": " minute",
  " minutos": " minutes",
  "Tipo de canción": "Song type",
  "Con voz": "With vocals",
  "Letra original": "Original lyrics",
  "Escribí tu letra acá...": "Write your lyrics here...",
  "Preparando…": "Preparing…",
  "Preparar canción · gratis": "Prepare song · free",
  "Probar reproductor con audio propio": "Test player with your own audio",
  "Solicitud preparada · ": "Prepared request · ",
  "Generación no activada. Sin cargos.": "Generation not enabled. No charges.",
  "Mi biblioteca · borradores": "My library · drafts",
  "Los audios se guardan en almacenamiento privado. ": "Audio files are stored privately. ",
  "Biblioteca conectada a tu cuenta.": "Library connected to your account.",
  "Biblioteca local; sincronización en la nube pendiente.": "Local library; cloud sync pending.",
  "Todavía no preparaste canciones.": "You haven't prepared any songs yet.",
  "Audio privado guardado": "Private audio saved",
  "Borrador": "Draft",
  "Eliminar": "Delete",
  "Música para historias y publicaciones": "Music for stories and posts",
  "Feed.fm Clips: integración preparada, sin activar ni contratar. La reproducción de fragmentos de 15 o 30 segundos se habilitará únicamente después de confirmar el contrato, los derechos para Argentina y el acceso oficial al catálogo. YouTube: búsqueda disponible, sin derechos de reproducción de audio sobre fotos.": "Feed.fm Clips: integration prepared but not activated or contracted. Playing 15- or 30-second clips requires an approved agreement, rights for Argentina, and official catalog access. YouTube search is available, but does not grant rights to play audio over photos.",
  "Crear canciones": "Create songs",
  "Crear canciones ›": "Create songs ›",
  "Preparar canción": "Prepare song",
  "Instrumental": "Instrumental"
};
const musicLocalized: Record<string, Record<string,string>> = {"pt":{"Crear música":"Criar música","Mi biblioteca":"Minha biblioteca","Canciones guardadas":"Músicas salvas","Borradores":"Rascunhos","Identidad vocal":"Identidade vocal","Voz cantada vinculada":"Voz cantada vinculada","Vincular voz existente":"Vincular voz existente","Guardar vínculo":"Salvar vínculo","Proteger identidad vocal":"Proteger identidade vocal","Subir muestra vocal":"Enviar amostra vocal","Desde un archivo de audio":"De um arquivo de áudio","Consultar costo sin generar":"Consultar preço sem gerar","Crear canciones":"Criar músicas","Preparar canción":"Preparar música","Reproducir":"Reproduzir","Pausar":"Pausar","Descargar":"Baixar","Compartir":"Compartilhar","Eliminar":"Excluir","Cerrar":"Fechar","Guardar voz":"Salvar voz","Título":"Título","Género":"Gênero","Ambiente":"Clima","Idioma de la voz":"Idioma vocal","Con voz":"Com voz","Instrumental":"Instrumental","Letra original":"Letra original","Guardar este audio en ECHO":"Salvar este áudio no ECHO","Escuchar canción":"Ouvir música","Volver al estudio":"Voltar ao estúdio","Próximamente":"Em breve","Sincronización pendiente: también se muestran los registros locales.":"Sincronização pendente: registros locais também são exibidos.","Sin identidad vocal configurada":"Nenhuma identidade vocal configurada","Sin voz cantada configurada":"Nenhuma voz cantada configurada","Voz hablada configurada; falta vincular la cantada":"Voz falada pronta; falta vincular a cantada","Voz cantada configurada; falta configurar la hablada":"Voz cantada pronta; falta configurar a falada","Voz hablada y cantada configuradas; timbre aún sin verificar":"Vozes falada e cantada prontas; timbre não verificado"},"fr":{"Crear música":"Créer de la musique","Mi biblioteca":"Ma bibliothèque","Canciones guardadas":"Titres enregistrés","Borradores":"Brouillons","Identidad vocal":"Identité vocale","Voz cantada vinculada":"Voix chantée associée","Vincular voz existente":"Associer une voix existante","Guardar vínculo":"Enregistrer l’association","Proteger identidad vocal":"Protéger l’identité vocale","Subir muestra vocal":"Importer un échantillon vocal","Desde un archivo de audio":"Depuis un fichier audio","Consultar costo sin generar":"Vérifier le prix sans générer","Crear canciones":"Créer des chansons","Preparar canción":"Préparer une chanson","Reproducir":"Lire","Pausar":"Pause","Descargar":"Télécharger","Compartir":"Partager","Eliminar":"Supprimer","Cerrar":"Fermer","Guardar voz":"Enregistrer la voix","Título":"Titre","Género":"Genre","Ambiente":"Ambiance","Idioma de la voz":"Langue du chant","Con voz":"Avec voix","Instrumental":"Instrumental","Letra original":"Paroles originales","Guardar este audio en ECHO":"Enregistrer cet audio dans ECHO","Escuchar canción":"Écouter la chanson","Volver al estudio":"Retour au studio","Próximamente":"Bientôt disponible","Sincronización pendiente: también se muestran los registros locales.":"Synchronisation en attente : les données locales sont également affichées.","Sin identidad vocal configurada":"Aucune identité vocale configurée","Sin voz cantada configurada":"Aucune voix chantée configurée","Voz hablada configurada; falta vincular la cantada":"Voix parlée prête ; voix chantée non associée","Voz cantada configurada; falta configurar la hablada":"Voix chantée prête ; voix parlée non configurée","Voz hablada y cantada configuradas; timbre aún sin verificar":"Voix parlée et chantée prêtes ; timbre non vérifié"},"de":{"Crear música":"Musik erstellen","Mi biblioteca":"Meine Bibliothek","Canciones guardadas":"Gespeicherte Songs","Borradores":"Entwürfe","Identidad vocal":"Stimmidentität","Voz cantada vinculada":"Singstimme verknüpft","Vincular voz existente":"Vorhandene Stimme verknüpfen","Guardar vínculo":"Stimmverknüpfung speichern","Proteger identidad vocal":"Stimmidentität schützen","Subir muestra vocal":"Stimmprobe hochladen","Desde un archivo de audio":"Aus einer Audiodatei","Consultar costo sin generar":"Preis ohne Generierung prüfen","Crear canciones":"Songs erstellen","Preparar canción":"Song vorbereiten","Reproducir":"Abspielen","Pausar":"Pause","Descargar":"Herunterladen","Compartir":"Teilen","Eliminar":"Löschen","Cerrar":"Schließen","Guardar voz":"Stimme speichern","Título":"Titel","Género":"Genre","Ambiente":"Stimmung","Idioma de la voz":"Gesangssprache","Con voz":"Mit Gesang","Instrumental":"Instrumental","Letra original":"Originaltext","Guardar este audio en ECHO":"Audio in ECHO speichern","Escuchar canción":"Song anhören","Volver al estudio":"Zurück zum Studio","Próximamente":"Demnächst","Sincronización pendiente: también se muestran los registros locales.":"Synchronisierung ausstehend: lokale Einträge werden ebenfalls angezeigt.","Sin identidad vocal configurada":"Keine Stimmidentität eingerichtet","Sin voz cantada configurada":"Keine Singstimme eingerichtet","Voz hablada configurada; falta vincular la cantada":"Sprechstimme bereit; Singstimme nicht verknüpft","Voz cantada configurada; falta configurar la hablada":"Singstimme bereit; Sprechstimme nicht eingerichtet","Voz hablada y cantada configuradas; timbre aún sin verificar":"Sprech- und Singstimme bereit; Klangfarbe nicht geprüft"},"it":{"Crear música":"Crea musica","Mi biblioteca":"La mia libreria","Canciones guardadas":"Brani salvati","Borradores":"Bozze","Identidad vocal":"Identità vocale","Voz cantada vinculada":"Voce cantata collegata","Vincular voz existente":"Collega voce esistente","Guardar vínculo":"Salva collegamento vocale","Proteger identidad vocal":"Proteggi identità vocale","Subir muestra vocal":"Carica campione vocale","Desde un archivo de audio":"Da un file audio","Consultar costo sin generar":"Verifica costo senza generare","Crear canciones":"Crea canzoni","Preparar canción":"Prepara brano","Reproducir":"Riproduci","Pausar":"Pausa","Descargar":"Scarica","Compartir":"Condividi","Eliminar":"Elimina","Cerrar":"Chiudi","Guardar voz":"Salva voce","Título":"Titolo","Género":"Genere","Ambiente":"Atmosfera","Idioma de la voz":"Lingua vocale","Con voz":"Con voce","Instrumental":"Strumentale","Letra original":"Testo originale","Guardar este audio en ECHO":"Salva audio su ECHO","Escuchar canción":"Ascolta brano","Volver al estudio":"Torna allo studio","Próximamente":"Prossimamente","Sincronización pendiente: también se muestran los registros locales.":"Sincronizzazione in sospeso: sono mostrati anche i dati locali.","Sin identidad vocal configurada":"Nessuna identità vocale configurata","Sin voz cantada configurada":"Nessuna voce cantata configurata","Voz hablada configurada; falta vincular la cantada":"Voce parlata pronta; voce cantata non collegata","Voz cantada configurada; falta configurar la hablada":"Voce cantata pronta; voce parlata non configurata","Voz hablada y cantada configuradas; timbre aún sin verificar":"Voci parlata e cantata pronte; timbro non verificato"},"ko":{"Crear música":"음악 만들기","Mi biblioteca":"내 라이브러리","Canciones guardadas":"저장된 노래","Borradores":"초안","Identidad vocal":"음성 정체성","Voz cantada vinculada":"노래 목소리 연결됨","Vincular voz existente":"기존 목소리 연결","Guardar vínculo":"목소리 연결 저장","Proteger identidad vocal":"음성 정체성 보호","Subir muestra vocal":"음성 샘플 업로드","Desde un archivo de audio":"오디오 파일에서","Consultar costo sin generar":"생성 없이 비용 확인","Crear canciones":"노래 만들기","Preparar canción":"노래 준비","Reproducir":"재생","Pausar":"일시정지","Descargar":"다운로드","Compartir":"공유","Eliminar":"삭제","Cerrar":"닫기","Guardar voz":"목소리 저장","Título":"제목","Género":"장르","Ambiente":"분위기","Idioma de la voz":"보컬 언어","Con voz":"보컬 포함","Instrumental":"연주곡","Letra original":"원본 가사","Guardar este audio en ECHO":"이 오디오를 ECHO에 저장","Escuchar canción":"노래 듣기","Volver al estudio":"스튜디오로 돌아가기","Próximamente":"출시 예정","Sincronización pendiente: también se muestran los registros locales.":"동기화 대기 중: 로컬 항목도 표시됩니다.","Sin identidad vocal configurada":"설정된 음성 정체성 없음","Sin voz cantada configurada":"노래 목소리 미설정","Voz hablada configurada; falta vincular la cantada":"말하는 목소리 설정됨; 노래 목소리 미연결","Voz cantada configurada; falta configurar la hablada":"노래 목소리 설정됨; 말하는 목소리 미설정","Voz hablada y cantada configuradas; timbre aún sin verificar":"말하는 목소리와 노래 목소리 설정됨; 음색 미확인"},"ja":{"Crear música":"音楽を作成","Mi biblioteca":"マイライブラリ","Canciones guardadas":"保存済みの曲","Borradores":"下書き","Identidad vocal":"声の同一性","Voz cantada vinculada":"歌声を連携済み","Vincular voz existente":"既存の声を連携","Guardar vínculo":"声の連携を保存","Proteger identidad vocal":"声の同一性を保護","Subir muestra vocal":"音声サンプルをアップロード","Desde un archivo de audio":"音声ファイルから","Consultar costo sin generar":"生成せずに料金を確認","Crear canciones":"曲を作成","Preparar canción":"曲を準備","Reproducir":"再生","Pausar":"一時停止","Descargar":"ダウンロード","Compartir":"共有","Eliminar":"削除","Cerrar":"閉じる","Guardar voz":"声を保存","Título":"タイトル","Género":"ジャンル","Ambiente":"雰囲気","Idioma de la voz":"歌唱言語","Con voz":"ボーカルあり","Instrumental":"インストゥルメンタル","Letra original":"オリジナル歌詞","Guardar este audio en ECHO":"この音声をECHOに保存","Escuchar canción":"曲を聴く","Volver al estudio":"スタジオに戻る","Próximamente":"近日公開","Sincronización pendiente: también se muestran los registros locales.":"同期保留中：ローカルの記録も表示します。","Sin identidad vocal configurada":"声の同一性が未設定です","Sin voz cantada configurada":"歌声が未設定です","Voz hablada configurada; falta vincular la cantada":"話し声は設定済み、歌声は未連携","Voz cantada configurada; falta configurar la hablada":"歌声は設定済み、話し声は未設定","Voz hablada y cantada configuradas; timbre aún sin verificar":"話し声と歌声は設定済み、声質は未確認"},"zh":{"Crear música":"创作音乐","Mi biblioteca":"我的音乐库","Canciones guardadas":"已保存歌曲","Borradores":"草稿","Identidad vocal":"声音身份","Voz cantada vinculada":"已关联歌唱声音","Vincular voz existente":"关联现有声音","Guardar vínculo":"保存声音关联","Proteger identidad vocal":"保护声音身份","Subir muestra vocal":"上传声音样本","Desde un archivo de audio":"从音频文件","Consultar costo sin generar":"不生成，仅查看费用","Crear canciones":"创作歌曲","Preparar canción":"准备歌曲","Reproducir":"播放","Pausar":"暂停","Descargar":"下载","Compartir":"分享","Eliminar":"删除","Cerrar":"关闭","Guardar voz":"保存声音","Título":"标题","Género":"流派","Ambiente":"氛围","Idioma de la voz":"演唱语言","Con voz":"有人声","Instrumental":"纯音乐","Letra original":"原创歌词","Guardar este audio en ECHO":"将此音频保存到ECHO","Escuchar canción":"播放歌曲","Volver al estudio":"返回工作室","Próximamente":"即将推出","Sincronización pendiente: también se muestran los registros locales.":"同步待完成：同时显示本地记录。","Sin identidad vocal configurada":"未设置声音身份","Sin voz cantada configurada":"未设置歌唱声音","Voz hablada configurada; falta vincular la cantada":"说话声音已设置；歌唱声音未关联","Voz cantada configurada; falta configurar la hablada":"歌唱声音已设置；说话声音未设置","Voz hablada y cantada configuradas; timbre aún sin verificar":"说话与歌唱声音已设置；音色尚未验证"}};
function translateMusic(label:string, lang:string):string { return lang === 'es' ? label : (musicLocalized[lang]?.[label] ?? musicEnglish[label] ?? label); }

type MusicDraftRecord = { dnaPortraits?: Record<string,string>|null; id: string; title: string; prompt: string; characterId: string; createdAt: string; durationSeconds: number; status: 'draft' | 'saved_audio'; audioPath?: string; publishedAt?: string | null; coverPath?: string | null; artistName?: string | null; trackDetails?: TrackDetails | null; artistBio?: string | null; artistLogoPath?: string | null; artistLogoAvailable?: boolean };
const libraryKey = (id: string) => `echo-music-drafts-v1:${id}`;

/** Locally trims an owned track to a mono 16 kHz PCM WAV.
 * This does NOT isolate singing from instruments; use only when the selected
 * passage is already vocal-dominant or after a separate stem-extraction step.
 */
async function trimLibraryVocalReference(audio:Blob,startSeconds:number,lengthSeconds:number):Promise<File> {
  if(!Number.isFinite(startSeconds) || startSeconds<0 || !Number.isFinite(lengthSeconds) || lengthSeconds<15 || lengthSeconds>30) throw new Error('VOICE_CLIP_RANGE_INVALID');
  const source=new AudioContext();
  let decoded:AudioBuffer;
  try {decoded=await source.decodeAudioData(await audio.arrayBuffer());}
  finally {await source.close();}
  if(startSeconds+lengthSeconds>decoded.duration+0.05) throw new Error('VOICE_CLIP_OUT_OF_RANGE');
  const sampleRate=16000,frameCount=Math.floor(lengthSeconds*sampleRate);
  const offline=new OfflineAudioContext(1,frameCount,sampleRate);
  const node=offline.createBufferSource();node.buffer=decoded;node.connect(offline.destination);
  node.start(0,startSeconds,lengthSeconds);
  const rendered=await offline.startRendering();
  const samples=rendered.getChannelData(0);
  const bytes=new ArrayBuffer(44+samples.length*2),view=new DataView(bytes);
  const ascii=(offset:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
  ascii(0,'RIFF');view.setUint32(4,bytes.byteLength-8,true);ascii(8,'WAVE');ascii(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);
  view.setUint16(32,2,true);view.setUint16(34,16,true);ascii(36,'data');view.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++){const value=Math.max(-1,Math.min(1,samples[i]));view.setInt16(44+i*2,value<0?value*32768:value*32767,true);}
  return new File([bytes],'echo-vocal-reference.wav',{type:'audio/wav'});
}

export default function EchoMusicPage() {
  const back = useBack();
  const interfaceLanguage = useLanguage();
  const t = (label:string) => translateMusic(label, interfaceLanguage);
  const mt = (es:string,en:string)=>musicDetailsText(interfaceLanguage,es,en);
  const { me, universeId, state: socialState } = useSocial();
  const { user } = useUser();
  const global=useMusicPlayer();const collection=useMusicCollection(user?.id??'',universeId,me.id);const [followGlobal,setFollowGlobal]=useState(()=>global.session?.actor===me.id&&global.session.universe===universeId);const [collectionView,setCollectionView]=useState<'all'|'favorites'|'playlists'>('all');const [playlistId,setPlaylistId]=useState('');const [playlistName,setPlaylistName]=useState('');const [collectionMenu,setCollectionMenu]=useState('');
  const [musicAccess, setMusicAccess] = useState<'loading' | 'active' | 'inactive' | 'error'>('loading');
  const [paidTestEnabled, setPaidTestEnabled] = useState(false);
  const [generationJob, setGenerationJob] = useState<string | null>(null);
  const [generationStatus, setGenerationStatus] = useState('');
  const [generating, setGenerating] = useState(false);
  useEffect(() => { customFetch<{paidTestEnabled?:boolean}>('/api/music/status', {responseType:'json'})
    .then(result => setPaidTestEnabled(Boolean(result.paidTestEnabled))).catch(() => {}); }, []);
  useEffect(() => {
    let mounted = true;
    customFetch<{active:boolean}>('/api/music/entitlement', { responseType:'json' })
      .then(data => { if(mounted) setMusicAccess(data.active ? 'active' : 'inactive'); })
      .catch(() => { if(mounted) setMusicAccess('error'); });
    return () => { mounted = false; };
  }, []);
  const resolvePrivateAudio = useMediaResolver();
  const audioRef = useRef<HTMLAudioElement>(null);
  const globalSession=followGlobal&&global.session?.actor===me.id&&global.session.universe===universeId?global.session:null;
  const activeAudio=()=>globalSession?global.element():audioRef.current;
  const globalElement=global.element;const cleanupAudio=useRef(globalElement);cleanupAudio.current=globalElement;
  useEffect(()=>()=>{const a=cleanupAudio.current();if(a?.dataset.clipPreview==='true'){a.pause();delete a.dataset.clipPreview;delete a.dataset.clipEnd;}},[]);
  const objectUrlRef = useRef<string | null>(null);
  const [localAudioUrl, setLocalAudioUrl] = useState<string | null>(null);
  const [localAudioError, setLocalAudioError] = useState('');
  const [savingAudio, setSavingAudio] = useState(false);
  const [selectedAudioFile, setSelectedAudioFile] = useState<File | null>(null);
  const [savedAudioPath, setSavedAudioPath] = useState<string | null>(null);
  const resolvedSavedAudio = savedAudioPath ? resolvePrivateAudio(savedAudioPath) : '';
  const avatarCoverUrl = me.avatar ? resolvePrivateAudio(me.avatar, { sourceType: 'avatar', sourceContentId: me.id, sourceCharacterId: me.id }) : '';
  const coverFor = (item?: MusicDraftRecord) => item?.coverPath ? resolvePrivateAudio(item.coverPath) : avatarCoverUrl;
  useEffect(() => () => { if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current); }, []);
  function importAudio(file: File | undefined) {
    if (!file) return;
    if (!['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/webm'].includes(file.type) || file.size > 30 * 1024 * 1024) {
      setLocalAudioError(t("Elegí un archivo de audio compatible de hasta 30 MB."));
      return;
    }
    global.stop();setFollowGlobal(false);audioRef.current?.pause();
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setLocalAudioUrl(url);
    setSelectedAudioFile(file);
    setSelectedTrackId(null); setSharedTrack(null);
    setSavedAudioPath(null);
    setLocalAudioError('');
    setElapsed(0);
    setActualDuration(0);
    setClipStart(0);
    setPlaying(false);
    setPlayerOpen(true);
  }
  const [playerOpen, setPlayerOpen] = useState(()=>!!new URLSearchParams(window.location.search).get('track')&&!!global.session&&global.session.actor===me.id);
  const [playerOptionsOpen, setPlayerOptionsOpen] = useState(false);
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [shuffleTracks, setShuffleTracks] = useState(false);
  const [repeatTrack, setRepeatTrack] = useState(false);
  const [library, setLibrary] = useState<MusicDraftRecord[]>([]);
  const [sharedTrack, setSharedTrack] = useState<MusicDraftRecord | null>(null);
  const selectedTrack = library.find(item => item.id === selectedTrackId) ?? sharedTrack ?? undefined;
  const [loadedTrackCover,setLoadedTrackCover]=useState<{id:string;path:string;url:string}|null>(null);
  const [coverLoadError,setCoverLoadError]=useState(false);
  const [coverRetry,setCoverRetry]=useState(0);
  useEffect(()=>{setCoverLoadError(false);setLoadedTrackCover(null);if(!selectedTrackId||!selectedTrack?.coverPath)return;let current=true;let url='';const id=selectedTrackId,path=selectedTrack.coverPath;void customFetch<Blob>('/api/music/library/'+encodeURIComponent(id)+'/cover',{responseType:'blob'}).then(blob=>{if(!current)return;if(!blob.size||!blob.type.startsWith('image/'))throw Error('INVALID_COVER_IMAGE');url=URL.createObjectURL(blob);setLoadedTrackCover({id,path,url});}).catch(()=>{if(current)setCoverLoadError(true);});return()=>{current=false;if(url)URL.revokeObjectURL(url);};},[selectedTrackId,selectedTrack?.coverPath,coverRetry]);
  const [sharedMusicImages,setSharedMusicImages]=useState<Record<string,string>>({});
  useEffect(()=>{setSharedMusicImages({});if(!sharedTrack)return;let active=true;const urls:string[]=[];const base='/api/music/published/'+encodeURIComponent(sharedTrack.id);const load=async(endpoint:string,key:string)=>{try{const blob=await customFetch<Blob>(endpoint,{responseType:'blob'});if(!active||!blob.size||!blob.type.startsWith('image/'))return;const url=URL.createObjectURL(blob);urls.push(url);setSharedMusicImages(old=>({...old,[key]:url}));}catch{/* unavailable artwork remains optional */}};
    void customFetch<{coverAvailable?:boolean;portraitNames?:string[]}>(base+'/details',{responseType:'json'}).then(data=>{if(!active)return;if(data.coverAvailable)void load(base+'/artwork?kind=cover','cover');for(const name of (data.portraitNames||[]).slice(0,40))void load(base+'/artwork?kind=portrait&name='+encodeURIComponent(name),'portrait:'+name);}).catch(()=>{});
    return()=>{active=false;urls.forEach(URL.revokeObjectURL);};},[sharedTrack?.id]);
  const coverUrl=sharedTrack?sharedMusicImages.cover||'':loadedTrackCover?.id===selectedTrackId&&loadedTrackCover?.path===selectedTrack?.coverPath?loadedTrackCover.url:coverFor(selectedTrack);
  const currentArtist = selectedTrack?.artistName || me.name;
  const [dnaEditorOpen,setDnaEditorOpen]=useState(false);
  const [dnaBusy,setDnaBusy]=useState<string|null>(null);
  const [dnaError,setDnaError]=useState('');
  const dnaNames=[currentArtist,...parseMusicCredits(selectedTrack?.trackDetails?.credits||'',currentArtist).map(person=>person.name)];
  const [ownedMusicImages,setOwnedMusicImages]=useState<Record<string,string>>({});
  const dnaImage=(name:string)=>{const key='portrait:'+name.trim().toLowerCase();if(sharedTrack)return sharedMusicImages[key]||'';return ownedMusicImages[key]||'';};
  async function saveDnaPortrait(name:string,file:File|null){
    if(!selectedTrackId||dnaBusy)return;
    const id=selectedTrackId;
    if(file&&(file.size>10*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))){setDnaError('JPG / PNG / WebP · max 10 MB');return;}
    setDnaBusy(name);setDnaError('');
    try{
      let path:string|null=null;
      if(file){const uploaded=await uploadPrivateFile(file);if(uploaded.type!=='image')throw Error('INVALID_DNA_IMAGE');path=uploaded.url;}
      const result=await customFetch<{portraits:Record<string,string>}>('/api/music/library/'+encodeURIComponent(id)+'/dna-portrait',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,path}),responseType:'json'});
      setLibrary(old=>old.map(item=>item.id===id?{...item,dnaPortraits:result.portraits}:item));
    }catch(error){setDnaError(error instanceof Error?error.message:'DNA_PORTRAIT_UNAVAILABLE');}finally{setDnaBusy(null);}
  }
  const normalizedCreditName=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[“”\"‘’]/g,' ').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  function contributorImage(name:string){
    if(!selectedTrackId)return ''; // Never guess identities for another account's published credits.
    const full=normalizedCreditName(name), withoutNickname=normalizedCreditName(name.replace(/[“"]([^”"]+)[”"]/g,''));
    const alias=name.match(/[“"]([^”"]+)[”"]\s+(.+)$/);
    const nicknameWithSurname=alias?normalizedCreditName(alias[1]+' '+alias[2]):'';
    const candidates=socialState.characters.filter(c=>!c.archived&&(!c.privateAccount||c.id===me.id)&&c.accountType!=='band'&&c.accountType!=='business'&&c.accountType!=='organization'&&c.accountType!=='venue'&&!!c.avatar).filter(c=>{const n=normalizedCreditName(c.name);return n===full||n===withoutNickname||n===nicknameWithSurname;});
    const identities=new Set(candidates.map(c=>c.personId||c.id));if(identities.size!==1)return '';
    const person=candidates.find(c=>c.accountType==='personal')||candidates[0];
    return resolvePrivateAudio(person.avatar,{sourceType:'avatar',sourceContentId:person.id,sourceCharacterId:person.id});
  }
  const artistKey=(name:string)=>name.trim().toLowerCase();
  const profileTrack=selectedTrackId ? library.find(item=>artistKey(item.artistName||me.name)===artistKey(currentArtist)&&(item.artistBio!=null||item.artistLogoPath)) : undefined;
  const artistLogo=(selectedTrack?.artistLogoPath??profileTrack?.artistLogoPath) || null;
  const portraitSignature=JSON.stringify(selectedTrack?.dnaPortraits??{});
  useEffect(()=>{
    setOwnedMusicImages({});if(!selectedTrackId)return;
    let active=true;const urls:string[]=[];const base='/api/music/library/'+encodeURIComponent(selectedTrackId)+'/artist-artwork';
    const load=async(key:string,endpoint:string)=>{try{const blob=await customFetch<Blob>(endpoint,{responseType:'blob'});if(!active||!blob.size||!blob.type.startsWith('image/'))return;const url=URL.createObjectURL(blob);urls.push(url);setOwnedMusicImages(old=>({...old,[key]:url}));}catch{/* Default image remains available. */}};
    if(artistLogo)void load('logo',base+'?kind=logo');
    for(const name of Object.keys(JSON.parse(portraitSignature)).slice(0,40))void load('portrait:'+name,base+'?kind=portrait&name='+encodeURIComponent(name));
    return()=>{active=false;urls.forEach(URL.revokeObjectURL);};
  },[selectedTrackId,artistLogo,portraitSignature]);
  const [sharedArtistLogo,setSharedArtistLogo]=useState('');
  useEffect(()=>{setSharedArtistLogo('');if(!sharedTrack?.artistLogoAvailable)return;let active=true;let url='';void customFetch<Blob>('/api/music/published/'+encodeURIComponent(sharedTrack.id)+'/artist-logo',{responseType:'blob'}).then(blob=>{if(active&&blob.type.startsWith('image/')){url=URL.createObjectURL(blob);setSharedArtistLogo(url);}}).catch(()=>{});return()=>{active=false;if(url)URL.revokeObjectURL(url);};},[sharedTrack?.id,sharedTrack?.artistLogoAvailable]);
  const bandAccounts=selectedTrackId?socialState.characters.filter(c=>!c.archived&&!c.privateAccount&&c.accountType==='band'&&normalizedCreditName(c.name)===normalizedCreditName(currentArtist)):[];
  const bandAccount=bandAccounts.length===1?bandAccounts[0]:undefined;
  const bandAvatarUrl=bandAccount?.avatar?resolvePrivateAudio(bandAccount.avatar,{sourceType:'avatar',sourceContentId:bandAccount.id,sourceCharacterId:bandAccount.id}):'';
  const artistLogoUrl=sharedTrack?sharedArtistLogo:ownedMusicImages.logo||bandAvatarUrl;
  const [artistEdit,setArtistEdit]=useState<MusicDraftRecord|null>(null);
  const [artistEditBio,setArtistEditBio]=useState('');
  const [artistEditLogo,setArtistEditLogo]=useState<string|null>(null);
  const [artistEditFile,setArtistEditFile]=useState<File|null>(null);
  const [artistSaving,setArtistSaving]=useState(false);
  const [artistError,setArtistError]=useState('');
  const [playbackError,setPlaybackError]=useState('');
  function startArtistEdit(item:MusicDraftRecord){setArtistEdit(item);setArtistEditBio(item.artistBio??profileTrack?.artistBio??item.trackDetails?.artistBio??'');setArtistEditLogo(item.artistLogoPath??profileTrack?.artistLogoPath??null);setArtistEditFile(null);setArtistError('');}
  async function saveArtistProfile(){if(!artistEdit||artistSaving)return;setArtistSaving(true);setArtistError('');try{let logo=artistEditLogo;if(artistEditFile){const uploaded=await uploadPrivateFile(artistEditFile);if(uploaded.type!=='image')throw Error('INVALID_ARTIST_LOGO');logo=uploaded.url;}const saved=await customFetch<{artistBio:string;artistLogoPath:string|null}>('/api/music/library/'+encodeURIComponent(artistEdit.id)+'/artist-profile',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({bio:artistEditBio,logoPath:logo}),responseType:'json'});setLibrary(old=>old.map(item=>artistKey(item.artistName||me.name)===artistKey(artistEdit.artistName||me.name)?{...item,...saved}:item));setArtistEdit(null);}catch(error){setArtistError(error instanceof Error?error.message:'ARTIST_PROFILE_UNAVAILABLE');}finally{setArtistSaving(false);}}

  const [studioTab, setStudioTab] = useState<'create' | 'library'>('library');
  const [libraryFilter, setLibraryFilter] = useState<'saved_audio' | 'draft'>('saved_audio');
  const [librarySearch, setLibrarySearch] = useState('');
  const [importTrackFile, setImportTrackFile] = useState<File | null>(null);
  const [importTrackTitle, setImportTrackTitle] = useState('');
  const [importTrackArtist, setImportTrackArtist] = useState('Pretty Violence');
  const [importTrackBusy, setImportTrackBusy] = useState(false);
  const [importTrackDuration, setImportTrackDuration] = useState(0);
  const [importTrackOpen, setImportTrackOpen] = useState(false);
  const [importTrackError, setImportTrackError] = useState('');
  const importTrackFileRef = useRef<HTMLInputElement>(null);

  const [trackMenuId, setTrackMenuId] = useState<string | null>(null);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [editTrackTitle, setEditTrackTitle] = useState('');
  const [editArtistName, setEditArtistName] = useState('');
  const [editDetails, setEditDetails] = useState<TrackDetails>(emptyTrackDetails);
  const [aligningLyrics,setAligningLyrics]=useState(false);
  const [alignmentNote,setAlignmentNote]=useState('');
  const [playerSync,setPlayerSync]=useState<{id:string;busy:boolean;note:string}|null>(null);
  const autoSyncAttempts=useRef(new Set<string>());
  const syncInFlight=useRef(false);
  const [savingTrackMetadata, setSavingTrackMetadata] = useState(false);
  const [coverUploadingId, setCoverUploadingId] = useState<string | null>(null);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishedTracks, setPublishedTracks] = useState<Array<{ id: string; characterId: string; title: string; durationSeconds: number; artistName?: string | null; coverPath?: string | null; trackDetails?: TrackDetails | null; artistBio?: string | null; artistLogoAvailable?: boolean }>>([]);
  const [loadingSharedId, setLoadingSharedId] = useState<string | null>(null);
  const [libraryError, setLibraryError] = useState('');
  const [cloudLibraryAvailable, setCloudLibraryAvailable] = useState(false);
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(libraryKey(me.id)) ?? '[]') as unknown;
      setLibrary(Array.isArray(stored) ? stored.filter((item): item is MusicDraftRecord => !!item && typeof item === 'object' && typeof item.title === 'string' && (item.status === 'draft' || (item.status === 'saved_audio' && typeof item.audioPath === 'string')) && item.characterId === me.id).slice(0, 50) : []);
    } catch { setLibrary([]); }
  }, [me.id]);
  useEffect(() => {
    let active = true;
    void customFetch<{ items: Array<MusicDraftRecord & { createdAt: string }> }>('/api/music/library/scoped?'+new URLSearchParams({universeId,characterId:me.id}), { responseType: 'json' })
      .then(result => {
        if (!active) return;
        setCloudLibraryAvailable(true);
        const cloudItems = result.items;
        setLibrary(current => {
          const merged = [...cloudItems, ...current.filter(local => !cloudItems.some(remote => remote.id === local.id))].slice(0, 100);
          return merged;
        });
      }).catch(() => { if (active) setCloudLibraryAvailable(false); });
    return () => { active = false; };
  }, [me.id,universeId]);
  async function togglePublish(item: MusicDraftRecord) {
    if (publishingId || item.status !== 'saved_audio') return;
    setPublishingId(item.id); setLibraryError('');
    try {
      const publish = !item.publishedAt;
      await customFetch('/api/music/library/' + encodeURIComponent(item.id) + (publish ? '/publish' : '/unpublish'), { method: 'POST', responseType: 'json' });
      setLibrary(current => current.map(track => track.id === item.id ? { ...track, publishedAt: publish ? new Date().toISOString() : null } : track));
      const result = await customFetch<{ items: typeof publishedTracks }>('/api/music/published', { responseType: 'json' });
      setPublishedTracks(result.items);
    } catch { setLibraryError(t("No se pudo actualizar la publicación de esta canción.")); }
    finally { setPublishingId(null); }
  }
  async function playSharedTrack(item: typeof publishedTracks[number]) {
    if (loadingSharedId) return;
    setLoadingSharedId(item.id); setLibraryError(''); setPlaybackError('');global.stop();setFollowGlobal(false);audioRef.current?.pause();
    try {
      const blob = await customFetch<Blob>('/api/music/published/' + encodeURIComponent(item.id) + '/audio', { responseType: 'blob' });
      if (!blob.type.startsWith('audio/')) throw new Error('Formato de audio no compatible');
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      const url = URL.createObjectURL(blob);
      objectUrlRef.current = url;
      setLocalAudioUrl(url); setSavedAudioPath(null); setSelectedAudioFile(null);
      setSelectedTrackId(null); setSharedTrack({...item,status:'saved_audio',prompt:'',createdAt:'',publishedAt:'shared'});
      setTitle(item.title); setPreview(''); setElapsed(0); setActualDuration(0); setClipStart(0);
      setPlayerOpen(true);
    } catch { setLibraryError(t("No se pudo cargar el audio compartido.")); }
    finally { setLoadingSharedId(null); }
  }
  useEffect(() => {
    if (studioTab !== 'library') return;
    let active = true;
    void customFetch<{ items: typeof publishedTracks }>('/api/music/published', { responseType: 'json' })
      .then(result => { if (active) setPublishedTracks(result.items); })
      .catch(() => {});
    return () => { active = false; };
  }, [studioTab]);
  async function syncDraft(record: MusicDraftRecord) {
    try {
      await customFetch('/api/music/library', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: record.id, characterId: record.characterId, title: record.title,
          prompt: record.prompt, durationSeconds: record.durationSeconds, status: record.status,
          audioPath: record.audioPath ?? null }), responseType: 'json' });
      setCloudLibraryAvailable(true);
    } catch {
      setCloudLibraryAvailable(false);
      setLibraryError(t("Guardado en este dispositivo. La sincronización en la nube está pendiente."));
    }
  }
  function saveDraft(record: MusicDraftRecord) {
    try {
      const next = [record, ...library.filter(item => item.id !== record.id)].slice(0, 50);
      localStorage.setItem(libraryKey(me.id), JSON.stringify(next));
      setLibrary(next);
      setLibraryError('');
      void syncDraft(record);
    } catch { setLibraryError(t("No se pudo guardar el borrador en este dispositivo.")); }
  }
  async function saveCurrentAudio() {
    if (!selectedAudioFile || savingAudio) return;
    setSavingAudio(true);
    setLocalAudioError('');
    try {
      const attachment = await uploadPrivateFile(selectedAudioFile);
      if (attachment.type !== 'audio') throw new Error('El archivo subido no es audio.');
      const record: MusicDraftRecord = {
        id: crypto.randomUUID(), title: title.trim() || selectedAudioFile.name,
        prompt: preview, characterId: me.id, createdAt: new Date().toISOString(),
        durationSeconds: Math.round(actualDuration || durationSeconds),
        status: 'saved_audio', audioPath: attachment.url,
      };
      saveDraft(record);
      setSavedAudioPath(attachment.url);
    } catch (error) {
      setLocalAudioError(error instanceof Error ? error.message : t("No se pudo guardar el audio."));
    } finally { setSavingAudio(false); }
  }

  function selectLibraryAudio(file?: File) {
    if (!file) return;
    const ext = file.name.toLowerCase().split('.').pop();
    if (!['wav', 'mp3'].includes(ext ?? '') || file.size < 1 || file.size > 50 * 1024 * 1024) {
      setImportTrackError(interfaceLanguage === 'es' ? 'Elegí un WAV o MP3 de hasta 50 MB. Para WAV más grandes necesitamos ampliar el límite del servidor.' : 'Choose a WAV or MP3 up to 50 MB. Larger WAV files require a server limit update.');
      return;
    }
    // Keep the original File: copying large WAV blobs can fail on mobile Safari.
    setImportTrackFile(file);
    setImportTrackTitle(file.name.replace(/\.(wav|mp3)$/i, '').replace(/[_-]+/g, ' ').trim());
    setImportTrackDuration(0);
    setImportTrackError('');
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration)) setImportTrackDuration(Math.round(probe.duration));
      URL.revokeObjectURL(url);
    };
    probe.onerror = () => URL.revokeObjectURL(url);
    probe.src = url;
  }
  async function saveImportedLibraryAudio() {
    if (!me?.id || !importTrackFile || !importTrackTitle.trim() || importTrackBusy) return;
    setImportTrackBusy(true);
    setImportTrackError('');
    try {
      const mime = importTrackFile.name.toLowerCase().endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
      const { uploadURL, objectPath } = await customFetch<{ uploadURL: string; objectPath: string }>(
        '/api/storage/uploads/request-url', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'echo-music-import', size: importTrackFile.size, contentType: mime }), responseType: 'json' },
      );
      const uploaded = await fetch(uploadURL, { method: 'PUT', headers: { 'Content-Type': mime }, body: importTrackFile });
      if (!uploaded.ok) throw new Error('No se pudo subir el audio (HTTP ' + uploaded.status + ').');
      const claimed = await customFetch<{ objectPath: string }>('/api/storage/uploads/claim', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objectPath }), responseType: 'json',
      });
      const audioPath = claimed.objectPath;
      const record: MusicDraftRecord = {
        id: crypto.randomUUID(), title: importTrackTitle.trim(),
        prompt: '', characterId: me.id, createdAt: new Date().toISOString(),
        durationSeconds: importTrackDuration, status: 'saved_audio',
        audioPath, artistName: importTrackArtist.trim() || 'Pretty Violence',
      };
      await customFetch('/api/music/library', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: record.id, characterId: record.characterId, title: record.title,
          prompt: record.prompt, durationSeconds: record.durationSeconds, status: record.status,
          audioPath: record.audioPath }), responseType: 'json',
      });
      if (record.artistName) await customFetch('/api/music/library/' + encodeURIComponent(record.id) + '/metadata', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: record.title, artistName: record.artistName }), responseType: 'json',
      });
      setLibrary(current => [record, ...current.filter(item => item.id !== record.id)]);
      setCloudLibraryAvailable(true);
      setLibraryFilter('saved_audio');
      setImportTrackOpen(false);
      setImportTrackFile(null);
      setImportTrackTitle('');
    } catch (error) {
      setImportTrackError(error instanceof Error ? error.message : 'No se pudo importar la canción.');
    } finally { setImportTrackBusy(false); }
  }
  function deleteDraft(id: string) {
    if(global.session?.track.id===id)global.stop();
    try {
      const next = library.filter(item => item.id !== id);
      localStorage.setItem(libraryKey(me.id), JSON.stringify(next));
      setLibrary(next);
      void customFetch('/api/music/library/' + encodeURIComponent(id), { method: 'DELETE', responseType: 'json' }).catch(() => setLibraryError(t("Eliminado de este dispositivo, pero no se pudo sincronizar la eliminación.")));
    } catch { setLibraryError(t("No se pudo eliminar el borrador.")); }
  }
  const audioUrl = globalSession?.url || resolvedSavedAudio || localAudioUrl;
  const playlist=collection.value.playlists.find(p=>p.id===playlistId);
  const filteredLibrary = library.filter(item => item.status === libraryFilter && (item.title+' '+(item.artistName??'')).toLocaleLowerCase().includes(librarySearch.trim().toLocaleLowerCase())&&(libraryFilter==='draft'||collectionView==='all'||(collectionView==='favorites'?collection.value.favorites.includes(item.id):!!playlist?.trackIds.includes(item.id)))).sort((a,b) => collectionView==='playlists'&&playlist?playlist.trackIds.indexOf(a.id)-playlist.trackIds.indexOf(b.id):Date.parse(b.createdAt)-Date.parse(a.createdAt));
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [voiceSource, setVoiceSource] = useState<MusicDraftRecord | null>(null);
  const [voiceStart, setVoiceStart] = useState(0);
  const [voiceLength, setVoiceLength] = useState(20);
  const [libraryClipBusy,setLibraryClipBusy] = useState(false);
  const [libraryClipStatus,setLibraryClipStatus] = useState('');
  const [separationJobId,setSeparationJobId]=useState('');
  const [separationStatus,setSeparationStatus]=useState('');
  const [separationBusy,setSeparationBusy]=useState(false);
  async function prepareVocalSeparationJob(){
    if(!me?.id || !voiceSample || !voiceSampleStorageKey || !voiceCloneConsent || separationBusy)return;
    setSeparationBusy(true);setSeparationStatus('');
    try{
      const result=await customFetch<{jobId:string;status:string}>('/api/music/voices/separation/jobs',{
        method:'POST',headers:{'Content-Type':'application/json'},responseType:'json',
        body:JSON.stringify({characterId:me.id,storageKey:voiceSampleStorageKey,durationSeconds:voiceSample.duration,consentConfirmed:true})
      });
      setSeparationJobId(result.jobId);setSeparationStatus(t('Separación vocal preparada, sin cargo.'));
    }catch(error){setSeparationStatus(error instanceof Error?error.message:'VOCAL_SEPARATION_PREPARATION_FAILED');}
    finally{setSeparationBusy(false);}
  }
  async function confirmVocalSeparation(){
    if(!separationJobId || separationBusy)return;
    if(!window.confirm(interfaceLanguage==='es'
      ? 'Separar la voz con Demucs puede generar un cargo adicional en fal.ai, independiente de la clonación. ¿Autorizás este gasto?'
      : 'Separating vocals with Demucs may incur an additional fal.ai charge, separate from cloning. Authorize this expense?'))return;
    setSeparationBusy(true);
    try{
      const result=await customFetch<{status:string}>('/api/music/voices/separation/jobs/'+encodeURIComponent(separationJobId)+'/confirm',{
        method:'POST',headers:{'Content-Type':'application/json'},responseType:'json',
        body:JSON.stringify({chargeConfirmed:true,consentConfirmed:true})
      });
      setSeparationStatus(t('Estado de separación')+': '+result.status);
    }catch(error){setSeparationStatus(error instanceof Error?error.message:'VOCAL_SEPARATION_SPENDING_DISABLED');}
    finally{setSeparationBusy(false);}
  }
  async function syncVocalSeparationResult(){
    if(!separationJobId || separationBusy)return;
    setSeparationBusy(true);
    try{
      const result=await customFetch<{status:string;isolatedStorageKey?:string}>('/api/music/voices/separation/jobs/'+encodeURIComponent(separationJobId)+'/sync',{
        method:'POST',headers:{'Content-Type':'application/json'},body:'{}',responseType:'json'
      });
      setSeparationStatus(t('Estado de separación')+': '+result.status);
      if(result.status==='completed' && result.isolatedStorageKey){
        setVoiceSampleStorageKey(result.isolatedStorageKey);
        setVoiceCloneJobId('');setVoiceCloneJobStatus('');
        setSeparationStatus(t('Voz aislada guardada de forma privada. Ya podés preparar su clonación.'));
      }
    }catch(error){setSeparationStatus(error instanceof Error?error.message:'VOCAL_SEPARATION_SYNC_UNAVAILABLE');}
    finally{setSeparationBusy(false);}
  }
  async function prepareLibraryClip() {
    if(!voiceSource || !me?.id || libraryClipBusy || voiceSource.status!=='saved_audio' || !voiceSource.audioPath?.startsWith('generated/')) return;
    setLibraryClipBusy(true);setLibraryClipStatus('');
    try {
      const audio=await customFetch<Blob>('/api/music/generation/'+encodeURIComponent(voiceSource.id)+'/audio',{responseType:'blob'});
      if(!audio.type.startsWith('audio/'))throw new Error('VOICE_CLIP_SOURCE_INVALID');
      const file=await trimLibraryVocalReference(audio,voiceStart,voiceLength);
      setVoiceSample({name:file.name,file,size:file.size,duration:voiceLength});
      setVoiceSampleStorageKey('');setVoiceCloneJobId('');setVoiceCloneJobStatus('');
      setLibraryClipStatus(t('Fragmento preparado en este dispositivo. No se envió ni se cobró nada.'));
    }catch(error){setLibraryClipStatus(error instanceof Error?error.message:'VOICE_CLIP_PREPARATION_FAILED');}
    finally{setLibraryClipBusy(false);}
  }
  async function downloadLibraryTrack(item: MusicDraftRecord) {
    if (downloadingId || item.status !== 'saved_audio' || !item.audioPath?.startsWith('generated/')) return;
    setDownloadingId(item.id);
    setLibraryError('');
    try {
      const blob = await customFetch<Blob>('/api/music/generation/' + encodeURIComponent(item.id) + '/audio', { responseType: 'blob' });
      if (!blob.type.startsWith('audio/')) throw new Error('INVALID_GENERATED_AUDIO');
      const extension = blob.type.includes('wav') ? 'wav' : blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') || blob.type.includes('aac') ? 'm4a' : 'mp3';
      const filename = (item.title.replace(/[^a-zA-Z0-9 _-]/g, '').trim().replace(/\\s+/g, '_') || 'ECHO_Music') + '.' + extension;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      setLibraryError(t("No se pudo descargar la canción."));
    } finally {
      setDownloadingId(null);
    }
  }
  const [editSection,setEditSection]=useState<keyof TrackDetails|null>(null);
  function startEditingTrack(item: MusicDraftRecord, section: keyof TrackDetails|null=null) {
    setEditSection(section);
    setTrackMenuId(null);
    setEditingTrackId(item.id);
    setEditTrackTitle(item.title);
    setEditArtistName(item.artistName || me.name);
    setEditDetails({...emptyTrackDetails(),...item.trackDetails}); setAlignmentNote('');
  }
  async function syncSavedLyrics(item:MusicDraftRecord){
    const original=item.trackDetails?.lyrics;if(!original?.trim()||syncInFlight.current)return;
    syncInFlight.current=true;
    setPlayerSync({id:item.id,busy:true,note:''});
    try{const data=await customFetch<{lyrics:string;saved:boolean}>('/api/music/library/'+encodeURIComponent(item.id)+'/align-lyrics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lyrics:original,save:true}),responseType:'json'});
      if(!data.saved)throw Error('LYRICS_NOT_SAVED');
      setLibrary(old=>old.map(track=>track.id===item.id?{...track,trackDetails:{...emptyTrackDetails(),...track.trackDetails,lyrics:data.lyrics}}:track));
      setPlayerSync({id:item.id,busy:false,note:parseLyrics(data.lyrics).synced?mt('Letra sincronizada y guardada. Tiempos estimados.','Lyrics synced and saved. Estimated timestamps.'):mt('Sincronización parcial','Partially synced')});
    }catch(error){setPlayerSync({id:item.id,busy:false,note:mt('No se pudo sincronizar. Tu letra original sigue guardada.','Could not sync. Original lyrics kept.')+' '+(error instanceof Error?error.message:'')});}finally{syncInFlight.current=false;}
  }
  async function alignLyrics() {
    if(!editingTrackId||aligningLyrics||!editDetails.lyrics.trim())return;
    const original=editDetails.lyrics;
    setAligningLyrics(true);setAlignmentNote('');
    try{const data=await customFetch<{lyrics:string}>('/api/music/library/'+encodeURIComponent(editingTrackId)+'/align-lyrics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lyrics:original}),responseType:'json'});setEditDetails(prev=>prev.lyrics===original?{...prev,lyrics:data.lyrics}:prev);setAlignmentNote(interfaceLanguage==='es'?'Tiempos estimados. Revisalos antes de guardar.':'Estimated timestamps. Review before saving.');}catch{setAlignmentNote(interfaceLanguage==='es'?'No se pudo alinear toda la letra con confianza. Conservamos tu texto original.':'Could not confidently align all lyrics. Your original text was kept.');}finally{setAligningLyrics(false);}
  }
  async function saveTrackMetadata() {
    if (!editingTrackId || savingTrackMetadata || aligningLyrics) return;
    const nextTitle = editTrackTitle.trim();
    const nextArtist = editArtistName.trim();
    if (!nextTitle || !nextArtist || nextTitle.length > 120 || nextArtist.length > 120) return;
    setSavingTrackMetadata(true);
    setLibraryError('');
    try {
      await customFetch('/api/music/library/' + encodeURIComponent(editingTrackId) + '/metadata', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, responseType: 'json',
        body: JSON.stringify({ title: nextTitle, artistName: nextArtist, trackDetails: editDetails }),
      });
      setLibrary(current => {
        const updated = current.map(item => item.id === editingTrackId ? { ...item, title: nextTitle, artistName: nextArtist, trackDetails: editDetails } : item);
        localStorage.setItem(libraryKey(me.id), JSON.stringify(updated));
        return updated;
      });
      if (selectedTrackId === editingTrackId) setTitle(nextTitle);
      setEditingTrackId(null);
    } catch (error) {
      setLibraryError(error instanceof Error ? error.message : 'MUSIC_METADATA_UPDATE_FAILED');
    } finally {
      setSavingTrackMetadata(false);
    }
  }
  async function uploadTrackCover(item: MusicDraftRecord, file?: File) {
    if (!file || coverUploadingId) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setLibraryError(interfaceLanguage === 'es' ? 'Elegí una imagen JPG, PNG o WebP de hasta 10 MB.' : 'Choose a JPG, PNG or WebP image up to 10 MB.'); return;
    }
    setCoverUploadingId(item.id); setLibraryError('');
    try {
      const uploaded = await uploadPrivateFile(file);
      if (uploaded.type !== 'image') throw new Error('INVALID_COVER_IMAGE');
      await customFetch('/api/music/library/' + encodeURIComponent(item.id) + '/cover', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coverPath: uploaded.url }), responseType: 'json',
      });
      setLibrary(current => {
        const next = current.map(track => track.id === item.id ? { ...track, coverPath: uploaded.url } : track);
        localStorage.setItem(libraryKey(me.id), JSON.stringify(next));
        return next;
      });
      setTrackMenuId(null);
    } catch (error) { setLibraryError(error instanceof Error ? error.message : 'COVER_UPLOAD_FAILED'); }
    finally { setCoverUploadingId(null); }
  }
  const playableTracks = library.filter(item => item.status === 'saved_audio' && !!item.audioPath);
  async function openLibraryItem(item: MusicDraftRecord) {
    if(loadingSharedId)return;
    setLibraryError('');setPlaybackError('');setSharedTrack(null);setSelectedTrackId(item.id);setTitle(item.title);setPreview(item.prompt);setDurationSeconds(item.durationSeconds);setClipStart(0);
    if(item.status==='saved_audio'){
      audioRef.current?.pause();setFollowGlobal(true);setSavedAudioPath(null);setLocalAudioUrl(null);setSelectedAudioFile(null);setPlayerOpen(true);setLoadingSharedId(item.id);
      try{const queue=libraryFilter==='saved_audio'&&filteredLibrary.some(t=>t.id===item.id)?filteredLibrary:playableTracks;if(!await global.load(item,me.id,queue,false))setPlaybackError('Audio unavailable');}finally{setLoadingSharedId(null);}
      return;
    }
    global.stop();setFollowGlobal(false);audioRef.current?.pause();setElapsed(0);setActualDuration(0);setSavedAudioPath(item.audioPath??null);setLocalAudioUrl(null);setSelectedAudioFile(null);setPlayerOpen(true);
  }
  function skipTrack(direction:-1|1){if(globalSession){global.skip(direction);return;}if(playableTracks.length<2)return;const i=playableTracks.findIndex(t=>t.id===selectedTrackId);void openLibraryItem(playableTracks[(i+direction+playableTracks.length)%playableTracks.length]);}
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [actualDuration, setActualDuration] = useState(0);
  useEffect(()=>{if(!globalSession)return;setSelectedTrackId(globalSession.track.id);setSharedTrack(null);setTitle(globalSession.track.title);setClipStart(0);},[globalSession?.track.id]);
  useEffect(()=>{if(globalSession){setPlaying(global.playing);setElapsed(global.elapsed);setActualDuration(global.duration);}},[globalSession?.track.id,global.playing,global.elapsed,global.duration]);
  useEffect(()=>{if(globalSession&&global.error)setPlaybackError(global.error);},[global.error,globalSession?.track.id]);
  const [clipStart, setClipStart] = useState(0);
  const [clipLength, setClipLength] = useState<15 | 30>(15);
  const clipEnd = Math.min(actualDuration || 0, clipStart + clipLength);
  const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [genre, setGenre] = useState('');
  const [mood, setMood] = useState('');
  const [vocalMode, setVocalMode] = useState<'instrumental' | 'singing'>('instrumental');
  const [singingVoiceId, setSingingVoiceId] = useState<string | null>(null);
  const [voiceConsistency, setVoiceConsistency] = useState('unconfigured');
  const [protectSingingVoice, setProtectSingingVoice] = useState(true);
  const [voiceSample, setVoiceSample] = useState<{name:string;duration:number;size:number;file:File}|null>(null);
  const [voiceSampleError, setVoiceSampleError] = useState('');
  const [voiceCloneConsent, setVoiceCloneConsent] = useState(false);
  const [voiceCloneQuote, setVoiceCloneQuote] = useState<string>('');
  const [voiceCloneQuoteBusy, setVoiceCloneQuoteBusy] = useState(false);
  async function previewVoiceClone(source: 'upload' | 'library') {
    if (!me?.id || !voiceCloneConsent || voiceCloneQuoteBusy) return;
    if (source === 'upload' && (!voiceSample || !voiceSample.file || voiceSample.file.size !== voiceSample.size)) return;
    if (source === 'library' && (!voiceSource || voiceSource.status !== 'saved_audio' || !voiceSource.audioPath?.startsWith('generated/') || voiceSource.durationSeconds < 15 || voiceStart + voiceLength > voiceSource.durationSeconds)) return;
    setVoiceCloneQuoteBusy(true); setVoiceCloneQuote('');
    try {
      const result = await customFetch<{estimatedCostUsd:number;status:string}>('/api/music/voices/clone/quote', {
        method:'POST', headers:{'Content-Type':'application/json'},responseType:'json',
        body:JSON.stringify(source === 'upload'
          ? {characterId:me.id,source,durationSeconds:voiceSample!.duration,
              fileName:voiceSample!.name,fileSizeBytes:voiceSample!.size,consentConfirmed:true}
          : {characterId:voiceSource!.characterId,source,durationSeconds:voiceLength,
              libraryTrackId:voiceSource!.id,consentConfirmed:true})
      });
      setVoiceCloneQuote(result.status === 'preview_only' ? 'USD ' + result.estimatedCostUsd.toFixed(2) + ' · ' + t('La muestra está preparada. La clonación no se ejecutará sin confirmar el costo.') : 'INVALID_QUOTE');
    } catch (error) {setVoiceCloneQuote(error instanceof Error ? error.message : 'QUOTE_UNAVAILABLE');}
    finally {setVoiceCloneQuoteBusy(false);}
  }
  const [voiceSampleUploadBusy,setVoiceSampleUploadBusy] = useState(false);
  const [voiceSampleStorageKey,setVoiceSampleStorageKey] = useState('');
  const [voiceSampleUploadError,setVoiceSampleUploadError] = useState('');
  const [voiceSamplePreflightBusy,setVoiceSamplePreflightBusy] = useState(false);
  const [voiceSamplePreflightStatus,setVoiceSamplePreflightStatus] = useState('');
  const [voiceCloneJobId,setVoiceCloneJobId] = useState('');
  const [voiceCloneJobStatus,setVoiceCloneJobStatus] = useState('');
  const [voiceCloneJobBusy,setVoiceCloneJobBusy] = useState(false);
  async function prepareVoiceCloneJob() {
    if (!me?.id || !voiceSample || !voiceSampleStorageKey || !voiceCloneConsent || voiceCloneJobBusy) return;
    setVoiceCloneJobBusy(true);setVoiceCloneJobStatus('');
    try {
      const result=await customFetch<{jobId:string;status:string;estimatedCostUsd:number}>('/api/music/voices/clone/jobs',{
        method:'POST',headers:{'Content-Type':'application/json'},responseType:'json',
        body:JSON.stringify({characterId:me.id,storageKey:voiceSampleStorageKey,
          durationSeconds:voiceSample.duration,consentConfirmed:true})
      });
      setVoiceCloneJobId(result.jobId);
      setVoiceCloneJobStatus(t('Trabajo de clonación preparado, sin cargo.') + ' · USD ' + result.estimatedCostUsd.toFixed(2));
    } catch(error) {setVoiceCloneJobStatus(error instanceof Error?error.message:'VOICE_CLONE_JOB_PREPARATION_UNAVAILABLE');}
    finally {setVoiceCloneJobBusy(false);}
  }
  async function confirmVoiceCloneCharge() {
    if (!voiceCloneJobId || voiceCloneJobBusy || !voiceCloneConsent) return;
    const agreed=window.confirm(interfaceLanguage === 'en'
      ? 'Cloning this singing voice may charge approximately USD 5. Confirm that you authorize this paid operation?'
      : 'Clonar esta voz cantada puede costar aproximadamente USD 5. ¿Confirmás que autorizás este gasto?');
    if (!agreed) return;
    setVoiceCloneJobBusy(true);setVoiceCloneJobStatus('');
    try {
      const result=await customFetch<{status:string}>('/api/music/voices/clone/jobs/'+encodeURIComponent(voiceCloneJobId)+'/confirm',{
        method:'POST',headers:{'Content-Type':'application/json'},responseType:'json',
        body:JSON.stringify({chargeConfirmed:true,consentConfirmed:true})
      });
      setVoiceCloneJobStatus(t('Estado de clonación')+': '+result.status);
    } catch(error) {setVoiceCloneJobStatus(error instanceof Error?error.message:'VOICE_CLONE_SPENDING_DISABLED');}
    finally {setVoiceCloneJobBusy(false);}
  }
  async function syncVoiceCloneResult() {
    if (!voiceCloneJobId || voiceCloneJobBusy) return;
    setVoiceCloneJobBusy(true);
    try {
      const result=await customFetch<{status:string;vocalId?:string}>('/api/music/voices/clone/jobs/'+encodeURIComponent(voiceCloneJobId)+'/sync',{
        method:'POST',headers:{'Content-Type':'application/json'},body:'{}',responseType:'json'
      });
      setVoiceCloneJobStatus(t('Estado de clonación')+': '+result.status);
      if(result.status==='completed' && result.vocalId) setSingingVoiceId(result.vocalId);
    } catch(error) {setVoiceCloneJobStatus(error instanceof Error?error.message:'VOICE_CLONE_SYNC_UNAVAILABLE');}
    finally {setVoiceCloneJobBusy(false);}
  }
  async function refreshVoiceCloneJob() {
    if (!voiceCloneJobId || voiceCloneJobBusy) return;
    setVoiceCloneJobBusy(true);
    try {
      const result=await customFetch<{job:{status:string;provider_vocal_id?:string|null}}>('/api/music/voices/clone/jobs/'+encodeURIComponent(voiceCloneJobId),{responseType:'json'});
      setVoiceCloneJobStatus(t('Estado de clonación')+': '+result.job.status);
      if (result.job.status==='completed' && result.job.provider_vocal_id) setSingingVoiceId(result.job.provider_vocal_id);
    } catch(error) {setVoiceCloneJobStatus(error instanceof Error?error.message:'VOICE_CLONE_JOB_LOOKUP_UNAVAILABLE');}
    finally {setVoiceCloneJobBusy(false);}
  }
  async function verifyStoredVocalSample() {
    if (!me?.id || !voiceSample || !voiceCloneConsent || !voiceSampleStorageKey || voiceSamplePreflightBusy) return;
    setVoiceSamplePreflightBusy(true);setVoiceSamplePreflightStatus('');setVoiceCloneJobId('');setVoiceCloneJobStatus('');
    try {
      const result=await customFetch<{status:string;estimatedCloneCostUsd:number}>('/api/music/voices/clone/sample/preflight',{
        method:'POST',headers:{'Content-Type':'application/json'},responseType:'json',
        body:JSON.stringify({characterId:me.id,storageKey:voiceSampleStorageKey,durationSeconds:voiceSample.duration,consentConfirmed:true})
      });
      if (result.status !== 'ready_for_confirmation') throw new Error('VOICE_SAMPLE_PREFLIGHT_FAILED');
      setVoiceSamplePreflightStatus(t('Muestra privada verificada y lista para la confirmación de clonación.') + ' · USD ' + result.estimatedCloneCostUsd.toFixed(2));
    } catch(error) {setVoiceSamplePreflightStatus(error instanceof Error?error.message:'VOICE_SAMPLE_PREFLIGHT_FAILED');}
    finally {setVoiceSamplePreflightBusy(false);}
  }
  async function stageVocalSample() {
    if (!me?.id || !voiceSample || !voiceCloneConsent || voiceSampleUploadBusy) return;
    setVoiceSampleUploadBusy(true);setVoiceSampleUploadError('');setVoiceSampleStorageKey('');
    try {
      const params = new URLSearchParams({characterId:me.id,durationSeconds:String(voiceSample.duration)});
      const result = await customFetch<{storageKey:string;status:string}>('/api/music/voices/clone/sample?' + params.toString(),{
        method:'POST',headers:{'Content-Type':voiceSample.file.type === 'audio/wav' ? 'audio/wav' : voiceSample.file.type === 'audio/mp4' || voiceSample.file.name.toLowerCase().endsWith('.m4a') ? 'audio/mp4' : 'audio/mpeg','x-voice-consent':'confirmed'},
        body:voiceSample.file,responseType:'json'
      });
      if (result.status !== 'stored_private') throw new Error('VOICE_SAMPLE_UPLOAD_FAILED');
      setVoiceSampleStorageKey(result.storageKey);
    } catch(error) {setVoiceSampleUploadError(error instanceof Error?error.message:'VOICE_SAMPLE_UPLOAD_FAILED');}
    finally {setVoiceSampleUploadBusy(false);}
  }
  async function prepareVocalSample(file?: File) {
    setVoiceSample(null); setVoiceSampleError('');setVoiceSampleStorageKey('');setVoiceSampleUploadError('');setVoiceSamplePreflightStatus('');
    if (!file) return;
    if (!/\.(mp3|m4a)$/i.test(file.name) || file.size >= 10 * 1024 * 1024) {
      setVoiceSampleError(t('Archivo incompatible o demasiado grande.')); return;
    }
    const url = URL.createObjectURL(file);
    try {
      const duration = await new Promise<number>((resolve, reject) => {
        const audio = document.createElement('audio');
        audio.preload = 'metadata'; audio.onloadedmetadata = () => resolve(audio.duration);
        audio.onerror = () => reject(new Error('AUDIO_METADATA_INVALID')); audio.src = url;
      });
      if (!Number.isFinite(duration) || duration < 15 || duration > 30) {
        setVoiceSampleError(t('Duración incompatible: usá entre 15 y 30 segundos.')); return;
      }
      setVoiceSample({name:file.name,duration,size:file.size,file});
    } catch { setVoiceSampleError(t('Archivo incompatible o demasiado grande.')); }
    finally { URL.revokeObjectURL(url); }
  }
  const [voiceLinkId, setVoiceLinkId] = useState('');
  const [voiceLinkConsent, setVoiceLinkConsent] = useState(false);
  const [voiceLinkBusy, setVoiceLinkBusy] = useState(false);
  const [voiceLinkError, setVoiceLinkError] = useState('');
  async function unlinkSingingVoice() {
    if (!me?.id || voiceLinkBusy || !window.confirm(interfaceLanguage==='es'?'¿Desvincular la voz cantada? No se borrará del proveedor.':'Unlink the singing voice? It will not be deleted from the provider.')) return;
    setVoiceLinkBusy(true); setVoiceLinkError('');
    try {
      await customFetch('/api/music/voices/' + encodeURIComponent(me.id), {method:'DELETE',responseType:'json'});
      setSingingVoiceId(null);
      setVoiceConsistency(voiceConsistency==='both_configured_unverified'?'speech_only':'unconfigured');
    } catch(error) {setVoiceLinkError(error instanceof Error?error.message:t('No se pudo vincular la voz'));}
    finally {setVoiceLinkBusy(false);}
  }
  async function linkExistingSingingVoice() {
    if (!me?.id || !voiceLinkConsent || !/^[a-zA-Z0-9_-]{1,128}$/.test(voiceLinkId) || voiceLinkBusy) return;
    // A character's established singer is not silently replaced.
    const replacing = Boolean(singingVoiceId && singingVoiceId !== voiceLinkId);
    if (replacing && !window.confirm(interfaceLanguage === 'es'
      ? 'Este personaje ya tiene una voz cantada. ¿Querés reemplazarla para las próximas canciones? Las canciones anteriores no cambiarán.'
      : 'This character already has a singing voice. Replace it for future songs? Existing songs will not change.')) return;
    setVoiceLinkBusy(true); setVoiceLinkError('');
    try {
      await customFetch('/api/music/voices', {method:'POST',headers:{'Content-Type':'application/json'},responseType:'json',
        body:JSON.stringify({characterId:me.id,vocalId:voiceLinkId,consentConfirmed:true,replaceExisting:replacing})});
      setSingingVoiceId(voiceLinkId); setVoiceConsistency(voiceConsistency==='speech_only'?'both_configured_unverified':'singing_only'); setVoiceLinkId(''); setVoiceLinkConsent(false);
    } catch (error) { setVoiceLinkError(error instanceof Error ? error.message : t('No se pudo vincular la voz')); }
    finally {setVoiceLinkBusy(false);}
  }
  useEffect(() => {
    let active = true;
    if (!me?.id) return;
    setSingingVoiceId(null);
    customFetch<{vocalId:string|null;consistencyStatus?:string}>('/api/music/voices/' + encodeURIComponent(me.id), {responseType:'json'})
      .then(data => {if(active) {setSingingVoiceId(data.vocalId ?? null);setVoiceConsistency(data.consistencyStatus ?? 'unconfigured');}}).catch(() => {});
    return () => {active = false;};
  }, [me?.id]);
  const [lyrics, setLyrics] = useState('');
  const [instruments, setInstruments] = useState('');
  const [language, setLanguage] = useState('en');
  const [durationSeconds, setDurationSeconds] = useState(120);
  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState('');
  const [preview, setPreview] = useState('');
  const field = 'w-full rounded-xl border border-border bg-card px-3 py-3 text-sm text-foreground outline-none focus:border-primary';
  async function prepare() {
    if (preparing) return;
    setPreparing(true);
    setPrepareError('');
    setPreview('');
    try {
      const result = await customFetch<{ status: string; charged: boolean; request: { prompt: string; music_length_ms: number; force_instrumental: boolean } }>('/api/music/generate/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          durationSeconds,
          title: title.trim(),
          description: description.trim(),
          genre: genre.trim(),
          mood: mood.trim(),
          instruments: instruments.split(',').map(s => s.trim()).filter(Boolean).slice(0, 12),
          language,
          vocalMode,
          lyrics: vocalMode === 'singing' ? lyrics : '',
        }),
        responseType: 'json',
      });
      if (result.charged || result.status !== 'dry_run') throw new Error(t("La preparación devolvió un estado inesperado."));
      setPreview(result.request.prompt);
      saveDraft({ id: crypto.randomUUID(), title: title.trim(), prompt: result.request.prompt, characterId: me.id, createdAt: new Date().toISOString(), durationSeconds, status: 'draft' });
      setElapsed(0);
      setPlaying(false);
      setPlayerOpen(false);
      setGenerationStatus(interfaceLanguage === 'es' ? 'Prompt preparado sin cargos. Para crear audio real, usá Generar canción de prueba.' : 'Prompt prepared at no cost. To create real audio, use Generate test track.');
    } catch (err) {
      setPrepareError(err instanceof Error ? err.message : t("No se pudo preparar la canción."));
    } finally {
      setPreparing(false);
    }
  }
  async function generatePaidTest() {
    if (generating || !paidTestEnabled) return;
    if (vocalMode === 'singing' && !singingVoiceId && !protectSingingVoice && !window.confirm(t('Todavía no hay voz cantada vinculada. ¿Querés generar con una voz nueva?'))) return;
    if (!window.confirm(interfaceLanguage === 'es'
      ? 'Esta prueba enviará una solicitud paga a fal.ai y consumirá una generación. ¿Continuar?'
      : 'This test submits a paid request to fal.ai and uses one generation. Continue?')) return;
    setGenerating(true); setGenerationStatus('');
    try {
      const result = await customFetch<{jobId:string}>('/api/music/generate', {
        method:'POST', headers:{'Content-Type':'application/json'}, responseType:'json',
        body:JSON.stringify({ characterId:me.id, requireConfiguredVoice: vocalMode === 'singing' && protectSingingVoice, durationSeconds, title:title.trim(),
          description:description.trim(), genre:genre.trim(), mood:mood.trim(),
          instruments:instruments.split(',').map(v => v.trim()).filter(Boolean).slice(0,12),
          language, vocalMode, lyrics:vocalMode === 'singing' ? lyrics : '' }),
      });
      setGenerationJob(result.jobId);
      setGenerationStatus(interfaceLanguage === 'es' ? 'Generación enviada. Revisá el estado abajo.' : 'Generation submitted. Check status below.');
    } catch (error) {
      setGenerationStatus(error instanceof Error ? error.message : 'Music generation failed');
    } finally { setGenerating(false); }
  }
  async function refreshGeneration() {
    if (!generationJob) return;
    try {
      const result = await customFetch<{status:string}>('/api/music/generation/' + encodeURIComponent(generationJob) + '/sync',
        {method:'POST',responseType:'json'});
      setGenerationStatus(result.status === 'COMPLETED'
        ? (interfaceLanguage === 'es' ? '¡Canción lista! Abrí Mi biblioteca para escucharla.' : 'Track ready! Open My library to listen.')
        : 'Estado: ' + result.status);
      if (result.status === 'COMPLETED') window.location.reload();
    } catch (error) { setGenerationStatus(error instanceof Error ? error.message : 'Could not update generation'); }
  }
  const trackEditor = editingTrackId && <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/75" onClick={() => !savingTrackMetadata && !aligningLyrics && setEditingTrackId(null)}>
        <form onSubmit={event => { event.preventDefault(); void saveTrackMetadata(); }} onClick={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={mt("Editar créditos de la canción","Edit song credits")} className="max-h-[85dvh] overflow-y-auto w-full max-w-xl space-y-5 rounded-t-3xl border border-border bg-[#252327] px-5 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-5">
          <div className="flex items-center justify-between"><h2 className="font-semibold">{mt("Editar canción","Edit song")}</h2><button type="button" disabled={savingTrackMetadata} onClick={() => setEditingTrackId(null)} aria-label={mt("Cerrar","Close")}><X className="h-5 w-5" /></button></div>
          <label className="block space-y-2 text-sm"><span>{mt("Título","Title")}</span><input required maxLength={120} value={editTrackTitle} onChange={event => setEditTrackTitle(event.target.value)} className="w-full rounded-xl border border-border bg-secondary px-4 py-3" /></label>
          <label className="block space-y-2 text-sm"><span>{mt("Artista","Artist")}</span><input required maxLength={120} value={editArtistName} onChange={event => setEditArtistName(event.target.value)} placeholder="Pretty Violence" className="w-full rounded-xl border border-border bg-secondary px-4 py-3" /></label>
          {([{key:'lyrics',es:'Letra (texto o LRC con tiempos)',en:'Lyrics (text or timed LRC)',max:15000},{key:'about',es:'Acerca de esta canción',en:'About this song',max:3000},{key:'credits',es:'Créditos y colaboradores',en:'Credits and contributors',max:3000},{key:'trivia',es:'Trivia musical',en:'Music trivia',max:2000}] as const).filter(field=>!editSection||field.key===editSection).map(field=><label key={field.key} className="block space-y-2 text-sm"><span>{mt(field.es,field.en)}</span><textarea autoFocus={editSection===field.key} rows={field.key==='lyrics'?7:3} maxLength={field.max} value={editDetails[field.key]} onChange={event=>setEditDetails(prev=>({...prev,[field.key]:event.target.value}))} className="w-full rounded-xl border border-border bg-secondary px-4 py-3" /></label>)}
          {(!editSection||editSection==='lyrics')&&<button type="button" disabled={aligningLyrics||!editDetails.lyrics.trim()} onClick={()=>void alignLyrics()} className="w-full rounded-xl border border-primary px-4 py-3 text-sm font-semibold text-primary disabled:opacity-50">{aligningLyrics?(mt("Analizando audio…","Analyzing audio…")):(mt("Sincronizar letra con el audio","Sync lyrics to audio"))}</button>}{alignmentNote&&<p role="status" className="text-xs text-muted-foreground">{alignmentNote}</p>}
          <p className="text-xs text-muted-foreground">{mt("Para sincronizar la letra, usá una marca [00:15.50] al inicio de cada línea. El texto sin marcas no se sincroniza automáticamente.","Use a [00:15.50] timestamp at the start of each lyric line to synchronize. Plain text is not automatically synced.")}</p>
          {libraryError && <p role="alert" className="text-sm text-destructive">{libraryError}</p>}
          <p className="text-xs text-muted-foreground">{mt("Solo cambia los créditos visibles. El audio y su propietario permanecen iguales.","Only visible credits change. Audio and ownership remain unchanged.")}</p>
          <button type="submit" disabled={savingTrackMetadata || aligningLyrics || !editTrackTitle.trim() || !editArtistName.trim()} className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-40">{savingTrackMetadata ? (mt("Guardando…","Saving…")) : (mt("Guardar cambios","Save changes"))}</button>
        </form>
      </div>;
  const artistEditor=artistEdit&&<div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/75" onClick={()=>!artistSaving&&setArtistEdit(null)}><form onClick={event=>event.stopPropagation()} onSubmit={event=>{event.preventDefault();void saveArtistProfile();}} className="max-h-[85dvh] w-full max-w-xl space-y-4 overflow-y-auto rounded-t-3xl bg-[#252327] p-5 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] text-white" role="dialog" aria-modal="true"><div className="flex items-center justify-between"><h2 className="font-bold">{mt("Editar artista","Edit artist")} · {artistEdit.artistName||me.name}</h2><button type="button" disabled={artistSaving} onClick={()=>setArtistEdit(null)}><X/></button></div><label className="block space-y-2 text-sm"><span>{mt("Biografía","Biography")}</span><textarea autoFocus rows={5} maxLength={3000} value={artistEditBio} onChange={event=>setArtistEditBio(event.target.value)} className="w-full rounded-xl bg-white/10 p-3"/></label><label className="block rounded-xl border border-white/25 p-3 text-sm">{artistEditFile?.name||(mt("Subir logo de la banda","Upload band logo"))}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={artistSaving} className="block mt-2 w-full text-xs" onChange={event=>{const file=event.target.files?.[0];if(file&&file.size<=10*1024*1024&&['image/jpeg','image/png','image/webp'].includes(file.type)){setArtistEditFile(file);setArtistError('');}else if(file)setArtistError('JPG / PNG / WebP · max 10 MB');}}/></label>{artistEditLogo&&<button type="button" className="text-xs text-violet-300" onClick={()=>{setArtistEditLogo(null);setArtistEditFile(null);}}>{mt("Quitar logo","Remove logo")}</button>}<p className="text-xs text-white/65">{mt("Se reutiliza en todas las canciones de este artista.","Reused across all songs by this artist.")}</p>{artistError&&<p role="alert" className="text-red-300 text-sm">{artistError}</p>}<button type="submit" disabled={artistSaving} className="w-full rounded-xl bg-primary p-3 font-semibold text-primary-foreground disabled:opacity-50">{artistSaving?'…':mt("Guardar artista","Save artist")}</button></form></div>;
  function renderMusicScreen(){
  if (musicAccess === 'active' && playerOpen) return <div className="relative flex min-h-[100dvh] flex-col overflow-x-hidden bg-[#100d12] px-6 pb-[calc(env(safe-area-inset-bottom,0px)+42px)] pt-[calc(env(safe-area-inset-top,0px)+22px)] text-white">
    <div className="pointer-events-none absolute inset-x-0 top-0 h-[100dvh] overflow-hidden" aria-hidden="true">
      {coverUrl && <div className="absolute inset-0 bg-cover bg-center opacity-75 scale-105" style={{ backgroundImage: `url("${coverUrl}")` }} />}
      <div className="absolute inset-0 bg-gradient-to-b from-[#100d12]/35 via-[#100d12]/60 to-[#100d12]/95" />
    </div>
    <header className="relative z-10 flex items-center justify-between">
      <button type="button" onClick={() => { const a=activeAudio();if(a?.dataset.clipPreview==='true'){a.pause();delete a.dataset.clipPreview;delete a.dataset.clipEnd;}setPlayerOpen(false); }} aria-label={t("Volver al estudio")} className="grid h-11 w-11 place-items-center"><ChevronDown className="h-7 w-7" /></button>
      <span className="text-center text-sm font-semibold">ECHO Music · {loadingSharedId?(mt("Cargando audio…","Loading audio…")):selectedTrack?.status==='saved_audio'||audioUrl?(playing?t("Reproduciendo"):(mt("Canción","Track"))):t("Preparada")}</span>
      <button type="button" onClick={() => setPlayerOptionsOpen(true)} aria-label={mt("Más opciones","More options")} className="grid h-11 w-11 place-items-center"><MoreHorizontal className="h-6 w-6" /></button>
    </header>
    <div className="relative z-10 mx-auto flex w-full max-w-lg flex-col justify-start gap-6 pb-8 pt-8">
      {coverUrl ? <img src={coverUrl} alt={t("Portada de ")+title} className="mx-auto h-auto w-auto max-w-full max-h-[46dvh] rounded-sm object-contain shadow-2xl" onError={()=>{if(selectedTrack?.coverPath)setCoverLoadError(true);}}/>:selectedTrack?.coverPath?<div className="mx-auto grid aspect-square w-full max-w-[240px] place-items-center rounded-xl bg-white/5"><Music2 className="h-10 w-10 text-white/50"/><p className="text-xs text-white/60">{coverLoadError?(mt("No se pudo cargar la portada","Artwork unavailable")):(mt("Cargando portada…","Loading cover…"))}</p></div>:null}{coverLoadError&&selectedTrackId&&<button type="button" onClick={()=>setCoverRetry(n=>n+1)} className="mx-auto text-xs text-violet-300">{mt("Reintentar portada","Retry artwork")}</button>}
      <div><h1 className="text-2xl font-bold">{title}</h1><p className="mt-1 text-sm text-white/70">{currentArtist} · ECHO Music</p></div>
      <div>
        <input type="range" min={0} max={Math.max(actualDuration, 1)} step={0.1} value={Math.min(elapsed, Math.max(actualDuration, 1))} disabled={!audioUrl || !actualDuration} onChange={event => { const audio = activeAudio(); if (audio) { audio.currentTime = Number(event.target.value); setElapsed(audio.currentTime); } }} aria-label={t("Progreso de la canción")} className="w-full accent-white disabled:opacity-40" />
        <div className="mt-1 flex justify-between text-xs text-white/65"><span>{formatTime(elapsed)}</span><span>{audioUrl && actualDuration ? formatTime(actualDuration) : '--:--'}</span></div>
        {playbackError&&<div role="alert" className="mt-3 rounded-xl bg-black/50 p-3 text-sm"><p>{mt("No se pudo cargar el audio.","Could not load audio.")} {playbackError}</p>{selectedTrackId&&selectedTrack&&<button type="button" className="mt-2 rounded-full border border-white/40 px-4 py-2" onClick={()=>void openLibraryItem(selectedTrack)}>{mt("Reintentar","Retry")}</button>}</div>}
        <div className="mt-6 flex items-center justify-between gap-2">
          <button type="button" onClick={() => {setShuffleTracks(value => !value);global.setShuffle(!global.shuffle);}} aria-label={mt("Aleatorio","Shuffle")} aria-pressed={globalSession?global.shuffle:shuffleTracks} className={(globalSession?global.shuffle:shuffleTracks) ? 'text-[#e3a0b6]' : 'text-white/65'}><Shuffle className="h-5 w-5" /></button>
          <button type="button" disabled={playableTracks.length < 2} onClick={() => skipTrack(-1)} aria-label={mt("Canción anterior","Previous track")} className="disabled:opacity-30"><SkipBack className="h-7 w-7 fill-current" /></button>
          <button type="button" disabled={!audioUrl} onClick={() => { const audio = activeAudio(); if (!audio) return; if (audio.paused) void audio.play().catch(error => {setPlaying(false);setPlaybackError(error instanceof Error?error.message:'PLAYBACK_FAILED');}); else audio.pause(); }} aria-label={playing ? t("Pausar") : t("Reproducir")} className="grid h-16 w-16 place-items-center rounded-full bg-white text-black disabled:opacity-40">{playing ? <Pause className="h-8 w-8 fill-current" /> : <Play className="ml-1 h-8 w-8 fill-current" />}</button>
          <button type="button" disabled={playableTracks.length < 2} onClick={() => skipTrack(1)} aria-label={mt("Siguiente canción","Next track")} className="disabled:opacity-30"><SkipForward className="h-7 w-7 fill-current" /></button>
          <button type="button" onClick={() => {setRepeatTrack(value => !value);global.setRepeat(!global.repeat);}} aria-label={mt("Repetir canción","Repeat track")} aria-pressed={globalSession?global.repeat:repeatTrack} className={(globalSession?global.repeat:repeatTrack) ? 'text-[#e3a0b6]' : 'text-white/65'}><Repeat2 className="h-5 w-5" /></button>
        </div>
      </div>
    </div>
    {selectedTrack && <div className="relative z-10 mx-auto w-full max-w-lg"><MusicTrackDetails key={selectedTrack.id} details={selectedTrack.trackDetails} title={selectedTrack.title} dnaImage={dnaImage} dnaArtistAvatar={bandAvatarUrl} editDna={selectedTrackId&&selectedTrack.characterId===me.id?()=>{setDnaError('');setDnaEditorOpen(true);}:undefined} syncLyrics={selectedTrackId&&selectedTrack.characterId===me.id&&selectedTrack.trackDetails?.lyrics?()=>void syncSavedLyrics(selectedTrack):undefined} syncing={playerSync?.id===selectedTrack.id&&playerSync.busy} syncNote={playerSync?.id===selectedTrack.id?playerSync.note:''} contributorImage={contributorImage} artist={currentArtist} cover={artistLogoUrl} artistBio={selectedTrack.artistBio??profileTrack?.artistBio??selectedTrack.trackDetails?.artistBio} editArtist={selectedTrackId&&selectedTrack.characterId===me.id&&library.some(item=>item.id===selectedTrackId)?()=>startArtistEdit(selectedTrack):undefined} elapsed={elapsed} seek={time=>{const a=activeAudio();if(a&&Number.isFinite(a.duration)){a.currentTime=Math.min(time,a.duration);setElapsed(a.currentTime);}}} es={interfaceLanguage==='es'} edit={selectedTrackId&&selectedTrack.characterId===me.id&&library.some(item=>item.id===selectedTrackId)?section=>{setPlayerOptionsOpen(false);startEditingTrack(selectedTrack,section??null);}:undefined} related={library.filter(item=>item.id!==selectedTrack.id&&item.status==='saved_audio'&&(item.artistName||me.name)===currentArtist)} onRelated={id=>{const track=library.find(item=>item.id===id);if(track)void openLibraryItem(track);}} /></div>}
    {trackEditor}{artistEditor}
    {dnaEditorOpen&&selectedTrackId&&<div className="fixed inset-0 z-[135] flex items-end justify-center bg-black/75" onClick={()=>!dnaBusy&&setDnaEditorOpen(false)}><section role="dialog" aria-modal="true" aria-label="Song DNA" onClick={event=>event.stopPropagation()} className="max-h-[85dvh] w-full max-w-xl space-y-4 overflow-y-auto rounded-t-3xl bg-[#252327] p-5 pb-[calc(env(safe-area-inset-bottom,0px)+24px)]"><div className="flex items-center justify-between"><h2 className="text-lg font-bold">{mt("Editar fotos de Song DNA","Edit Song DNA photos")}</h2><button type="button" disabled={!!dnaBusy} onClick={()=>setDnaEditorOpen(false)}><X/></button></div><p className="text-sm text-white/65">{mt("Estas fotos son exclusivas de esta canción. No cambian los perfiles ni el logo de la banda.","Photos are specific to this song and do not change profiles or the band logo.")}</p>{dnaNames.map((name,i)=>{const custom=dnaImage(name),image=custom||(i===0?bandAvatarUrl:contributorImage(name));return <div key={name} className="flex gap-3 items-center border-b border-white/10 pb-3"><div className="h-16 w-16 shrink-0 overflow-hidden rounded-full bg-white/10 grid place-items-center">{image?<img src={image} alt={name} className="h-full w-full object-cover"/>:<span>{name.charAt(0)}</span>}</div><div className="min-w-0 flex-1"><p className="font-semibold text-sm">{name}</p><label className="mt-2 block cursor-pointer text-xs text-violet-300">{dnaBusy===name?(mt("Guardando…","Saving…")):(mt("Cambiar foto","Change photo"))}<input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" disabled={!!dnaBusy} onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void saveDnaPortrait(name,file);}}/></label>{selectedTrack?.dnaPortraits?.[name.trim().toLowerCase()]&&<button type="button" disabled={!!dnaBusy} onClick={()=>void saveDnaPortrait(name,null)} className="mt-2 text-xs text-white/60">{mt("Restaurar foto original","Restore default photo")}</button>}</div></div>;})}{dnaError&&<p role="alert" className="text-red-300 text-sm">{dnaError}</p>}<button type="button" disabled={!!dnaBusy} onClick={()=>setDnaEditorOpen(false)} className="w-full rounded-xl bg-primary p-3 font-semibold text-primary-foreground">{mt("Listo","Done")}</button></section></div>}
    {playerOptionsOpen && <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/70" onClick={() => setPlayerOptionsOpen(false)}>
      <section role="dialog" aria-modal="true" aria-label={mt("Opciones del reproductor","Player options")} onClick={event => event.stopPropagation()} className="w-full max-w-xl rounded-t-3xl border border-white/15 bg-[#252126] px-5 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-3 shadow-2xl">
        <div className="mx-auto mb-5 h-1 w-12 rounded-full bg-white/30" />
        <div className="mb-4 flex items-center justify-between"><p className="truncate text-base font-semibold">{title}</p><button type="button" onClick={() => setPlayerOptionsOpen(false)} aria-label={mt("Cerrar","Close")} className="grid h-10 w-10 place-items-center"><X className="h-5 w-5" /></button></div>
        <div className="max-h-[65dvh] space-y-4 overflow-y-auto pb-2">
      {selectedAudioFile && !savedAudioPath && <button type="button" disabled={savingAudio} onClick={() => void saveCurrentAudio()} className="rounded-xl bg-white px-4 py-3 text-sm font-semibold text-black disabled:opacity-50">{savingAudio ? t("Guardando en almacenamiento privado…") : t("Guardar este audio en ECHO")}</button>}
      {savedAudioPath && <p className="text-center text-xs text-white/70">{t("Audio guardado en almacenamiento privado. Aparece en tu biblioteca de este dispositivo.")}</p>}
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/25 p-3 text-sm font-semibold"><Upload className="h-4 w-4" /> {t("Probar con un audio propio")}<input type="file" accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac,audio/webm" className="sr-only" onChange={event => { importAudio(event.target.files?.[0]); event.target.value = ''; }} /></label>
      {localAudioError && <p role="alert" className="text-sm text-red-200">{localAudioError}</p>}
      {audioUrl && !savedAudioPath && selectedTrack?.status !== 'saved_audio' && <p className="text-center text-xs text-white/60">{t("Audio local de prueba: no se guarda hasta que elijas guardarlo.")}</p>}
      {!audioUrl && <div className="rounded-xl border border-white/20 bg-white/10 p-4 text-center text-sm"><LockKeyhole className="mx-auto mb-2 h-5 w-5" />{t("Esto es una vista previa del prompt, no una canción generada. Volvé al estudio y tocá «Generar canción de prueba» para solicitar audio real mediante Mureka.")}</div>}
      <details className="rounded-xl border border-white/15 p-3 text-sm"><summary className="cursor-pointer font-semibold">{t("Elegir fragmento para compartir")}</summary><div className="mt-3">{audioUrl && actualDuration > 0 && <section className="rounded-xl border border-white/20 bg-white/10 p-4 space-y-3">
        <p className="text-sm font-semibold">{t("Elegir fragmento para compartir")}</p>
        <div className="flex gap-2">{([15, 30] as const).map(seconds => <button key={seconds} type="button" onClick={() => { setClipLength(seconds); setClipStart(start => Math.min(start, Math.max(0, actualDuration - seconds))); }} className={`rounded-full px-4 py-2 text-sm ${clipLength === seconds ? 'bg-white text-black' : 'border border-white/30'}`}>{seconds} s</button>)}</div>
        <input type="range" aria-label={t("Inicio del fragmento")} min={0} max={Math.max(0, actualDuration - Math.min(clipLength, actualDuration))} step={1} value={clipStart} onChange={event => { const next = Number(event.target.value); setClipStart(next); const a=activeAudio();if(a)a.currentTime=next; setElapsed(next); }} className="w-full accent-white" />
        <p className="text-xs text-white/70">{t("Fragmento: ")}{formatTime(clipStart)} – {formatTime(clipEnd)}. {t("Los fragmentos de canciones publicadas se pueden adjuntar desde Crear publicación o historia.")}</p>
        <button type="button" onClick={() => { const a=activeAudio();if(a){a.currentTime=clipStart;a.dataset.clipPreview='true';a.dataset.clipEnd=String(clipEnd);} setElapsed(clipStart); void activeAudio()?.play().catch(() => setPlaying(false)); }} className="rounded-lg border border-white/30 px-3 py-2 text-xs font-semibold">{t("Escuchar fragmento")}</button>
      </section>}</div></details>
      <details className="rounded-xl bg-white/5 p-4 text-xs text-white/75"><summary className="cursor-pointer font-semibold">{t("Ver prompt preparado")}</summary><p className="mt-3 whitespace-pre-wrap">{preview}</p></details>
        </div>
      </section>
    </div>}

  </div>;
  if (musicAccess !== 'active') return <div>
    <TopBar title="ECHO Music" onBack={back} />
    <main className="mx-auto max-w-xl px-5 py-10">
      {musicAccess === 'loading' ? <p className="text-center text-muted-foreground">{interfaceLanguage === 'es' ? 'Comprobando tu suscripción…' : 'Checking your subscription…'}</p>
      : musicAccess === 'error' ? <div className="rounded-2xl border border-border p-6 text-center">
          <h2 className="text-lg font-bold">{interfaceLanguage === 'es' ? 'No pudimos comprobar tu acceso' : 'Could not verify your access'}</h2>
          <p className="mt-2 text-sm text-muted-foreground">{interfaceLanguage === 'es' ? 'Probá nuevamente en unos minutos.' : 'Please try again shortly.'}</p>
          <button className="mt-4 rounded-xl bg-primary px-5 py-3 text-primary-foreground" onClick={() => window.location.reload()}>{interfaceLanguage === 'es' ? 'Reintentar' : 'Retry'}</button>
        </div>
      : <section className="rounded-3xl border border-border bg-card p-7 text-center shadow-sm">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10"><Music2 className="h-8 w-8 text-primary" /></div>
          <h1 className="text-3xl font-bold tracking-tight">ECHO Music</h1>
          <p className="mt-3 text-muted-foreground">{interfaceLanguage === 'es'
            ? 'Convertí tus ideas en canciones originales con inteligencia artificial. Creá música para tus personajes, guardala en tu biblioteca y compartila en ECHO.'
            : 'Turn your ideas into original AI-generated songs. Create music for your characters, save it to your library and share it on ECHO.'}</p>
          <div className="mt-6 rounded-2xl bg-secondary/60 p-5 text-left text-sm">
            <p className="font-semibold">{interfaceLanguage === 'es' ? 'Incluye:' : 'Includes:'}</p>
            <ul className="mt-3 list-inside list-disc space-y-2 text-muted-foreground">
              <li>{interfaceLanguage === 'es' ? '10 canciones manuales por mes' : '10 manual songs per month'}</li>
              <li>{interfaceLanguage === 'es' ? '1 canción autónoma por mes' : '1 autonomous song per month'}</li>
              <li>{interfaceLanguage === 'es' ? 'Biblioteca privada y canciones compartidas' : 'Private library and shared songs'}</li>
              <li>{interfaceLanguage === 'es' ? 'Música en publicaciones, historias y chats' : 'Music in posts, stories and chats'}</li>
            </ul>
          </div>
          <p className="mt-6 text-3xl font-bold">US$9.99 <span className="text-sm font-normal text-muted-foreground">/ {interfaceLanguage === 'es' ? 'mes' : 'month'}</span></p>
          <button type="button" onClick={() => { window.location.href = '/settings/subscriptions'; }}
            className="mt-5 w-full rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground">
            {interfaceLanguage === 'es' ? 'Ver suscripción a ECHO Music' : 'View ECHO Music subscription'}
          </button>
          <p className="mt-3 text-xs text-muted-foreground">{interfaceLanguage === 'es'
            ? 'Los pagos de ECHO Music todavía no están habilitados. No se realizará ningún cobro.'
            : 'ECHO Music payments are not enabled yet. No charge will be made.'}</p>
        </section>}
    </main>
  </div>;
  return <div><TopBar title="ECHO Music Studio" onBack={back} /><main className="mx-auto max-w-2xl space-y-5 px-4 pb-40 pt-5">
    {paidTestEnabled && <section className="rounded-2xl border border-primary/40 bg-card p-4">
      <h2 className="text-base font-semibold">{interfaceLanguage === 'es' ? 'Prueba de generación Mureka' : 'Mureka generation test'}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{interfaceLanguage === 'es' ? 'Prueba única para la fundadora. Una solicitud paga, con confirmación antes de enviarla.' : 'One-time founder test. One paid request, with confirmation.'}</p>
      <button type="button" disabled={generating || !title.trim() || !description.trim()} onClick={() => void generatePaidTest()} className="mt-3 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">
        {generating ? '…' : (interfaceLanguage === 'es' ? 'Generar canción de prueba' : 'Generate test track')}
      </button>
      {generationJob && <button type="button" onClick={() => void refreshGeneration()} className="ml-2 rounded-xl border border-border px-4 py-3 text-sm">{interfaceLanguage === 'es' ? 'Actualizar estado' : 'Refresh status'}</button>}
      {generationStatus && <p role="status" className="mt-2 text-sm">{generationStatus}</p>}
    </section>}
    <nav aria-label={t("Secciones de ECHO Music")} className="grid grid-cols-2 gap-2 rounded-2xl bg-secondary/60 p-1">
      <button type="button" onClick={() => setStudioTab('create')} className={`flex min-h-12 items-center justify-center gap-2 rounded-xl text-sm font-semibold ${studioTab === 'create' ? 'bg-card shadow-sm' : 'text-muted-foreground'}`}><WandSparkles className="h-4 w-4" /> {t("Crear música")}</button>
      <button type="button" onClick={() => setStudioTab('library')} className={`flex min-h-12 items-center justify-center gap-2 rounded-xl text-sm font-semibold ${studioTab === 'library' ? 'bg-card shadow-sm' : 'text-muted-foreground'}`}><Library className="h-4 w-4" /> {t("Mi biblioteca")}</button>
    </nav>
    {studioTab === 'library' ? <section className="space-y-5">
      <header className="space-y-4 pt-2">
        <div className="flex items-center gap-3"><Disc3 className="h-8 w-8 text-primary" /><div><h1 className="text-3xl font-bold tracking-tight">{t("Mi biblioteca")}</h1><p className="mt-1 text-sm text-muted-foreground">{library.filter(item => item.status === 'saved_audio').length} {t("canciones guardadas")} · {library.filter(item => item.status === 'draft').length} {t("borradores")}</p></div></div>
        <button type="button" onClick={() => { setImportTrackOpen(true); setImportTrackError(''); }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground"><Upload className="h-4 w-4" />{interfaceLanguage === 'es' ? '+ Subir canción' : '+ Upload track'}</button>
        <input type="search" value={librarySearch} onChange={event => setLibrarySearch(event.target.value)} placeholder={interfaceLanguage === 'es' ? 'Buscar en mi biblioteca' : 'Search my library'} aria-label={interfaceLanguage === 'es' ? 'Buscar en mi biblioteca' : 'Search my library'} className="w-full rounded-xl border border-border bg-secondary/60 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-primary" />
      </header>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setLibraryFilter('saved_audio')} className={`rounded-xl px-3 py-3 text-sm font-semibold ${libraryFilter === 'saved_audio' ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}>{t("Canciones guardadas")}</button>
        <button type="button" onClick={() => setLibraryFilter('draft')} className={`rounded-xl px-3 py-3 text-sm font-semibold ${libraryFilter === 'draft' ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}>{t("Borradores")}</button>
      </div>
      {libraryFilter==='saved_audio'&&<section className="space-y-3 rounded-2xl border border-border bg-card/60 p-3"><div className="flex gap-1 rounded-full bg-secondary/70 p-1">{(['all','favorites','playlists'] as const).map((v,i)=><button key={v} aria-pressed={collectionView===v} className={'flex-1 rounded-full px-2 py-2 text-xs '+(collectionView===v?'bg-card font-semibold shadow-sm':'text-muted-foreground')} onClick={()=>{setCollectionView(v);setPlaylistId('');}}>{interfaceLanguage==='es'?['Todas','Favoritas','Playlists'][i]:['All','Favorites','Playlists'][i]}</button>)}</div>{collection.error&&<p role="alert" className="text-xs text-destructive">{collection.error}</p>}{collectionView==='playlists'&&!playlist&&<><form className="flex gap-2" onSubmit={e=>{e.preventDefault();const name=playlistName.trim();if(!name)return;const id=crypto.randomUUID();void collection.change({action:'create',id,name}).then(ok=>{if(ok){setPlaylistId(id);setPlaylistName('');}});}}><input className="min-w-0 flex-1 rounded-xl bg-secondary px-3 py-2 text-sm" placeholder={mt('Nueva playlist','New playlist')} maxLength={80} value={playlistName} onChange={e=>setPlaylistName(e.target.value)}/><button disabled={!collection.ready||collection.busy||!playlistName.trim()} aria-label={mt('Crear playlist','Create playlist')} className="rounded-full bg-primary p-3 text-primary-foreground disabled:opacity-40"><Plus size={18}/></button></form>{collection.value.playlists.map(p=><button key={p.id} className="flex w-full items-center gap-3 rounded-xl bg-secondary/50 p-3 text-left" onClick={()=>setPlaylistId(p.id)}><ListMusic size={22}/><span className="flex-1"><strong className="block text-sm">{p.name}</strong><span className="text-xs text-muted-foreground">{p.trackIds.length} {mt('canciones','tracks')}</span></span></button>)}</>}{playlist&&collectionView==='playlists'&&<div className="flex items-center gap-2"><button className="min-w-0 flex-1 truncate text-left text-sm font-semibold" onClick={()=>setPlaylistId('')}>‹ {playlist.name}</button><button disabled={collection.busy} aria-label={mt('Renombrar playlist','Rename playlist')} onClick={()=>{const name=window.prompt(mt('Nombre de la playlist','Playlist name'),playlist.name)?.trim();if(name&&name.length<=80)void collection.change({action:'rename',id:playlist.id,name});}}>{mt('Renombrar','Rename')}</button><button disabled={collection.busy} aria-label={mt('Eliminar playlist','Delete playlist')} onClick={()=>{if(window.confirm(mt('¿Eliminar solo la playlist?','Delete only the playlist?')))void collection.change({action:'delete',id:playlist.id}).then(ok=>{if(ok)setPlaylistId('');});}}><Trash2 size={18}/></button></div>}</section>}
      {importTrackOpen && <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/75" onClick={() => !importTrackBusy && setImportTrackOpen(false)}>
        <section role="dialog" aria-modal="true" aria-label={interfaceLanguage === 'es' ? 'Subir canción' : 'Upload track'} onClick={event => event.stopPropagation()} className="w-full max-w-xl space-y-4 rounded-t-3xl border border-border bg-[#252327] px-5 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-5">
          <div className="flex items-center justify-between"><h2 className="font-semibold">{interfaceLanguage === 'es' ? 'Subir canción a mi biblioteca' : 'Upload to my library'}</h2><button type="button" disabled={importTrackBusy} onClick={() => setImportTrackOpen(false)} aria-label="Cerrar"><X className="h-5 w-5" /></button></div>
          <input ref={importTrackFileRef} type="file" accept=".mp3,.wav,audio/mpeg,audio/wav,audio/x-wav,audio/vnd.wave" className="sr-only" onChange={event => { selectLibraryAudio(event.target.files?.[0]); event.target.value = ''; }} />
          <button type="button" disabled={importTrackBusy} onClick={() => importTrackFileRef.current?.click()} className="w-full rounded-xl border border-dashed border-border p-4 text-sm">{importTrackFile ? importTrackFile.name : (interfaceLanguage === 'es' ? 'Elegir WAV o MP3 desde Archivos' : 'Choose WAV or MP3 from Files')}</button>
          <p className="text-xs text-muted-foreground">{interfaceLanguage === 'es' ? 'Máximo 50 MB por archivo. Privada por defecto. No consume créditos de generación.' : 'Maximum 50 MB per file. Private by default. No generation credits used.'}</p>
          <label className="block space-y-2 text-sm"><span>{interfaceLanguage === 'es' ? 'Título' : 'Title'}</span><input value={importTrackTitle} maxLength={120} onChange={event => setImportTrackTitle(event.target.value)} className="w-full rounded-xl border border-border bg-secondary px-4 py-3" /></label>
          <label className="block space-y-2 text-sm"><span>{interfaceLanguage === 'es' ? 'Artista' : 'Artist'}</span><input value={importTrackArtist} maxLength={120} onChange={event => setImportTrackArtist(event.target.value)} className="w-full rounded-xl border border-border bg-secondary px-4 py-3" /></label>
          {importTrackError && <p role="alert" className="text-sm text-destructive">{importTrackError}</p>}
          <button type="button" disabled={!importTrackFile || !importTrackTitle.trim() || importTrackBusy} onClick={() => void saveImportedLibraryAudio()} className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-50">{importTrackBusy ? (interfaceLanguage === 'es' ? 'Subiendo…' : 'Uploading…') : (interfaceLanguage === 'es' ? 'Guardar canción privada' : 'Save private track')}</button>
        </section>
      </div>}
      {libraryError && <p role="alert" className="text-sm text-destructive">{libraryError}</p>}
      {filteredLibrary.length === 0 ? <div className="rounded-2xl border border-dashed border-border p-8 text-center"><Music2 className="mx-auto h-10 w-10 text-muted-foreground" /><p className="mt-3 font-semibold">{libraryFilter === 'saved_audio' ? t("Todavía no guardaste canciones") : t("Todavía no tenés borradores")}</p><p className="mt-2 text-sm text-muted-foreground">{libraryFilter === 'saved_audio' ? t("Probá con un audio propio y guardalo en ECHO.") : t("Prepará una canción con un prompt para verla acá.")}</p><button type="button" onClick={() => setStudioTab('create')} className="mt-4 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground">{t("Ir al estudio")}</button></div> : <div className="space-y-3">{filteredLibrary.map(item => <article key={item.id} className="flex items-center gap-3 border-b border-border/60 py-3">
        <button type="button" onClick={() => void openLibraryItem(item)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-md bg-secondary">{coverFor(item) ? <img src={coverFor(item)} alt="" className="h-full w-full object-cover" /> : <Music2 className="h-7 w-7 text-primary" />}</div>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.title}</p><p className="mt-1 truncate text-xs text-muted-foreground">{item.artistName || me.name} · {item.status === 'saved_audio' ? t("Audio guardado") : t("Prompt preparado")} · {formatTime(item.durationSeconds)}</p></div>
        </button>
        {item.status==='saved_audio'&&<><button type="button" disabled={!collection.ready||collection.busy} aria-label={mt('Favorito','Favorite')} aria-pressed={collection.value.favorites.includes(item.id)} onClick={()=>void collection.change({action:'favorite',trackId:item.id,on:!collection.value.favorites.includes(item.id)})}><Heart size={19} fill={collection.value.favorites.includes(item.id)?'currentColor':'none'} className={collection.value.favorites.includes(item.id)?'text-primary':''}/></button><button type="button" aria-label={mt('Agregar a playlist','Add to playlist')} onClick={()=>setCollectionMenu(item.id)}><ListMusic size={19}/></button></>}
        <button type="button" onClick={() => setTrackMenuId(item.id)} aria-label={interfaceLanguage === 'es' ? 'Opciones de ' + item.title : 'Options for ' + item.title} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-secondary"><MoreHorizontal className="h-6 w-6" /></button>
      </article>)}</div>}
      {collectionMenu&&<div className="fixed inset-0 z-[105] flex items-end justify-center bg-black/70" onClick={()=>setCollectionMenu('')}><section role="dialog" aria-modal="true" aria-label={mt('Playlists','Playlists')} onClick={e=>e.stopPropagation()} className="w-full max-w-xl space-y-3 rounded-t-3xl bg-card p-5 pb-10"><div className="flex justify-between"><h2 className="font-semibold">{mt('Agregar a playlist','Add to playlist')}</h2><button aria-label="Close" onClick={()=>setCollectionMenu('')}><X size={19}/></button></div>{collection.value.playlists.map(p=><label key={p.id} className="flex items-center gap-3 rounded-xl bg-secondary/50 p-3 text-sm"><input type="checkbox" disabled={!collection.ready||collection.busy} checked={p.trackIds.includes(collectionMenu)} onChange={e=>void collection.change({action:'membership',id:p.id,trackId:collectionMenu,on:e.target.checked})}/>{p.name}</label>)}{!collection.value.playlists.length&&<p className="text-sm text-muted-foreground">{mt('Creá una playlist primero.','Create a playlist first.')}</p>}</section></div>}
      {trackMenuId && (() => {
        const item = library.find(track => track.id === trackMenuId);
        if (!item) return null;
        const generated = item.status === 'saved_audio' && !!item.audioPath?.startsWith('generated/');
        const menuAction = (label: string, icon: React.ReactNode, action: () => void, disabled = false) => <button type="button" disabled={disabled} onClick={() => { setTrackMenuId(null); action(); }} className="flex w-full items-center gap-4 px-5 py-4 text-left text-sm font-medium disabled:opacity-40">{icon}<span>{label}</span></button>;
        return <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70" onClick={() => setTrackMenuId(null)}>
          <section role="dialog" aria-modal="true" aria-label={interfaceLanguage === 'es' ? 'Opciones de canción' : 'Track options'} onClick={event => event.stopPropagation()} className="w-full max-w-xl overflow-hidden rounded-t-3xl border border-border bg-[#252327] pb-[calc(env(safe-area-inset-bottom,0px)+18px)] shadow-2xl">
            <div className="mx-auto mt-3 h-1 w-12 rounded-full bg-white/30" />
            <div className="flex items-center gap-3 border-b border-white/10 px-5 py-5"><div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-secondary">{coverFor(item) ? <img src={coverFor(item)} alt="" className="h-full w-full object-cover" /> : <Music2 className="h-7 w-7 text-primary" />}</div><div className="min-w-0 flex-1"><p className="truncate font-semibold">{item.title}</p><p className="text-xs text-muted-foreground">{item.artistName || me.name} · {formatTime(item.durationSeconds)}</p></div><button type="button" onClick={() => setTrackMenuId(null)} aria-label={interfaceLanguage === 'es' ? 'Cerrar' : 'Close'} className="grid h-10 w-10 place-items-center"><X className="h-5 w-5" /></button></div>
            <div className="max-h-[65dvh] overflow-y-auto">
              <label className="flex cursor-pointer items-center gap-4 px-5 py-4 text-sm font-medium"><Upload className="h-5 w-5" /><span>{coverUploadingId === item.id ? (interfaceLanguage === 'es' ? 'Subiendo portada…' : 'Uploading artwork…') : (interfaceLanguage === 'es' ? 'Importar portada' : 'Upload cover art')}</span><input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!coverUploadingId} className="sr-only" onChange={event => { void uploadTrackCover(item, event.target.files?.[0]); event.target.value = ''; }} /></label>
              {item.characterId===me.id&&menuAction(interfaceLanguage === 'es' ? 'Editar canción, letra y créditos' : 'Edit song, lyrics and credits', <Music2 className="h-5 w-5" />, () => startEditingTrack(item))}
              {menuAction(interfaceLanguage === 'es' ? 'Abrir reproductor' : 'Open player', <Play className="h-5 w-5" />, () => void openLibraryItem(item))}
              {generated && item.characterId===me.id&&menuAction(t("Guardar voz"), <Mic2 className="h-5 w-5" />, () => { setVoiceSource(item); setVoiceStart(0); setVoiceLength(Math.min(20, item.durationSeconds)); setVoiceCloneConsent(false); setVoiceCloneQuote(''); setStudioTab('create'); })}
              {generated && menuAction(downloadingId === item.id ? t("Descargando…") : t("Descargar"), <Download className="h-5 w-5" />, () => void downloadLibraryTrack(item), !!downloadingId)}
              {item.characterId===me.id&&item.status === 'saved_audio' && menuAction(publishingId === item.id ? '…' : item.publishedAt ? t("Dejar privado") : t("Compartir"), item.publishedAt ? <Lock className="h-5 w-5" /> : <Share2 className="h-5 w-5" />, () => void togglePublish(item), !!publishingId)}
              {item.characterId===me.id&&!generated && menuAction(interfaceLanguage === 'es' ? 'Eliminar de la biblioteca' : 'Remove from library', <Trash2 className="h-5 w-5" />, () => deleteDraft(item.id))}
            </div>
          </section>
        </div>;
      })()}
      {trackEditor}{artistEditor}
      <section className="space-y-3 rounded-2xl border border-border bg-card/60 p-4"><h2 className="text-base font-semibold">{t("Canciones compartidas en ECHO")}</h2><p className="text-xs text-muted-foreground">{t("Solo se escuchan las canciones que sus propietarios publicaron expresamente.")}</p>{publishedTracks.length === 0 ? <p className="text-sm text-muted-foreground">{t("Todavía no hay canciones compartidas.")}</p> : publishedTracks.map(item => <button key={item.id} type="button" disabled={!!loadingSharedId} onClick={() => void playSharedTrack(item)} className="flex w-full items-center gap-3 rounded-xl bg-secondary p-3 text-left"><Play className="h-5 w-5 text-primary"/><span className="min-w-0 flex-1 truncate text-sm font-medium">{item.title}</span><span className="text-xs text-muted-foreground">{loadingSharedId === item.id ? t("Cargando…") : formatTime(item.durationSeconds)}</span></button>)}</section>
      <p className="text-xs text-muted-foreground">{t("Eliminar un registro no borra todavía el archivo privado del almacenamiento.")}</p>
    </section> : <>
    <div className="rounded-2xl border border-border bg-card/60 p-5">
      <div className="flex items-center gap-2 text-lg font-semibold"><Music2 className="h-5 w-5 text-primary" /> Create your sound</div>
      <p className="mt-2 text-xs text-muted-foreground">{t("Configurá una canción original para ECHO Music. La vista previa prepara tu solicitud sin generar audio ni consumir créditos.")}</p>
    </div>
    
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); prepare(); }}>
      <label className="block space-y-1 text-sm font-medium">{t("Título")}<input className={field} value={title} maxLength={120} required onChange={e=>setTitle(e.target.value)} placeholder={t("Nombre de tu canción")} /></label>
      <label className="block space-y-1 text-sm font-medium">{t("Describí tu canción")}<textarea className={field} value={description} maxLength={2000} required minLength={3} rows={4} onChange={e=>setDescription(e.target.value)} placeholder={t("Una canción de rock alternativo con batería potente...")} /></label>
      <div className="grid grid-cols-2 gap-3"><label className="block space-y-1 text-sm">{t("Género")}<input className={field} value={genre} maxLength={100} onChange={e=>setGenre(e.target.value)} placeholder="Rock, pop..." /></label><label className="block space-y-1 text-sm">{t("Ambiente")}<input className={field} value={mood} maxLength={100} onChange={e=>setMood(e.target.value)} placeholder={t("Oscuro, alegre...")} /></label></div>
      <label className="block space-y-1 text-sm font-medium">{t("Instrumentos (separados por comas)")}<input className={field} value={instruments} onChange={e => setInstruments(e.target.value.slice(0, 400))} placeholder={t("Batería, bajo, guitarra eléctrica")} /></label>
      <label className="block space-y-1 text-sm font-medium">{t("Idioma de la voz")}<select className={field} value={language} onChange={e => setLanguage(e.target.value)}><option value="en">{t("Inglés")}</option><option value="es">{t("Español")}</option><option value="ko">{t("Coreano")}</option><option value="pt">{t("Portugués")}</option><option value="ja">{t("Japonés")}</option><option value="fr">{t("Francés")}</option><option value="de">{t("Alemán")}</option></select></label>
      <label className="block space-y-1 text-sm font-medium">{t("Duración estimada")}<select className={field} value={durationSeconds} onChange={e => setDurationSeconds(Number(e.target.value))}>{[30,60,120,180,240,300].map(seconds => <option key={seconds} value={seconds}>{seconds < 60 ? `${seconds}${t(" segundos")}` : `${seconds/60}${t(seconds===60 ? " minuto" : " minutos")}`}</option>)}</select></label>
      <fieldset className="space-y-2"><legend className="text-sm font-medium">{t("Tipo de canción")}</legend><div className="flex gap-3">{(['instrumental','singing'] as const).map(mode=><label key={mode} className="flex items-center gap-2 text-sm"><input type="radio" checked={vocalMode===mode} onChange={()=>setVocalMode(mode)} />{mode==='instrumental'?t('Instrumental'):t('Con voz')}</label>)}</div></fieldset>
      {vocalMode==='singing' && <div className="rounded-xl border border-border p-3 space-y-2 text-sm">
        <p className="font-semibold">{t("Identidad vocal")}</p>
        <p className="text-xs text-muted-foreground">{t(voiceConsistency==='both_configured_manual_match'?'Voz hablada y cantada: similitud indicada manualmente (no verificada automáticamente)':voiceConsistency==='both_configured_manual_mismatch'?'Voz hablada y cantada: diferencias detectadas en la comparación manual':voiceConsistency==='both_configured_unverified'?'Voz hablada y cantada configuradas; timbre aún sin verificar':voiceConsistency==='speech_only'?'Voz hablada configurada; falta vincular la cantada':voiceConsistency==='singing_only'?'Voz cantada configurada; falta configurar la hablada':'Sin identidad vocal configurada')}</p>
        <p className="font-semibold">{singingVoiceId ? t("Voz cantada vinculada") : t("Sin voz cantada configurada")}</p>
        {singingVoiceId&&<button type="button" disabled={voiceLinkBusy} className="text-xs underline text-muted-foreground" onClick={()=>void unlinkSingingVoice()}>{interfaceLanguage==='es'?'Desvincular voz cantada':'Unlink singing voice'}</button>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={protectSingingVoice} onChange={event => setProtectSingingVoice(event.target.checked)}/>{t("Proteger identidad vocal")}</label>
        <p className="text-xs text-muted-foreground">{t("Evita generar canciones cantadas con una voz diferente a la del personaje.")}</p>
        {me?.id && <VoiceIdentityComparison key={me.id} characterId={me.id} universeId={universeId} tracks={library} singingVoiceId={singingVoiceId} />}
        <p className="text-xs font-semibold">{t("Elegí cómo preparar la voz permanente")}</p>
        <details className="rounded-lg border border-border p-2">
          <summary className="cursor-pointer text-xs font-semibold">{t("Subir muestra vocal")}</summary>
          <p className="mt-2 text-xs font-semibold">{t("Desde un archivo de audio")}</p>
          <p className="mt-2 text-xs text-muted-foreground">{t("Seleccioná un MP3 o M4A de menos de 10 MB y entre 15 y 30 segundos.")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("El audio debe ser tuyo o contar con autorización para usar esa voz.")}</p>
          <input type="file" accept=".mp3,.m4a,audio/mpeg,audio/mp4" className="mt-2 block w-full text-xs" onChange={event => {void prepareVocalSample(event.target.files?.[0]);}} />
          {voiceSampleError && <p role="alert" className="mt-2 text-xs text-destructive">{voiceSampleError}</p>}
          {voiceSample && <div className="mt-2 space-y-1 text-xs"><p className="font-semibold">{t("Muestra vocal lista")}: {voiceSample.name} ({Math.round(voiceSample.duration)}s)</p><p className="text-muted-foreground">{t("La muestra está preparada. La clonación no se ejecutará sin confirmar el costo.")}</p></div>}
          <label className="mt-2 flex items-start gap-2 text-xs"><input type="checkbox" checked={voiceCloneConsent} onChange={event => {setVoiceCloneConsent(event.target.checked);setVoiceCloneQuote('');}}/>{t("Confirmo que tengo permiso para utilizar esta voz y crear una identidad vocal reutilizable")}</label>
          <button type="button" disabled={!voiceSample || !voiceCloneConsent || voiceCloneQuoteBusy} onClick={() => void previewVoiceClone('upload')} className="mt-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{voiceCloneQuoteBusy ? '…' : t("Consultar costo sin generar")}</button>
          {voiceCloneQuote && <p role="status" className="mt-2 text-xs text-primary">{voiceCloneQuote}</p>}
          <button type="button" disabled={!voiceSample || !voiceCloneConsent || voiceSampleUploadBusy} onClick={() => void stageVocalSample()} className="mt-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{voiceSampleUploadBusy ? '…' : t("Guardar muestra privada (sin generar)")}</button>
          {voiceSampleStorageKey && <p role="status" className="mt-2 text-xs text-primary">{t("Muestra guardada de forma privada. La clonación todavía no se ejecutó.")}</p>}
          {voiceSampleStorageKey && <button type="button" disabled={voiceSamplePreflightBusy || !voiceCloneConsent} onClick={() => void verifyStoredVocalSample()} className="mt-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{voiceSamplePreflightBusy ? '…' : t("Verificar muestra privada")}</button>}
          {voiceSamplePreflightStatus && <p role="status" className="mt-2 text-xs text-primary">{voiceSamplePreflightStatus}</p>}
          {voiceSampleStorageKey && <button type="button" disabled={separationBusy || !voiceCloneConsent} onClick={()=>void prepareVocalSeparationJob()} className="mt-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{separationBusy?'…':t("Preparar separación vocal (sin cargo)")}</button>}
          {separationJobId && !/processing|completed|submitting|uncertain/i.test(separationStatus) && <button type="button" disabled={separationBusy} onClick={()=>void confirmVocalSeparation()} className="mt-2 ml-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{t("Autorizar separación vocal (cargo adicional)")}</button>}
          {separationJobId && <button type="button" disabled={separationBusy} onClick={()=>void syncVocalSeparationResult()} className="mt-2 ml-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{t("Recuperar voz aislada")}</button>}
          {separationStatus && <p role="status" className="mt-2 text-xs text-primary">{separationStatus}</p>}
          {voiceSampleStorageKey && <button type="button" disabled={voiceCloneJobBusy || !voiceCloneConsent} onClick={() => void prepareVoiceCloneJob()} className="mt-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{voiceCloneJobBusy?'…':t("Preparar clonación (sin cargo)")}</button>}
          {voiceCloneJobId && <button type="button" disabled={voiceCloneJobBusy} onClick={() => void refreshVoiceCloneJob()} className="mt-2 ml-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{t("Consultar estado")}</button>}
          {voiceCloneJobId && !/processing|completed|submitting|uncertain/i.test(voiceCloneJobStatus) && <button type="button" disabled={voiceCloneJobBusy || !voiceCloneConsent} onClick={() => void confirmVoiceCloneCharge()} className="mt-2 ml-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{t("Confirmar clonación (aprox. USD 5)")}</button>}
          {voiceCloneJobId && <button type="button" disabled={voiceCloneJobBusy} onClick={() => void syncVoiceCloneResult()} className="mt-2 ml-2 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{t("Sincronizar resultado")}</button>}
          {voiceCloneJobStatus && <p role="status" className="mt-2 text-xs text-primary">{voiceCloneJobStatus}</p>}
          {voiceSampleUploadError && <p role="alert" className="mt-2 text-xs text-destructive">{voiceSampleUploadError}</p>}
        </details>
        <p className="text-xs text-muted-foreground">{t("Desde una canción de mi biblioteca")}: {t("Mi biblioteca")} → {t("Guardar voz")}</p>
        <details className="rounded-lg border border-border p-2">
          <summary className="cursor-pointer text-xs font-semibold">{t("Vincular voz existente")}</summary>
          <p className="mt-2 text-xs text-muted-foreground">{t("Solo ingresá un ID de voz de Mureka que hayas creado y tengas derecho a utilizar. Esto no clona voces ni consume créditos.")}</p>
          <input className={field} aria-label={t("ID de voz de Mureka")} placeholder={t("ID de voz de Mureka")} value={voiceLinkId} onChange={event=>setVoiceLinkId(event.target.value)} maxLength={128}/>
          <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={voiceLinkConsent} onChange={event=>setVoiceLinkConsent(event.target.checked)}/>{t("Confirmo que tengo permiso para utilizar esta voz")}</label>
          {voiceLinkError && <p role="alert" className="text-xs text-destructive">{voiceLinkError}</p>}
          <button type="button" className="mt-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50" disabled={!voiceLinkConsent || !/^[a-zA-Z0-9_-]{1,128}$/.test(voiceLinkId) || voiceLinkBusy} onClick={()=>void linkExistingSingingVoice()}>{t("Guardar vínculo")}</button>
        </details>
      </div>}
      {vocalMode==='singing' && <label className="block space-y-1 text-sm">{t("Letra original")}<textarea className={field} value={lyrics} maxLength={5000} rows={5} onChange={e=>setLyrics(e.target.value)} placeholder={t("Escribí tu letra acá...")} /></label>}
      <button type="submit" disabled={preparing} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 font-semibold text-primary-foreground"><WandSparkles className="h-4 w-4"/> {preparing ? t("Preparando…") : t("Preparar canción · gratis")}</button>
    </form>
    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-card/60 p-3 text-sm font-semibold"><Upload className="h-4 w-4" /> {t("Probar reproductor con audio propio")}<input type="file" accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac,audio/webm" className="sr-only" onChange={event => { importAudio(event.target.files?.[0]); event.target.value = ''; }} /></label>
    {localAudioError && <p role="alert" className="text-sm text-destructive">{localAudioError}</p>}
    {prepareError && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{prepareError}</p>}
    {preview && <section className="rounded-2xl border border-border bg-card/60 p-4" aria-live="polite"><h2 className="text-sm font-semibold">Solicitud preparada · {title} · {durationSeconds}s</h2><pre className="mt-3 whitespace-pre-wrap break-words font-sans text-xs text-muted-foreground">{preview}</pre><p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><LockKeyhole className="h-4 w-4"/> {t("Generación no activada. Sin cargos.")}</p></section>}
    <section className="hidden rounded-2xl border border-border bg-card/60 p-4"><h2 className="text-sm font-semibold">{t("Mi biblioteca · borradores")}</h2><p className="mt-1 text-xs text-muted-foreground">Los audios se guardan en almacenamiento privado. {cloudLibraryAvailable ? t("Biblioteca conectada a tu cuenta.") : t("Biblioteca local; sincronización en la nube pendiente.")}</p>
      {libraryError && <p role="alert" className="mt-2 text-xs text-destructive">{libraryError}</p>}
      {library.length === 0 ? <p className="mt-3 text-xs text-muted-foreground">{t("Todavía no preparaste canciones.")}</p> : <div className="mt-3 space-y-2">{library.map(item => <div key={item.id} className="flex items-center gap-2 rounded-xl border border-border p-3"><Music2 className="h-4 w-4 shrink-0 text-primary"/><button type="button" onClick={() => { void openLibraryItem(item); }} className="min-w-0 flex-1 text-left"><span className="block truncate text-sm font-semibold">{item.title}</span><span className="text-xs text-muted-foreground">{item.status === 'saved_audio' ? t("Audio privado guardado") : t("Borrador")} · {item.durationSeconds}s</span></button><button type="button" onClick={() => deleteDraft(item.id)} className="text-xs text-muted-foreground underline">{t("Eliminar")}</button></div>)}</div>}
    </section>
    
    </>}
    {voiceSource && <section className="rounded-2xl border border-primary/40 bg-card p-4 space-y-3" aria-label={t("Preparar voz de Nela")}>
      <h2 className="text-base font-semibold">{t("Preparar voz de Nela")} · {voiceSource.title}</h2>
      <p className="text-sm text-muted-foreground">{t("Elegí 15 a 30 segundos donde se escuche claramente la cantante.")}</p>
      <div className="flex gap-2">{[15,20,30].map(seconds => <button key={seconds} type="button" onClick={() => { setVoiceLength(seconds); setVoiceStart(Math.min(voiceStart, Math.max(0,voiceSource.durationSeconds-seconds))); }} className={`rounded-lg px-3 py-2 text-sm ${voiceLength === seconds ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}>{seconds}s</button>)}</div>
      <input aria-label={t("Inicio del fragmento")} className="w-full" type="range" min={0} max={Math.max(0,voiceSource.durationSeconds-voiceLength)} step={1} value={voiceStart} onChange={event => setVoiceStart(Number(event.target.value))}/>
      <p className="text-sm">{formatTime(voiceStart)} – {formatTime(voiceStart+voiceLength)}</p>
      <p className="text-xs text-muted-foreground">{t("Crear la voz clonada cuesta aproximadamente USD 5 en fal.ai. Esta pantalla no realiza el cargo ni crea el clon.")}</p>
      <p className="text-xs text-muted-foreground">{t("La canción debe contener una voz clara y autorizada; el fragmento todavía no se extrae ni se envía al proveedor.")}</p>
      <p className="text-xs text-primary">{t("Referencia seleccionada. La creación de la voz requiere un paso de clonación confirmado.")}</p>
      <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={voiceCloneConsent} onChange={event => {setVoiceCloneConsent(event.target.checked);setVoiceCloneQuote('');}}/>{t("Confirmo que tengo permiso para utilizar esta voz y crear una identidad vocal reutilizable")}</label>
      <button type="button" disabled={!voiceCloneConsent || voiceCloneQuoteBusy || voiceSource.durationSeconds < 15} onClick={() => void previewVoiceClone('library')} className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{voiceCloneQuoteBusy ? '…' : t("Consultar costo sin generar")}</button>
      <p className="text-xs text-muted-foreground">{t("Este recorte conserva los instrumentos: elegí una sección donde predomine la voz. Para una clonación fiel todavía hace falta separar la pista vocal.")}</p>
      <button type="button" disabled={libraryClipBusy || !voiceCloneConsent || voiceSource.durationSeconds<15} onClick={()=>void prepareLibraryClip()} className="rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">{libraryClipBusy?'…':t("Extraer fragmento local de 15–30 s")}</button>
      {libraryClipStatus && <p role="status" className="text-xs text-primary">{libraryClipStatus}</p>}
      {voiceCloneQuote && <p role="status" className="text-xs text-primary">{voiceCloneQuote}</p>}
      <button type="button" onClick={() => setVoiceSource(null)} className="rounded-xl border border-border px-4 py-2 text-sm">{t("Cerrar")}</button>
    </section>}
  </main></div>;
  }
  return <>{renderMusicScreen()}{musicAccess==='active'&&<audio ref={audioRef} src={globalSession?undefined:(audioUrl??undefined)} preload="metadata" onLoadedMetadata={event => {setActualDuration(event.currentTarget.duration);setPlaybackError('');}} onError={()=>{if(audioUrl){setPlaying(false);setPlaybackError(mt("No se pudo reproducir este archivo.","Could not decode this audio."));}}} onTimeUpdate={event => { const time = event.currentTarget.currentTime; setElapsed(time); if (event.currentTarget.dataset.clipPreview === 'true' && time >= clipEnd) { event.currentTarget.pause(); delete event.currentTarget.dataset.clipPreview; } }} onPlay={() => { setPlaying(true); if(selectedTrackId&&selectedTrack?.id===selectedTrackId&&selectedTrack.status==='saved_audio'&&selectedTrack.trackDetails?.lyrics&&parseLyrics(selectedTrack.trackDetails.lyrics).timed===0&&!syncInFlight.current&&!autoSyncAttempts.current.has(selectedTrack.id)){autoSyncAttempts.current.add(selectedTrack.id);void syncSavedLyrics(selectedTrack);} if(selectedTrack?.status==='saved_audio' && selectedTrack.characterId===me.id){try{const key='echo:phone:'+(user?.id??'local')+':'+universeId+':'+me.id;const prev=JSON.parse(localStorage.getItem(key)??'{}')??{};localStorage.setItem(key,JSON.stringify({...prev,lastTrack:selectedTrack}));}catch{/* playback continues even when storage unavailable */}} }} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); const a=activeAudio();if (repeatTrack && a) { a.currentTime = 0; void a.play().catch(() => setPlaying(false)); } else if (playableTracks.length > 1 && selectedTrackId) skipTrack(1); }} />}
  {musicAccess==='active'&&!playerOpen&&audioUrl&&<aside className="fixed bottom-[max(76px,calc(env(safe-area-inset-bottom)+62px))] left-1/2 z-40 flex w-[min(94vw,620px)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-border bg-card/95 p-3 shadow-xl backdrop-blur-xl"><button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={()=>setPlayerOpen(true)}><span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-secondary">{coverUrl?<img src={coverUrl} alt="" className="h-full w-full object-cover"/>:<Music2 size={20}/>}</span><span className="min-w-0 flex-1"><strong className="block truncate text-sm">{selectedTrack?.title??title}</strong><span className="block truncate text-xs text-muted-foreground">{selectedTrack?.artistName??'ECHO Music'}</span></span></button><button aria-label={playing?t("Pausar"):t("Reproducir")} onClick={()=>{const p=activeAudio();if(!p)return;if(p.paused)void p.play().catch(()=>setPlaying(false));else p.pause();}}>{playing?<Pause size={20}/>:<Play size={20}/>}</button><button aria-label="Next" disabled={playableTracks.length<2||!selectedTrackId} onClick={()=>skipTrack(1)}><SkipForward size={20}/></button><button aria-label={t("Cerrar")} onClick={()=>{if(globalSession)global.stop();else activeAudio()?.pause();setFollowGlobal(false);setPlaying(false);setLocalAudioUrl(null);setSavedAudioPath(null);}}><X size={18}/></button></aside>}</>;

}
