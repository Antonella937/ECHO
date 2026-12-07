import { useEffect, useRef, useState } from 'react';
import { Loader2, Music2, Pause, Play } from 'lucide-react';
import { customFetch } from '@workspace/api-client-react';
import type { MusicClip } from '@/domain/types';

/** Streams authorized library clips without exposing private storage URLs. */
export function MusicClipPlayer({ clip, compact = false, autoPlay = false, source, libraryPreview = false, artist, inline = false, paused = false, onLoadingChange }: { clip: MusicClip; compact?: boolean; autoPlay?: boolean; libraryPreview?: boolean; artist?: string; inline?: boolean; paused?: boolean; onLoadingChange?: (loading: boolean) => void; source?: { universeId: string; surface: 'post' | 'story'; contentId: string; viewerUniverseId?: string; viewerCharacterId?: string } }) {
  const audio = useRef<HTMLAudioElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState('');
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const loadingCallback = useRef(onLoadingChange);
  loadingCallback.current = onLoadingChange;
  useEffect(() => { loadingCallback.current?.(loading); }, [loading]);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const resumeAfterPause = useRef(false);
  useEffect(() => {
    let active = true;
    let url = '';
    setSrc(''); setPlaying(false); setError('');
    const params = source ? new URLSearchParams(Object.entries(source).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : null;
    const endpoint = source ? '/api/music/clip/' + encodeURIComponent(clip.trackId) + '/audio?' + params!.toString() : libraryPreview ? '/api/music/library/' + encodeURIComponent(clip.trackId) + '/audio' : '/api/music/published/' + encodeURIComponent(clip.trackId) + '/audio';
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;
    setLoading(true);
    const load = async () => {
      try {
        const blob = await customFetch<Blob>(endpoint, { responseType: 'blob', signal: controller.signal });
        if (!active) return;
        if (!blob.size || (blob.type && !blob.type.startsWith('audio/') && blob.type !== 'application/octet-stream')) throw new Error('Invalid audio response');
        url = URL.createObjectURL(blob);
        setSrc(url);
        setError('');
        // Loading ends when metadata confirms the browser can decode and seek.
      } catch {
        if (!active) return;
        // A freshly published story may reach this endpoint before its universe
        // snapshot is saved. Retry the same scoped URL; never bypass access checks.
        if (retries < 3) { retryTimer = setTimeout(() => void load(), [1000, 2500, 5000][retries++]); return; }
        setLoading(false);
        setError('Audio no disponible');
      }
    };
    void load();
    return () => { active = false; controller.abort(); if (retryTimer) clearTimeout(retryTimer); audio.current?.pause(); if (url) URL.revokeObjectURL(url); };
  }, [clip.trackId, libraryPreview, source?.universeId, source?.surface, source?.contentId, source?.viewerUniverseId, source?.viewerCharacterId, attempt]);
  useEffect(() => {
    if (!audio.current || !src) return;
    audio.current.pause();
    if (audio.current.readyState >= 1) audio.current.currentTime = Math.min(clip.startSeconds, Math.max(0, (audio.current.duration || clip.startSeconds + clip.clipSeconds) - 0.1));
  }, [src, clip.startSeconds, clip.clipSeconds]);
  useEffect(() => {
    if (!autoPlay || !src || !audio.current) return;
    const element = audio.current;
    const containerElement = container.current;
    if (!containerElement) return;
    let visible = false;
    const observer = new IntersectionObserver(entries => {
      const inView = entries[0]?.isIntersecting && entries[0].intersectionRatio >= 0.6;
      if (!inView) { visible = false; element.pause(); return; }
      if (!visible) {
        visible = true;
        if (element.readyState >= 1) element.currentTime = clip.startSeconds;
        if (pausedRef.current) resumeAfterPause.current = true;
        else void element.play().catch(() => { /* Browser requires user gesture; play button remains available. */ });
      }
    }, { threshold: [0, 0.6, 1] });
    observer.observe(containerElement);
    return () => { observer.disconnect(); element.pause(); };
  }, [autoPlay, src, clip.startSeconds]);
  useEffect(() => {
    if (!autoPlay || !audio.current || !src) return;
    const element = audio.current;
    if (paused) {
      if (!element.paused) resumeAfterPause.current = true;
      element.pause();
    } else if (resumeAfterPause.current) {
      resumeAfterPause.current = false;
      void element.play().catch(() => {});
    }
  }, [autoPlay, paused, src]);
  const toggle = async () => {
    if (!audio.current || !src) return;
    if (!audio.current.paused) { audio.current.pause(); return; }
    if (audio.current.currentTime < clip.startSeconds || audio.current.currentTime >= clip.startSeconds + clip.clipSeconds) {
      audio.current.currentTime = clip.startSeconds;
    }
    try { await audio.current.play(); setError(''); } catch { /* Keep the play control available for another user gesture. */ }
  };
  return <div ref={container} className={`flex min-w-0 items-center gap-1.5 ${inline ? 'max-w-full text-muted-foreground' : 'text-white'} ${inline ? 'text-xs' : compact ? 'rounded-full bg-black/55 px-3 py-1.5 backdrop-blur-md' : 'rounded-xl bg-black/65 px-3 py-2 text-sm backdrop-blur'}`}>
    <Music2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
    <span className="min-w-0 flex-1 leading-tight">
      <span className={`block truncate ${inline ? "text-[11px] font-normal" : "text-[11px] font-semibold"}`}>{artist && inline ? `${artist} · ${clip.title}` : clip.title}</span>
      {artist && !inline && <span className="block truncate text-[10px] text-white/70">{artist}</span>}
    </span>
    {loading ? <span role="status" className="flex items-center gap-1 text-[10px]"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando</span> : error ? <button type="button" onClick={() => setAttempt(n => n + 1)} className="max-w-28 text-[10px] text-red-200 underline">{error} · Reintentar</button> : <button type="button" disabled={!src} onClick={() => void toggle()} aria-label={playing ? 'Pausar música' : 'Reproducir música'} className={inline ? 'grid h-6 w-6 shrink-0 place-items-center rounded-full hover:bg-secondary disabled:opacity-40' : 'grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/15 disabled:opacity-40'}>{playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}</button>}
    <audio ref={audio} src={src || undefined} preload="metadata" onLoadedMetadata={e => { setLoading(false); e.currentTarget.currentTime = Math.min(clip.startSeconds, Math.max(0, e.currentTarget.duration - 0.1)); }} onError={() => { if (src) { setLoading(false); setPlaying(false); setError('Audio no disponible'); } }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={e => { if (e.currentTarget.currentTime >= clip.startSeconds + clip.clipSeconds) e.currentTarget.pause(); }} onEnded={() => setPlaying(false)} />
  </div>;
}
