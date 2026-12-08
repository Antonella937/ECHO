import { Music2 } from 'lucide-react';
import { useState } from 'react';
import { MusicLibraryPicker } from './music-library-picker';
import { MusicClipPlayer } from './music-clip-player';

type SelectedTrack = { id: string; title: string; characterId: string; durationSeconds: number; startSeconds: number; clipSeconds: 15 | 30 };

export function MusicSelectorPreview({ title, artist, onTitleChange, onArtistChange, story, selectedTrack, onTrackChange }: {
  title: string;
  artist: string;
  onTitleChange: (value: string) => void;
  onArtistChange: (value: string) => void;
  story: boolean;
  selectedTrack?: SelectedTrack | null;
  onTrackChange?: (track: SelectedTrack | null) => void;
}) {
  const [showLibrary, setShowLibrary] = useState(false);
  const [mode, setMode] = useState<'library' | 'credit'>(!selectedTrack && (title || artist) ? 'credit' : 'library');
  const switchMode = (next: 'library' | 'credit') => { if (next === mode) return; setMode(next); setShowLibrary(false); onTrackChange?.(null); onTitleChange(''); onArtistChange(''); };
  return <section className="rounded-xl border border-input bg-card p-3" aria-label="ECHO Music">
    <div className="flex items-center gap-2 text-xs font-semibold"><Music2 className="h-4 w-4 text-primary" /> Música de ECHO</div>
    <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-secondary/50 p-1" role="group" aria-label="Tipo de música">
      {([['library','Mi biblioteca'],['credit','Solo etiqueta']] as const).map(([key,label]) => <button key={key} type="button" aria-pressed={mode === key} onClick={() => switchMode(key)} className={`min-h-9 rounded-md px-2 text-xs font-medium ${mode === key ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}>{label}</button>)}
    </div>
    {mode === 'library' && <>
    <button type="button" onClick={() => setShowLibrary(value => !value)}
      className="mt-2 flex h-9 w-full items-center gap-2 rounded-lg border border-border bg-secondary px-3 text-left text-xs">
      <Music2 className="h-4 w-4 text-primary" /> {showLibrary ? 'Cerrar Mi biblioteca' : selectedTrack ? 'Cambiar canción de Mi biblioteca' : 'Elegir de Mi biblioteca'}
    </button>
    {showLibrary && <div className="mt-3"><MusicLibraryPicker storyClip={story} onCancel={() => setShowLibrary(false)} onSelect={selection => {
      const clipSeconds: 15 | 30 = selection.clipDurationSeconds === 30 ? 30 : 15;
      onTrackChange?.({ id: selection.id, title: selection.title, characterId: selection.characterId,
        durationSeconds: selection.durationSeconds, startSeconds: selection.clipStartSeconds, clipSeconds });
      onTitleChange(selection.title);
      onArtistChange(selection.artistName?.trim() || '');
      setShowLibrary(false);
    }} /></div>}
    {selectedTrack && !showLibrary && <div className="mt-3 space-y-3 rounded-xl border border-border bg-secondary/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-medium">{selectedTrack.title}</span>
        <button type="button" onClick={() => { onTrackChange?.(null); onTitleChange(''); onArtistChange(''); }}
          className="shrink-0 text-xs underline">Quitar</button>
      </div>
      <div className="flex gap-2">{([15, 30] as const).map(seconds =>
        <button key={seconds} type="button" onClick={() => onTrackChange?.({ ...selectedTrack, clipSeconds: seconds,
          startSeconds: Math.min(selectedTrack.startSeconds, Math.max(0, selectedTrack.durationSeconds - seconds)) })}
          className={`rounded-full px-3 py-1.5 text-xs ${selectedTrack.clipSeconds === seconds ? 'bg-primary text-primary-foreground' : 'bg-card'}`}>{seconds} s</button>)}</div>
      <input aria-label="Inicio del fragmento" type="range" min={0}
        max={Math.max(0, selectedTrack.durationSeconds - selectedTrack.clipSeconds)}
        value={Math.min(selectedTrack.startSeconds, Math.max(0, selectedTrack.durationSeconds - selectedTrack.clipSeconds))}
        step={1} onChange={event => onTrackChange?.({ ...selectedTrack, startSeconds: Number(event.target.value) })}
        className="w-full accent-primary" />
      <p className="text-xs text-muted-foreground">Desde {selectedTrack.startSeconds}s · {selectedTrack.clipSeconds}s</p>
      <MusicClipPlayer clip={{ trackId: selectedTrack.id, title: selectedTrack.title,
        startSeconds: selectedTrack.startSeconds, clipSeconds: selectedTrack.clipSeconds }} libraryPreview />
    </div>}
    </>}
    {mode === 'credit' && <><div className="mt-3 grid grid-cols-2 gap-2">
      <label className="text-xs text-muted-foreground">Canción
        <input value={title} onChange={event => onTitleChange(event.target.value.slice(0, 160))}
          placeholder="Nombre de canción" className="mt-1 h-9 w-full min-w-0 rounded-lg bg-secondary px-3 text-sm text-foreground" />
      </label>
      <label className="text-xs text-muted-foreground">Artista
        <input value={artist} onChange={event => onArtistChange(event.target.value.slice(0, 160))}
          placeholder="Nombre del artista" className="mt-1 h-9 w-full min-w-0 rounded-lg bg-secondary px-3 text-sm text-foreground" />
      </label>
    </div>
    <p className="mt-2 text-xs text-muted-foreground">Solo se muestra el título y el artista. No se adjunta ni reproduce audio.</p></>}
  </section>;
}
