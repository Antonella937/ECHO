import { useLanguage } from '@/lib/i18n';
import { recentlyActive } from '@/domain/activity';
import { useDiscoveryText } from '@/lib/discovery-translations';
import { useMemo, useState } from 'react';
import { Link, useLocation, useParams, useSearch } from 'wouter';
import { Archive, LockKeyhole, Bookmark, Grid3x3, UserSquare2, MapPin, MessageCircle, Pencil, PlusSquare, Repeat2, Settings, Smartphone } from 'lucide-react';
import { useSocial } from '@/store/social-store';
import { TopBar, useBack } from '@/components/echo/top-bar';
import { SocialText } from '@/components/echo/social-text';
import { CharacterAvatar } from '@/components/echo/avatar';
import { PhotoGrid } from '@/components/echo/photo-grid';
import { EmptyState } from '@/components/echo/skeletons';
import { useStoryViewer } from '@/components/echo/story-viewer';
import { byDateDesc } from '@/hooks/use-social-selectors';
import { toast } from '@/hooks/use-toast';
import { AccountEditor } from '@/components/echo/account-editor';
import { VerifiedBadge } from '@/components/echo/verified-badge';
import { realFollowCounts } from '@/components/echo/account-stats';
import { HighlightsRow } from '@/components/echo/highlights';
import { getOrderedPinnedPosts } from '@/domain/social-features';
import { cn } from '@/lib/utils';
import { canViewStory, isStoryActive } from '@/domain/social-features';
import { accountTypes, shownCount, formatCount } from '@/domain/accounts';

export default function ProfilePage() {
  const t = useDiscoveryText();
  const language = useLanguage();
  const { id } = useParams<{ id: string }>();
  const { state, me, character, actions } = useSocial();
  const [location, navigate] = useLocation();
  const search = useSearch();
  const back = useBack();
  const { openStories } = useStoryViewer();
  const person = character(id);
  const [editing, setEditing] = useState(false);
  const [showMutualFollowers, setShowMutualFollowers] = useState(false);
  const tab = new URLSearchParams(search).get('tab') === 'tagged' ? 'tagged' : 'posts';
  const selectTab = (nextTab: typeof tab) => {
    if (nextTab === tab) return;
    const params = new URLSearchParams(search);
    if (nextTab === 'tagged') params.set('tab', nextTab);
    else params.delete('tab');
    const query = params.toString();
    navigate(query ? `${location}?${query}` : location, { replace: true });
  };
  const posts = useMemo(() => {
    const own = state.posts.filter((p) => p.authorId === id || p.collaboratorIds?.includes(id!)).sort(byDateDesc);
    const pinned = getOrderedPinnedPosts(state, id!).slice(0, 3);
    const pinnedIds = new Set(pinned.map(p => p.id));
    return [...pinned, ...own.filter(p => !pinnedIds.has(p.id))];
  }, [state.posts, id]);
  const tagged = useMemo(() => state.posts.filter((p) => p.authorId !== id && p.taggedAccountIds?.includes(id)).sort(byDateDesc), [state.posts, id]);

  if (!person)
    return (
      <div>
        <TopBar title={t("Perfil")} onBack={back} />
        <EmptyState title={t("Este perfil no existe")} body={t("Puede que la cuenta ya no exista en tu universo.")} />
      </div>
    );

  const isMe = person.id === me.id;
  const isFollowing = (state.follows[me.id] ?? []).includes(person.id);
  const isRequested = (state.followRequests?.[person.id] ?? []).includes(me.id);
  const canSeeContent = isMe || !person.privateAccount || isFollowing;
  const pendingRequests = state.followRequests?.[me.id] ?? [];
  const pendingCollaborations = state.posts.filter(p => p.collaborationInvites?.includes(me.id));
  const stories = state.stories.filter((s) => s.authorId === person.id && isStoryActive(s) && canViewStory(s, me.id, state));
  const unseen = !isMe && stories.some((s) => !s.seenBy.includes(me.id));
  const myFollowing = new Set(state.follows[me.id] ?? []);
  const mutualFollowers = state.characters.filter((c) => c.id !== me.id && c.id !== person.id && !c.archived && myFollowing.has(c.id) && (state.follows[c.id] ?? []).includes(person.id));
  const mutualLabel = ({ es: 'Seguido por', en: 'Followed by', pt: 'Seguido por', fr: 'Suivi par', de: 'Gefolgt von', it: 'Seguito da', ko: '팔로우한 사람', ja: 'フォロー中', zh: '关注者' } as Record<string, string>)[language] ?? 'Followed by';
  const moreLabel = ({ es: 'y {count} personas más', en: 'and {count} more', pt: 'e mais {count}', fr: 'et {count} autres', de: 'und {count} weitere', it: 'e altri {count}', ko: '외 {count}명', ja: 'ほか{count}人', zh: '及其他{count}人' } as Record<string, string>)[language] ?? 'and {count} more';
  const real = realFollowCounts(state, person.id);
  const followers = shownCount(person.displayMetrics?.followers, real.followers);
  const following = shownCount(person.displayMetrics?.following, real.following);

  return (
    <div className="echo-v2-profile">
      <TopBar
        title={`@${person.handle}`}
        onBack={back}
        right={
          <>
            {!person.archived && (
              <Link href={`/phone/${encodeURIComponent(person.id)}`}
                aria-label={language === 'es' ? 'Abrir celular' : 'Open phone'}
                title={language === 'es' ? 'Abrir celular' : 'Open phone'}
                className="tap grid h-11 w-11 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
                data-testid="link-profile-phone">
                <span className="grid size-8 place-items-center rounded-full border border-border">
                  <Smartphone size={16} aria-hidden="true" />
                </span>
              </Link>
            )}
            {isMe && <>
              <Link href="/saved" aria-label={t("Guardados")} className="tap grid h-11 w-11 place-items-center rounded-full hover:bg-secondary" data-testid="link-profile-saved">
                <Bookmark className="h-[22px] w-[22px]" strokeWidth={1.6} />
              </Link>
              <Link href="/settings" aria-label={t("Ajustes")} className="tap grid h-11 w-11 place-items-center rounded-full hover:bg-secondary" data-testid="link-profile-settings">
                <Settings className="h-[22px] w-[22px]" strokeWidth={1.6} />
              </Link>
            </>}
          </>
        }
      />

      <section className="px-5 pt-5">
        <div className="flex items-center gap-4">
          <button
            onClick={() => (stories.length ? openStories(person.id, true) : undefined)}
            className="tap shrink-0 rounded-full"
            aria-label={stories.length ? `${t("Ver historias de")} ${person.name}` : person.name}
            disabled={!stories.length}
            data-testid="button-profile-avatar"
          >
            <CharacterAvatar character={person} size={88} ring={stories.length ? (stories.some(s => s.closeFriendsOnly) ? 'close-friends' : (unseen ? 'unseen' : 'seen')) : 'none'} />
          </button>
          <dl className="grid flex-1 grid-cols-3 text-center">
            <Stat value={posts.length} label={t(posts.length === 1 ? "publicación" : "publicaciones")} testId="text-count-posts" />
            <Stat value={followers} label={t("seguidores")} testId="text-count-followers" />
            <Stat value={following} label={t("seguidos")} testId="text-count-following" />
          </dl>
        </div>

        <div className="mt-4">
          <h2 className="text-[20px] font-semibold tracking-tight" data-testid="text-profile-name"><span className="inline-flex min-w-0 items-center gap-1.5"><span className="truncate">{person.name}</span><VerifiedBadge account={person} className="h-[18px] w-[18px] shrink-0" /></span></h2>
          <p className="text-sm text-muted-foreground">@{person.handle} · {person.occupation || accountTypes[person.accountType ?? 'personal']}</p>
          {person.accountType && person.accountType !== 'personal' && <p className="mt-1 text-xs text-muted-foreground">{person.professionalCategory || t(accountTypes[person.accountType])}</p>}
          {person.accountType && person.accountType !== 'personal' && (person.contactEmail || person.website) && <div className="mt-2 flex flex-wrap gap-3 text-xs">{person.contactEmail && <a href={`mailto:${person.contactEmail}`} className="text-primary">{t('Contacto')}</a>}{person.website && /^https?:\/\//i.test(person.website) && <a href={person.website} target="_blank" rel="noopener noreferrer" className="text-primary">{t('Sitio web')}</a>}</div>}
          {recentlyActive(state, person.id) && <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="status-recent-activity"><span className="h-2 w-2 rounded-full bg-emerald-500" />{({ es: 'Actividad reciente', en: 'Recently active', pt: 'Atividade recente', fr: 'Activité récente', de: 'Kürzlich aktiv', it: 'Attività recente', ko: '최근 활동', ja: '最近のアクティビティ', zh: '最近活跃' } as Record<string,string>)[language] ?? 'Recently active'}</p>}
          {person.privateAccount && <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><LockKeyhole className="h-3.5 w-3.5" /> {t('Cuenta privada')}</p>}
          {person.archived && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs text-muted-foreground" data-testid="status-profile-archived">
              <Archive className="h-3.5 w-3.5" /> {t("Cuenta archivada · historial conservado")}
            </p>
          )}
          <p className="mt-2 max-w-[440px] whitespace-pre-wrap break-words text-[14.5px] leading-relaxed text-foreground/90" data-testid="text-profile-bio"><SocialText text={person.bio}/></p>
          {person.location && <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" strokeWidth={1.6} /> {person.location}
          </p>}
        </div>

        {isMe && pendingCollaborations.length > 0 && <section className="mt-4 space-y-2" data-testid="pending-collaborations">
          <h3 className="text-sm font-semibold">{t('Invitaciones a colaborar')} ({pendingCollaborations.length})</h3>
          {pendingCollaborations.map(post => <div key={post.id} className="flex items-center gap-2 rounded-xl border border-border p-3 text-sm">
            <Link href={`/p/${post.id}`} className="min-w-0 flex-1 truncate">@{character(post.authorId)?.handle ?? post.authorId} · {post.caption || t('Publicación')}</Link>
            <button type="button" onClick={() => actions.respondCollaboration(post.id, true)} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">{t('Aceptar')}</button>
            <button type="button" onClick={() => actions.respondCollaboration(post.id, false)} className="rounded-lg bg-secondary px-3 py-2 text-xs font-semibold">{t('Rechazar')}</button>
          </div>)}
        </section>}
        {isMe && pendingRequests.length > 0 && <div className="mt-4 space-y-2">{pendingRequests.map(requesterId => { const requester = character(requesterId); return requester && <div key={requesterId} className="flex items-center gap-2 rounded-xl border border-border p-2 text-sm"><CharacterAvatar character={requester} size={32} /><span className="min-w-0 flex-1 truncate">@{requester.handle}</span><button className="rounded-lg bg-primary px-2 py-2 text-primary-foreground" onClick={() => actions.respondFollowRequest(requesterId, true)}>{t('Aceptar')}</button><button className="rounded-lg bg-secondary px-2 py-2" onClick={() => actions.respondFollowRequest(requesterId, false)}>{t('Rechazar')}</button></div>; })}</div>}
        {isMe ? (
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Link href="/create" className="tap col-span-2 flex h-11 items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground" data-testid="link-profile-create">
              <PlusSquare className="h-4 w-4" strokeWidth={2} /> {t("Nueva publicación")}
            </Link>
            <button onClick={() => setEditing(true)} className="tap flex h-11 items-center justify-center gap-2 rounded-full bg-secondary/80 text-sm font-semibold" data-testid="button-profile-edit">
              <Pencil className="h-4 w-4 shrink-0" strokeWidth={1.8} /> {t("Editar perfil")}
            </button>
            <Link href="/settings" className="tap flex h-11 items-center justify-center gap-2 rounded-full bg-secondary/80 text-sm font-semibold hover:bg-secondary/80" data-testid="link-profile-identity">
              <Repeat2 className="h-4 w-4 shrink-0" strokeWidth={1.8} /> {t("Cambiar identidad")}
            </Link>
            <Link href={`/characters/${person.id}/edit`} className="tap col-span-2 flex h-11 items-center justify-center gap-2 rounded-full border border-border/60 text-sm font-semibold text-foreground/90" data-testid="link-profile-character-me">
              {person.accountType && person.accountType !== "personal" ? ({ es: "Ficha de la cuenta", en: "Account details", pt: "Detalhes da conta", fr: "Détails du compte", de: "Kontodetails", it: "Dettagli account", ko: "계정 정보", ja: "アカウント詳細", zh: "账号详情" }[language] ?? "Account details") : t("Ficha de personaje")}
            </Link>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button
              onClick={() => navigate(`/messages/${person.id}`)}
              className="tap flex h-11 items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground"
              data-testid="button-profile-message"
            >
              <MessageCircle className="h-4 w-4 shrink-0" strokeWidth={2} /> {t("Mensaje")}
            </button>
            <button type="button" disabled={person.archived} onClick={() => actions.toggleFollow(person.id)} className="tap flex h-11 items-center justify-center rounded-xl bg-secondary text-sm font-semibold disabled:opacity-50" data-testid="button-profile-follow">{isFollowing ? t("Siguiendo") : isRequested ? t("Solicitado") : person.privateAccount ? t("Solicitar seguir") : t("Seguir")}</button>
            <button onClick={() => setEditing(true)} className="tap col-span-2 flex h-11 items-center justify-center gap-2 rounded-full border border-border/60 text-sm font-semibold text-foreground/90" data-testid="button-profile-edit">
              <Pencil className="h-4 w-4 shrink-0" strokeWidth={1.8} /> {t("Editar perfil")}
            </button>
            <Link href={`/characters/${person.id}/edit`} className="tap col-span-2 flex h-11 items-center justify-center gap-2 rounded-full border border-border/60 text-sm font-semibold text-foreground/90" data-testid="link-profile-character">
              {t("Ficha de personaje")}
            </Link>
          </div>
        )}

        {mutualFollowers.length > 0 && (
          <div className="mt-6 min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex shrink-0 -space-x-2">
                {mutualFollowers.slice(0, 2).map((f) => <CharacterAvatar key={f.id} character={f} size={24} className="rounded-full ring-2 ring-background" />)}
              </div>
              <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {mutualLabel}{' '}
                {mutualFollowers.slice(0, 2).map((f, i) => (
                  <span key={f.id}>
                    {i > 0 ? ', ' : ''}
                    <Link href={`/profile/${f.id}`} className="font-semibold text-foreground" data-testid={`link-profile-friend-${f.id}`}>{f.name.split(' ')[0]}</Link>
                  </span>
                ))}
                {mutualFollowers.length > 2 && (
                  <> <button type="button" className="font-semibold text-foreground" onClick={() => setShowMutualFollowers(!showMutualFollowers)}>{moreLabel.replace('{count}', String(mutualFollowers.length - 2))}</button></>
                )}
              </p>
            </div>
            {showMutualFollowers && mutualFollowers.length > 2 && (
              <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-border p-2">
                {mutualFollowers.map((f) => (
                  <Link key={f.id} href={`/profile/${f.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-secondary">
                    <CharacterAvatar character={f} size={28} /><span className="truncate">@{f.handle}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <div className="px-5"><HighlightsRow authorId={person.id} isMe={isMe} /></div>

      <div className="mt-6 flex justify-center border-t border-border/70" role="tablist">
        {([['posts', 'Fotos', Grid3x3], ['tagged', 'Etiquetas', UserSquare2]] as const).map(([k, label, Icon]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => selectTab(k)}
            className={cn('-mt-px flex h-12 items-center gap-2 border-t px-6 text-xs font-semibold tracking-tight', tab === k ? 'border-foreground' : 'border-transparent text-muted-foreground')}
            data-testid={`tab-profile-${k}`}>
            <Icon className="h-4 w-4" strokeWidth={1.8} /> {t(label)}
          </button>
        ))}
      </div>

      {!canSeeContent ? <EmptyState title={t('Esta cuenta es privada')} body={t('Seguí esta cuenta para ver sus publicaciones.')} /> : tab === 'tagged' ? (
        tagged.length === 0
          ? <EmptyState title={isMe ? t("Nadie te etiquetó todavía") : t("Sin etiquetas")} body={t("Las publicaciones donde aparezca esta cuenta se verán aquí.")} />
          : <PhotoGrid posts={tagged} />
      ) : posts.length === 0 ? (
        <EmptyState
          title={isMe ? t("Tu cuadrícula está en blanco") : t("Aún no ha publicado")}
          body={isMe ? t('La primera foto siempre cuesta. Después ya no.') : `${person.name.split(' ')[0]} ${t('todavía no ha compartido nada.')}`}
          action={isMe && <Link href="/create" className="inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground" data-testid="link-profile-empty-create">{t("Publicar")}</Link>}
        />
      ) : (
        <PhotoGrid posts={posts} showPinned continuous />
      )}
      <AccountEditor open={editing} accountId={person.id} onClose={() => setEditing(false)} />
    </div>
  );
}

function Stat({ value, label, testId }: { value: number; label: string; testId: string }) {
  const shown = formatCount(value);
  return (
    <div>
      <dd className="text-[clamp(15px,4.4vw,23px)] font-semibold tabular-nums" data-testid={testId}>{shown}</dd>
      <dt className="text-[clamp(10px,2.9vw,13px)] text-muted-foreground">{label}</dt>
    </div>
  );
}
