import { useMessagesText } from '@/lib/messages-translations';
import { recentlyActive } from '@/domain/activity';
import { useLanguage } from '@/lib/i18n';
import { useEffect, useMemo, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { useUser } from '@clerk/react';
import { getActiveUniverseId } from '@/store/persistence';
import { Link, useLocation } from 'wouter';
import { Bookmark, PenSquare, Search, X, Users, Archive, BellOff, MoreHorizontal, Pin, Eye } from 'lucide-react';
import { VerifiedBadge } from '@/components/echo/verified-badge';
import { useSocial } from '@/store/social-store';
import { useThreads } from '@/hooks/use-social-selectors';
import { TopBar } from '@/components/echo/top-bar';
import { CharacterAvatar } from '@/components/echo/avatar';
import { Sheet } from '@/components/echo/sheet';
import { timeAgo, useMediaResolver } from '@/lib/media';
import { cn } from '@/lib/utils';

const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

type InboxGroup = { id: string; name: string; avatar?: string | null; participantIds: string[]; archived?: boolean; muted?: boolean; unreadCount?: number };
// Keep the last confirmed group list across inbox remounts. Scoped by account and identity.
const inboxGroupCache = new Map<string, InboxGroup[]>();

function GroupInboxAvatar({ avatar, name, resolveMedia }: { avatar?: string | null; name: string; resolveMedia: (url: string) => string }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const url = avatar ? resolveMedia(avatar) : '';
  useEffect(() => { setLoaded(false); setFailed(false); }, [url]);
  return <div className="relative grid h-[52px] w-[52px] shrink-0 place-items-center overflow-hidden rounded-full bg-secondary">
    {(!url || !loaded || failed) && <Users className="h-6 w-6 text-muted-foreground" aria-hidden="true" />}
    {url && !failed && <img src={url} alt={`Foto del grupo ${name}`} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} className={cn("absolute inset-0 h-full w-full object-cover", loaded ? "opacity-100" : "opacity-0")} />}
  </div>;
}

export default function MessagesPage() {
  const t = useMessagesText();
  const resolveMedia = useMediaResolver();
  const { user, isLoaded, isSignedIn } = useUser();
  const { me, state, character, actions } = useSocial();
  const groupCacheKey = user?.id ? `${user.id}:${getActiveUniverseId(user.id)}:${me.id}` : '';
  const [groupSnapshot, setGroupSnapshot] = useState<{ key: string; groups: InboxGroup[] }>(() => ({ key: groupCacheKey, groups: inboxGroupCache.get(groupCacheKey) ?? [] }));
  const groups = groupSnapshot.key === groupCacheKey ? groupSnapshot.groups : (inboxGroupCache.get(groupCacheKey) ?? []);
  const [groupComposer, setGroupComposer] = useState(false);
  const [groupLoadError, setGroupLoadError] = useState(false);
  const [groupRefresh, setGroupRefresh] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteError, setNoteError] = useState('');
  const [noteNow, setNoteNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNoteNow(Date.now()), 60000); return () => window.clearInterval(timer); }, []);
  const activeNote = (c: typeof me) => c.inboxNote && c.inboxNote.at <= noteNow && noteNow - c.inboxNote.at < 86400000 ? c.inboxNote.text : '';
  const notedPeers = state.characters.filter(c => c.id !== me.id && !c.archived && activeNote(c) && (state.follows[me.id] ?? []).includes(c.id) && (state.follows[c.id] ?? []).includes(me.id)).sort((a,b) => (b.inboxNote?.at ?? 0) - (a.inboxNote?.at ?? 0));
  const [readNoteId, setReadNoteId] = useState<string | null>(null);
  const readNote = notedPeers.find(c => c.id === readNoteId);
  useEffect(() => { setNoteOpen(false); setReadNoteId(null); }, [me.id]);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [requestDecisions, setRequestDecisions] = useState<Record<string, 'accepted' | 'rejected' | 'blocked'>>({});
  const [requestError, setRequestError] = useState('');
  const [requestLoading, setRequestLoading] = useState(true);
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    setRequestLoading(true);
    const params = new URLSearchParams({ universeId: getActiveUniverseId(user.id), actorId: me.id });
    void customFetch<{ decisions: Array<{ senderId: string; status: 'accepted' | 'rejected' | 'blocked' }> }>(`/api/dm-requests?${params}`, { method: 'GET', responseType: 'json' })
      .then(result => { if (active) { setRequestDecisions(Object.fromEntries(result.decisions.map(d => [d.senderId, d.status]))); setRequestError(''); } })
      .catch(() => { if (active) setRequestError('No se pudieron cargar las solicitudes.'); })
      .finally(() => { if (active) setRequestLoading(false); });
    return () => { active = false; };
  }, [user?.id, me.id]);
  const updateRequest = async (senderId: string, status: 'accepted' | 'rejected' | 'blocked') => {
    if (!user?.id) return;
    try {
      await customFetch('/api/dm-requests', {
        method: 'PUT', responseType: 'json', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ universeId: getActiveUniverseId(user.id), actorId: me.id, senderId, status }),
      });
      setRequestDecisions(old => ({ ...old, [senderId]: status }));
      setRequestError('');
    } catch { setRequestError('No se pudo guardar la decisión. Intentá nuevamente.'); }
  };
  useEffect(() => {
    if (!isLoaded || !isSignedIn || !user?.id) return;
    let active = true;
    let inFlight = false;
    const key = groupCacheKey;
    const params = new URLSearchParams({ universeId: getActiveUniverseId(user.id), actorId: me.id });
    setGroupLoadError(false);
    const load = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const result = await customFetch<{ groups: InboxGroup[] }>(`/api/group-dms?${params}`, { method: 'GET', responseType: 'json' });
        if (!Array.isArray(result.groups)) throw new Error('Invalid group response');
        if (!active) return;
        inboxGroupCache.set(key, result.groups);
        setGroupSnapshot({ key, groups: result.groups });
        setGroupLoadError(false);
      } catch {
        if (active) setGroupLoadError(!inboxGroupCache.has(key));
      } finally {
        inFlight = false;
      }
    };
    void load();
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 20000);
    return () => { active = false; window.clearInterval(interval); };
  }, [isLoaded, isSignedIn, user?.id, me.id, groupCacheKey, groupComposer, groupRefresh]);
  const [showSaved, setShowSaved] = useState(() => new URLSearchParams(window.location.search).get('view') === 'favorites' || new URLSearchParams(window.location.search).get('tab') === 'favorites');
  const savedMessages = useMemo(() => state.messages.filter(m => m.savedByIds?.includes(me.id) && !m.hiddenForIds?.includes(me.id) && (m.senderId === me.id || m.recipientId === me.id)).sort((a,b) => b.createdAt.localeCompare(a.createdAt)), [state.messages, me.id]);
  const threads = useThreads();
  const followed = new Set(state.follows[me.id] ?? []);
  const requests = threads.filter(({ other }) =>
    (!followed.has(other.id) || !(state.follows[other.id] ?? []).includes(me.id)) &&
    !requestDecisions[other.id] &&
    !state.messages.some(m => m.senderId === me.id && m.recipientId === other.id)
  );
  const visibleThreads = threads.filter(({ other }) => requestDecisions[other.id] !== 'rejected' && requestDecisions[other.id] !== 'blocked' && !requests.some(r => r.other.id === other.id));
  const [composing, setComposing] = useState(false);
  const [, navigate] = useLocation();
  const view = new URLSearchParams(window.location.search).get('view') ?? 'inbox';
  const pinStorageKey = user?.id ? `echo:pinned:${user.id}:${getActiveUniverseId(user.id)}:${me.id}` : '';
  useEffect(() => { try { setPinnedIds(pinStorageKey ? JSON.parse(localStorage.getItem(pinStorageKey) || '[]') : []); } catch { setPinnedIds([]); } }, [pinStorageKey]);
  const togglePin = (id: string) => { setPinnedIds(previous => { const next = previous.includes(id) ? previous.filter(item => item !== id) : [...previous, id]; if (pinStorageKey) localStorage.setItem(pinStorageKey, JSON.stringify(next)); return next; }); };
  const openView = (next: string) => { setMenuOpen(false); setShowSaved(next === 'favorites'); navigate(next === 'inbox' ? '/messages' : `/messages?view=${next}`); };
  const orderedThreads = [...visibleThreads].sort((a,b) => Number(pinnedIds.includes(b.other.id)) - Number(pinnedIds.includes(a.other.id)));
  const inboxGroups = groups.filter(g => g.participantIds.includes(me.id));
  // The authenticated group API already includes observer-enabled groups; keep them out of the ordinary inbox.
  const observerGroups = groups.filter(g => !g.participantIds.includes(me.id) && g.participantIds.length >= 3);
  const observerDms = groups.filter(g => !g.participantIds.includes(me.id) && g.participantIds.length === 2);
  const backToInbox = () => { if (view !== 'inbox' || showSaved) openView('inbox'); else navigate('/'); };


  const renderThreads = (threads: typeof orderedThreads) => (
    <>
      {threads.map(({ other, last, unread }) => (
            <li key={other.id} className="relative">
              <Link href={`/messages/${other.id}`} className="flex min-h-[62px] items-center gap-3 rounded-xl px-3 py-2 pr-11 hover:bg-secondary/60" data-testid={`link-thread-${other.id}`}>
                <span className="relative shrink-0"><CharacterAvatar character={other} size={46} />{recentlyActive(state, other.id) && <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-[3px] border-background bg-emerald-500" aria-label="Recently active" data-testid={`activity-thread-${other.id}`} />}</span>
                <div className="min-w-0 flex-1">
                  <div className={cn('flex min-w-0 items-center gap-1 text-[14px]', unread ? 'font-semibold' : 'font-medium')}>
                    <span className="truncate">{other.name}</span>
                    <VerifiedBadge account={other} className="h-3.5 w-3.5 shrink-0" />
                  </div>
                  <div className={cn('truncate text-[12.5px]', unread ? 'text-foreground' : 'text-muted-foreground')}>
                    {last
                      ? `${last.senderId === me.id ? t("Tú: ") : ''}${last.storyId ? t("Respondió a una historia · ") : last.postId ? t("Compartió una foto · ") : ''}${last.text || (last.attachments?.length ? (last.attachments[0].type === 'image' ? t("Foto") : last.attachments[0].type === 'video' ? t("Video") : t("Nota de voz")) : '')}`
                      : `@${other.handle}`}
                    {last && <span className="text-muted-foreground"> · {timeAgo(last.createdAt)}</span>}
                  </div>
                </div>
                {unread > 0 && (
                  <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground" data-testid={`badge-unread-${other.id}`}>
                    {unread}
                  </span>
                )}
              </Link>

              {view === 'inbox' && <button type="button" onClick={() => togglePin(other.id)} aria-label={pinnedIds.includes(other.id) ? "Desfijar conversación" : "Fijar conversación"} title={pinnedIds.includes(other.id) ? "Desfijar" : "Fijar"} className="absolute right-3 top-3 z-10 grid h-8 w-8 place-items-center rounded-full text-muted-foreground/70 hover:bg-secondary hover:text-foreground" data-testid={`button-pin-thread-${other.id}`}><Pin className={cn("h-3.5 w-3.5", pinnedIds.includes(other.id) && "fill-current text-primary")} /></button>}
              {view === 'requests' && <div className="mb-2 flex gap-2 px-3"><button type="button" onClick={() => void updateRequest(other.id, 'accepted')} className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Aceptar</button><button type="button" onClick={() => void updateRequest(other.id, 'rejected')} className="rounded-xl bg-secondary px-4 py-2 text-xs font-semibold">Rechazar</button><button type="button" onClick={() => void updateRequest(other.id, 'blocked')} className="rounded-xl bg-secondary px-4 py-2 text-xs font-semibold text-destructive">Bloquear</button></div>}
            </li>
          ))}
    </>
  );

  return (
    <div className="echo-inbox-page">
      <TopBar
        title={view === 'groups' ? t("Grupos") : t("Mensajes")}
        onBack={backToInbox}
        sub={`${t("Bandeja de")} ${me.name}`}
        right={
          <div className="flex items-center gap-1">
          <div className="relative">
            <button type="button" aria-label="Más opciones de mensajes" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)} className="tap flex h-10 w-10 items-center justify-center rounded-full hover:bg-secondary"><MoreHorizontal className="h-5 w-5" /></button>
            {menuOpen && <div className="absolute right-0 top-12 z-50 w-60 rounded-2xl border border-border bg-background p-2 shadow-xl">
              {([{ id: 'requests', label: 'Solicitudes' }, { id: 'archived', label: 'Archivados' }, { id: 'favorites', label: 'Mensajes destacados' }, { id: 'groups', label: 'Mis grupos' }, { id: 'observer-groups', label: 'Grupos de espectadora' }, { id: 'observer-dms', label: 'DMs de espectadora' }, { id: 'scenes', label: 'ECHO Scenes' }] as const).map(item => <button key={item.id} type="button" onClick={() => item.id === 'scenes' ? (setMenuOpen(false), navigate('/scenes')) : openView(item.id)} className="flex min-h-11 w-full items-center rounded-xl px-3 text-left text-sm hover:bg-secondary">{item.label}</button>)}
              <button type="button" onClick={() => { setMenuOpen(false); setGroupComposer(true); }} className="flex min-h-11 w-full items-center rounded-xl px-3 text-left text-sm hover:bg-secondary">Nuevo grupo</button>
            </div>}
          </div>
          <button
            onClick={() => view === "groups" ? setGroupComposer(true) : setComposing(true)}
            aria-label={view === "groups" ? "Nuevo grupo" : t("Nueva conversación")}
            className="tap grid h-10 w-10 place-items-center rounded-full hover:bg-secondary/80"
            data-testid="button-new-conversation"
          >
            <PenSquare className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />

          </button>
          </div>
        }
      />
      <nav className="echo-inbox-tabs" aria-label="Conversaciones">
        <button aria-current={view === 'inbox' || view === 'requests' ? 'page' : undefined} onClick={() => openView('inbox')}>{t("Mensajes")}</button>
        <button aria-current={view === 'groups' ? 'page' : undefined} onClick={() => openView('groups')}>Grupos</button>
        <Link href="/scenes">Escenas</Link>
      </nav>
      {view === 'inbox' && <>
        <div className="echo-inbox-notes" aria-label="Notas">
          <button className="echo-note-item" onClick={() => { setNoteDraft(activeNote(me)); setNoteError(''); setNoteOpen(true); }}>
            <span className="echo-note-bubble">{activeNote(me) || 'Dejá una nota…'}</span><CharacterAvatar character={me} size={54}/><span className="echo-note-label">Tu nota</span>
          </button>
          {notedPeers.map(c => <button key={c.id} className="echo-note-item" onClick={() => setReadNoteId(c.id)}><span className="echo-note-bubble">{activeNote(c)}</span><CharacterAvatar character={c} size={54}/><span className="echo-note-label">{c.name}</span></button>)}
        </div>
        <div className="echo-inbox-list-heading"><h2>{t("Mensajes")}</h2><button onClick={() => openView('requests')}>Solicitudes{requests.length ? ' ('+requests.length+')' : ''}</button></div>
      </>}
      <Sheet open={noteOpen} onClose={() => setNoteOpen(false)} title="Tu nota">
        <p className="text-xs text-muted-foreground">Visible durante 24 horas para tus seguidores mutuos.</p>
        <textarea aria-label="Tu nota" maxLength={60} value={noteDraft} onChange={e => setNoteDraft(e.target.value)} className="mt-3 w-full rounded-xl border border-border bg-background p-3 text-sm" placeholder="¿Qué estás pensando?"/>
        <p className="text-right text-xs text-muted-foreground">{noteDraft.length}/60</p>
        {noteError && <p role="alert" className="text-xs text-destructive">{noteError}</p>}
        <div className="mt-3 flex justify-end gap-2">{activeNote(me) && <button className="rounded-lg px-3 py-2 text-sm text-muted-foreground" onClick={() => {try { actions.setInboxNote(me.id,''); setNoteOpen(false); } catch(e) { setNoteError(String(e)); }}}>Eliminar</button>}<button disabled={!noteDraft.trim()} className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" onClick={() => {try { actions.setInboxNote(me.id,noteDraft); setNoteNow(Date.now()); setNoteOpen(false); } catch(e) { setNoteError(String(e)); }}}>Compartir</button></div>
      </Sheet>
      <Sheet open={!!readNote} onClose={() => setReadNoteId(null)} title={readNote?.name || 'Nota'}>{readNote && <div className="space-y-3"><p className="text-sm">{activeNote(readNote)}</p><Link href={`/messages/${readNote.id}`} className="block text-sm text-primary">Enviar mensaje</Link></div>}</Sheet>
      {view !== 'inbox' && view !== 'groups' && <div className="px-4 pt-4"><h2 className="text-lg font-semibold">{({ requests: 'Solicitudes', archived: 'Archivados', favorites: 'Mensajes destacados', groups: 'Mis grupos', 'observer-groups': 'Grupos de espectadora', 'observer-dms': 'DMs de espectadora' } as Record<string,string>)[view] ?? 'Mensajes'}</h2></div>}
      {requestError && <p role="alert" className="px-4 py-2 text-xs text-destructive">{requestError}</p>}
      {groupLoadError && <div role="alert" className="mx-4 my-2 flex items-center justify-between gap-3 rounded-xl border border-destructive/30 p-3 text-xs"><span>No se pudieron cargar los grupos. Tus conversaciones no se borraron.</span><button type="button" onClick={() => setGroupRefresh(v => v + 1)} className="shrink-0 rounded-lg bg-secondary px-3 py-2 font-semibold">Reintentar</button></div>}
      {requestLoading && view === 'requests' && <p role="status" className="px-4 py-2 text-xs text-muted-foreground">Cargando solicitudes…</p>}
      {view === 'observer-dms' ? <section className="px-2 pt-4"><ul>{observerDms.map(group => <li key={group.id}><Link href={`/messages/group/${group.id}?from=observer-dms`} className="flex min-h-[72px] items-center gap-3 rounded-2xl px-3 py-3 hover:bg-secondary/60"><GroupInboxAvatar avatar={group.avatar} name={group.name} resolveMedia={resolveMedia} /><div><p className="font-semibold">{group.name}</p><p className="text-xs text-muted-foreground">{group.participantIds.map(id => character(id)?.name ?? id).join(', ')}</p></div><Eye className="ml-auto h-4 w-4" /></Link></li>)}</ul>{observerDms.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">No hay DMs de espectadora para mostrar.</p>}</section> : view === 'observer-groups' || view === 'groups' ? <section className="px-2 pt-4"><ul>{(view === 'groups' ? inboxGroups.filter(g => !g.archived) : observerGroups).map(group => <li key={group.id}><Link href={`/messages/group/${group.id}?from=${view}`} className="flex min-h-[72px] items-center gap-3 rounded-2xl px-3 py-3 hover:bg-secondary/60"><GroupInboxAvatar avatar={group.avatar} name={group.name} resolveMedia={resolveMedia} /><div><p className="font-semibold">{group.name}</p><p className="text-xs text-muted-foreground">{group.participantIds.map(id => character(id)?.name ?? id).join(', ')}</p></div>{view === 'observer-groups' && <Eye className="ml-auto h-4 w-4"/>}</Link></li>)}</ul>{(view === 'groups' ? inboxGroups : observerGroups).length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">No hay grupos para mostrar.</p>}</section> : showSaved || view === 'favorites' ? (
        <section className="px-3 pt-4" data-testid="list-saved-messages">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-semibold">{t('Mensajes favoritos')}</h2><span className="text-xs text-muted-foreground">{savedMessages.length}</span></div>
          {savedMessages.length === 0 ? <p className="py-12 text-center text-sm text-muted-foreground">{t('Todavía no guardaste ningún mensaje. Tocá el marcador de un mensaje para encontrarlo aquí.')}</p> : (
            <ul className="space-y-2">{savedMessages.map(m => { const otherId = m.senderId === me.id ? m.recipientId : m.senderId; const other = character(otherId); return <li key={m.id} className="flex items-center gap-2 rounded-2xl border border-border/60 bg-card p-3">
              {other && <CharacterAvatar character={other} size={40} />}
              <Link href={`/messages/${otherId}?saved=${encodeURIComponent(m.id)}`} className="min-w-0 flex-1" data-testid={`link-saved-message-${m.id}`}><p className="text-xs font-semibold">{other?.name ?? t('Conversación')} · {timeAgo(m.createdAt)}</p><p className="mt-1 line-clamp-2 break-words text-sm text-muted-foreground">{m.text || (m.attachments?.length ? t('Archivo adjunto') : t('Mensaje'))}</p></Link>
              <button type="button" onClick={() => actions.toggleSaveMessage(m.id)} aria-label={t('Quitar de favoritos')} className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-secondary" data-testid={`button-unsave-message-${m.id}`}><Bookmark className="h-5 w-5 fill-primary text-primary" /></button>
            </li>; })}</ul>
          )}
        </section>
      ) : (view === 'requests' ? !requestLoading && requests.length === 0 : view === 'archived' ? inboxGroups.filter(g => g.archived).length === 0 : view === 'inbox' ? orderedThreads.length === 0 : true) ? (
        <div className="flex flex-col items-center px-8 py-20 text-center" data-testid="empty-messages">
          <div className="mb-5 grid h-16 w-16 place-items-center rounded-full border border-dashed border-primary/40 text-primary">
            <PenSquare className="h-6 w-6" strokeWidth={1.5} />
          </div>
          <p className="font-display text-xl font-light tracking-wide">{t("Aún no hay mensajes")}</p>
          <p className="mt-2 max-w-[280px] text-sm leading-relaxed text-muted-foreground">
            {t('Escribe a alguien de tu universo. La conversación aparecerá aquí cuando envíes el primer mensaje.')}
          </p>
          <button
            onClick={() => setComposing(true)}
            className="tap mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground"
            data-testid="button-empty-new-conversation"
          >
            <PenSquare className="h-4 w-4" strokeWidth={2} /> {t("Nueva conversación")}
          </button>
        </div>
      ) : (
        <ul className="px-1 pt-3" data-testid="list-threads">
          {view === 'inbox' && renderThreads(orderedThreads.filter(thread => pinnedIds.includes(thread.other.id)))}
          {view !== 'requests' && (view === 'archived' ? inboxGroups.filter(group => group.archived) : []).map(group => <li key={group.id}><Link href={`/messages/group/${group.id}`} className="flex min-h-[62px] items-center gap-3 rounded-xl px-3 py-2 hover:bg-secondary/60"><GroupInboxAvatar avatar={group.avatar} name={group.name} resolveMedia={resolveMedia} /><div className="min-w-0 flex-1"><p className="truncate font-semibold">{group.name}</p><p className="truncate text-xs text-muted-foreground">{group.participantIds.map(id => character(id)?.name ?? id).join(", ")}</p></div>{!group.muted && !!group.unreadCount && <span aria-label={`${group.unreadCount} mensajes sin leer`} className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">{group.unreadCount > 99 ? "99+" : group.unreadCount}</span>}{group.muted && <BellOff className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="Silenciado" />}</Link></li>)}
          {view === 'inbox' ? renderThreads(orderedThreads.filter(thread => !pinnedIds.includes(thread.other.id))) : view === 'requests' ? renderThreads(requests) : null}
        </ul>
      )}
      <p className="px-6 pt-6 text-center text-[11.5px] leading-relaxed text-muted-foreground/70">
        {t('Los personajes con autonomía activada pueden responderte por aquí. Las respuestas pueden tardar unos minutos.')}
      </p>
      <NewConversationSheet open={composing} onClose={() => setComposing(false)} />
      <NewGroupSheet open={groupComposer} onClose={() => setGroupComposer(false)} />
    </div>
  );
}

function NewConversationSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useMessagesText();
  const language = useLanguage();
  const { state, me } = useSocial();
  const [, navigate] = useLocation();
  const [q, setQ] = useState('');
  const accounts = useMemo(() => {
    const term = normalize(q.trim().replace(/^@/, ''));
    return state.characters
      .filter((c) => c.id !== me.id && !c.archived)
      .filter((c) => !term || normalize(c.name).includes(term) || normalize(c.handle).includes(term))
      .sort((a, b) => a.name.localeCompare(b.name, language));
  }, [state.characters, me.id, q]);

  const close = () => {
    setQ('');
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title={t("Nueva conversación")} testId="sheet-new-conversation">
      <label className="sticky top-0 z-10 -mx-1 mb-2 flex items-center gap-2 rounded-2xl border border-input bg-background px-4">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Buscar por nombre o @usuario")}
          aria-label={t("Buscar cuenta")}
          className="h-11 min-w-0 flex-1 bg-transparent text-[14px] placeholder:text-muted-foreground focus:outline-none"
          data-testid="input-search-accounts"
        />
      </label>
      {accounts.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground" data-testid="text-no-accounts">
          {q ? t('Ninguna cuenta coincide con tu búsqueda.') : t('No hay otras cuentas activas.')}
        </p>
      ) : (
        <ul className="flex flex-col">
          {accounts.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => {
                  close();
                  navigate(`/messages/${c.id}`);
                }}
                className="tap flex min-h-[60px] w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-secondary/70"
                data-testid={`button-choose-account-${c.id}`}
              >
                <CharacterAvatar character={c} size={44} />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1 text-[14px] font-medium">
                    <span className="truncate">{c.name}</span>
                    <VerifiedBadge account={c} className="h-3.5 w-3.5 shrink-0" />
                  </div>
                  <div className="truncate text-xs text-muted-foreground">@{c.handle}</div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function NewGroupSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const { user } = useUser();
  const { me, state } = useSocial();
  const [, navigate] = useLocation();
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const members = state.characters.filter(c => c.id !== me.id && !c.archived);
  const create = async () => {
    if (!name.trim() || selected.length < 2 || saving || !user?.id) return;
    setSaving(true); setError('');
    try {
      const group = await customFetch<{ id: string }>('/api/group-dms', {
        method: 'POST', responseType: 'json', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ universeId: getActiveUniverseId(user.id), actorId: me.id, name: name.trim(), participantIds: selected }),
      });
      onClose(); setName(''); setSelected([]); navigate(`/messages/group/${group.id}`);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : '';
      setError(detail ? `No se pudo crear el grupo: ${detail}` : 'No se pudo crear el grupo. Intentá nuevamente.');
    }
    finally { setSaving(false); }
  };
  return <Sheet open={open} onClose={onClose} title="Nuevo grupo" testId="sheet-new-group">
    <label className="block text-sm font-medium">Nombre del grupo</label>
    <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Ej. PRETTY VIOLENCE" className="mt-2 h-11 w-full rounded-xl border border-input bg-background px-3" />
    <p className="mt-5 mb-2 text-sm font-medium">Seleccioná al menos dos participantes</p>
    <div className="max-h-72 space-y-1 overflow-y-auto">{members.map(c => <label key={c.id} className="flex min-h-12 items-center gap-3 rounded-xl px-2 hover:bg-secondary">
      <input type="checkbox" checked={selected.includes(c.id)} onChange={e => setSelected(old => e.target.checked ? [...old, c.id] : old.filter(id => id !== c.id))} />
      <CharacterAvatar character={c} size={36} /><span className="text-sm">{c.name}</span>
    </label>)}</div>
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    <button onClick={() => void create()} disabled={!name.trim() || selected.length < 2 || saving} className="mt-5 h-11 w-full rounded-full bg-primary font-semibold text-primary-foreground disabled:opacity-50">Crear grupo</button>
  </Sheet>;
}
