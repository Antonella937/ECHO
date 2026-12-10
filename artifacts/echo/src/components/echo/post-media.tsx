import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, ImageIcon, Expand, Shrink, LoaderCircle } from 'lucide-react';
import { GracefulImage } from './graceful-image';
import { MediaScopeContext, retryPrivateMedia, useMediaResolver, isMediaUnavailable } from '@/lib/media';
import { mediaSourceFor, objectPathForMedia, privateMediaUrl } from '@/lib/media-source';
import { customFetch } from '@workspace/api-client-react';
import { cn } from '@/lib/utils';
import type { PostMedia } from '@/domain/types';

interface Props {
  postId: string;
  media: PostMedia[];
  alt: string;
  eager?: boolean;
  /** Called on a deliberate tap (not after a swipe). */
  onTap(): void;
  overlay?: ReactNode;
}

/** Native signed range reads avoid buffering a whole movie in the image queue.
 * The existing authenticated blob resolver remains a fallback for older storage.
 */
function PostVideo({postId,media,alt,testId}:{postId:string;media:PostMedia;alt:string;testId:string}) {
  const scope=useContext(MediaScopeContext);
  const resolve=useMediaResolver();
  const hint={sourceType:'post' as const,sourceContentId:postId};
  const source=mediaSourceFor(scope,media.url,hint);
  const url=privateMediaUrl(media.url,source);
  const nativeEligible=objectPathForMedia(media.url)?.startsWith('/objects/r2/') ?? false;
  const [signed,setSigned]=useState('');
  const [fallback,setFallback]=useState(!nativeEligible);
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    setSigned('');setFallback(!nativeEligible);setReady(false);setFailed(false);
    if(nativeEligible) void customFetch<{url:string}>(url+(url.includes('?')?'&':'?')+'playback=video',{responseType:'json'})
      .then(result=>{if(!cancelled){if(typeof result.url==='string'&&/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com\//i.test(result.url))setSigned(result.url);else setFallback(true);}})
      .catch(()=>{if(!cancelled)setFallback(true);});
    return()=>{cancelled=true;};
  },[url,nativeEligible,attempt]);
  const src=fallback?resolve(media.url,hint):signed;
  function retry(){if(fallback)retryPrivateMedia(media.url,source);setAttempt(n=>n+1);}
  return <div className="relative aspect-video w-full bg-black">
    {src && !failed && <video key={src} src={src} controls playsInline preload="metadata" aria-label={alt||'Video'} className="absolute inset-0 h-full w-full object-contain" data-testid={testId}
      onLoadedMetadata={()=>setReady(true)}
      onClick={e=>e.stopPropagation()}
      onError={()=>{if(!fallback){setFallback(true);setReady(false);}else setFailed(true);}}/>}
    {(!src||!ready||failed)&&<div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-center gap-2 bg-black/60 px-3 py-2 text-xs text-white">
      <span>{failed?'No se pudo cargar el video.':'Cargando video…'}</span>
      <button type="button" className="pointer-events-auto underline" onClick={e=>{e.stopPropagation();retry();}}>Reintentar</button>
    </div>}
  </div>;
}

/** Single photo renders exactly like legacy posts; 2+ becomes a native scroll-snap carousel. */
export function PostMediaView({ postId, media, alt, eager, onTap, overlay }: Props) {
  const scope = useContext(MediaScopeContext);
  const resolveScopedMedia = useMediaResolver();
  const hint = {sourceType:'post' as const,sourceContentId:postId};
  const resolveMedia = (ref: string) => resolveScopedMedia(ref, hint);
  const scroller = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [fit, setFit] = useState(false);
  const [imageRatios, setImageRatios] = useState<Record<string, number>>({});
  const rememberRatio = (key: string, image: HTMLImageElement) => {
    if (!image.naturalWidth || !image.naturalHeight) return;
    const ratio = image.naturalWidth / image.naturalHeight;
    setImageRatios(previous => previous[key] === ratio ? previous : { ...previous, [key]: ratio });
  };
  const fittedAspect = (key: string) => fit && imageRatios[key] ? { aspectRatio: String(imageRatios[key]) } : undefined;
  const downLeft = useRef(0);
  const count = media.length;

  const imageFallback = <span className="flex flex-col items-center gap-2 text-muted-foreground/55"><ImageIcon className="h-8 w-8" strokeWidth={1.2} /><span className="text-xs">Imagen no disponible</span></span>;
  const loadingFallback = <span className="flex items-center justify-center text-muted-foreground/65" role="status" aria-label="Cargando imagen"><LoaderCircle className="h-6 w-6 motion-safe:animate-spin" strokeWidth={1.5}/></span>;
  const fallbackFor = (ref:string) => isMediaUnavailable(ref,mediaSourceFor(scope,ref,hint)) ? imageFallback : loadingFallback;
  if (count <= 1 && media[0]?.type === 'video') {
    return (
      <div className="echo-v2-media relative w-full overflow-hidden bg-card">
        <PostVideo key={media[0].id} postId={postId} media={media[0]} alt={alt} testId={`video-post-${postId}`} />
        {overlay}
      </div>
    );
  }

  if (count <= 1) {
    return (
      <div className="echo-v2-media relative w-full overflow-hidden bg-card"><button onClick={onTap} className="relative block w-full overflow-hidden" aria-label="Doble toque para indicar que te gusta" data-testid={`button-image-${postId}`}>
        <GracefulImage key={resolveMedia(media[0]?.url ?? '')} src={resolveMedia(media[0]?.url ?? '')} alt={alt} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} draggable={false} containerClassName={`w-full ${fit && imageRatios[media[0]?.id ?? ''] ? '' : 'aspect-[4/5]'}`} containerStyle={fittedAspect(media[0]?.id ?? '')} onLoad={event => rememberRatio(media[0]?.id ?? '', event.currentTarget)} className={`absolute inset-0 h-full w-full ${fit ? 'object-contain' : 'object-cover'}`} fallback={fallbackFor(media[0]?.url ?? '')} errorFallback={imageFallback} data-testid={`img-post-${postId}`} />
        {overlay}
      </button><button type="button" onClick={() => setFit(v => !v)} aria-label={fit ? "Ampliar foto" : "Ver foto completa"} title={fit ? "Ampliar foto" : "Ver foto completa"} className="absolute bottom-3 right-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white" data-testid={`button-post-fit-${postId}`}>{fit ? <Shrink className="h-4 w-4" /> : <Expand className="h-4 w-4" />}</button></div>
    );
  }

  const go = (i: number) => {
    const el = scroller.current;
    if (!el) return;
    const next = Math.max(0, Math.min(count - 1, i));
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
  };

  return (
    <div className="echo-v2-media relative w-full overflow-hidden bg-card" role="region" aria-roledescription="carrusel" aria-label={`Carrusel de ${count} elementos`} data-testid={`carousel-post-${postId}`}>
      <div
        ref={scroller}
        onPointerDown={() => (downLeft.current = scroller.current?.scrollLeft ?? 0)}
        onClick={() => {
          if (Math.abs((scroller.current?.scrollLeft ?? 0) - downLeft.current) > 4) return;
          onTap();
        }}
        onScroll={(e) => {
          const el = e.currentTarget;
          const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
          if (i !== index) setIndex(i);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
          if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
        }}
        tabIndex={0}
        aria-label="Doble toque para indicar que te gusta. Flechas para cambiar de foto."
        className="no-scrollbar flex w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain aspect-[4/5] transition-[aspect-ratio] duration-200"
        style={{ touchAction: 'pan-x pan-y', ...(fit && imageRatios[media[index]?.id ?? ''] ? { aspectRatio: String(imageRatios[media[index].id]) } : {}) }}
        data-testid={`button-image-${postId}`}
      >
        {media.map((m, i) => (
          <div key={m.id} className="relative h-full w-full shrink-0 snap-center snap-always" data-testid={`slide-post-${postId}-${i}`}>
            {m.type === 'video' ? (
              <PostVideo postId={postId} media={m} alt={`${alt} · video ${i + 1} de ${count}`} testId={`video-post-${postId}-${i}`} />
            ) : (
              <GracefulImage key={resolveMedia(m.url)} src={resolveMedia(m.url)} alt={`${alt} · foto ${i + 1} de ${count}`} loading={eager && i === 0 ? 'eager' : 'lazy'} draggable={false} containerClassName="relative h-full w-full" onLoad={event => rememberRatio(m.id, event.currentTarget)} className={`absolute inset-0 h-full w-full ${fit ? 'object-contain' : 'object-cover'}`} fallback={fallbackFor(m.url)} errorFallback={imageFallback} data-testid={i === 0 ? `img-post-${postId}` : `img-post-${postId}-${i}`} />
            )}
          </div>
        ))}
      </div>
      {overlay}
      <button type="button" onClick={() => setFit(v => !v)} aria-label={fit ? "Ampliar foto" : "Ver foto completa"} className="absolute bottom-3 right-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white" data-testid={`button-post-fit-${postId}`}>{fit ? <Shrink className="h-4 w-4" /> : <Expand className="h-4 w-4" />}</button>
      <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-[hsl(240_8%_3%/0.7)] px-2.5 py-1 text-[11.5px] font-semibold tabular-nums backdrop-blur" aria-live="polite" data-testid={`text-carousel-position-${postId}`}>
        {index + 1}/{count}
      </span>
      {index > 0 && (
        <button type="button" onClick={() => go(index - 1)} aria-label="Foto anterior" className="tap absolute left-1 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full sm:grid" data-testid={`button-carousel-prev-${postId}`}>
          <span className="grid h-8 w-8 place-items-center rounded-full bg-[hsl(240_8%_3%/0.7)] backdrop-blur"><ChevronLeft className="h-4 w-4" /></span>
        </button>
      )}
      {index < count - 1 && (
        <button type="button" onClick={() => go(index + 1)} aria-label="Foto siguiente" className="tap absolute right-1 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full sm:grid" data-testid={`button-carousel-next-${postId}`}>
          <span className="grid h-8 w-8 place-items-center rounded-full bg-[hsl(240_8%_3%/0.7)] backdrop-blur"><ChevronRight className="h-4 w-4" /></span>
        </button>
      )}
      <div className="pointer-events-none absolute bottom-2.5 left-1/2 flex -translate-x-1/2 justify-center gap-1 rounded-full bg-black/55 px-2 py-1.5" aria-hidden>
        {media.map((m, i) => (
          <span key={m.id} className={cn('h-1.5 w-1.5 rounded-full transition-opacity', i === index ? 'bg-white opacity-100' : 'bg-white opacity-40')} />
        ))}
      </div>
    </div>
  );
}
