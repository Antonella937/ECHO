import { rewindDm } from '@/domain/dm-rewind';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { applyEvent, makeEvent, uid, type EventSource, type SocialEvent, type SocialEventPayload } from '@/domain/events';
import { threadIdFor, type Character, type CharacterId, type ImageStyle, type SocialState } from '@/domain/types';
import type { ActivityAdapter } from '@/domain/providers';
import { createSeedState } from './seed';
import { UniverseSync, type SyncView } from './synchronization';
import { SyncNotices } from './sync-notices';
import { archiveAccount, editAccount, editPostMetrics, editStoryMetrics, validateAccount, type AccountInput, type PostMetrics, type StoryMetrics } from '@/domain/accounts';
import { deleteUnusedAccount, duplicateCharacter } from '@/domain/character-core';
import { validatePostMedia } from '@/domain/post-media';
import type { Post, PostMedia } from '@/domain/types';
import type { Appearance, MessageAttachment, StoryHighlight } from '@/domain/types';
import { editSocialPost, setPinnedPost, movePinnedPost, toggleReaction, saveHighlight, mentionNotifications, isStoryActive, canViewStory, canRepostMentionedStory, addStoryComment, removeStoryComment, type PostEdit } from '@/domain/social-features';
import { getActiveUniverseId } from './persistence';
import { MediaScopeContext } from '@/lib/media';
import { playMessageSound } from '@/lib/message-sounds';

export interface SocialActions {
  editPost(id: string, patch: Partial<PostEdit>, expected?: Partial<PostEdit> & Pick<Partial<Post>, 'image'>): void;
  recoverLegacyMedia(oldPath: string, newPath: string): void;
  pinPost(id: string, pinned: boolean): void;
  movePinnedPost(id: string, direction: -1 | 1): void;
  reactStory(id: string, value: string): void;
  addStoryComment(id: string, text: string): void;
  deleteStoryComment(id: string, commentId: string): void;
  toggleStoryLike(id: string): void;
  saveHighlight(highlight: StoryHighlight, expected?: StoryHighlight): void;
  deleteHighlight(id: string): void;
  reactMessage(id: string, value: string): void;
  hideMessage(id: string): void;
  rewindMessage(peerId:string,anchorId:string,expectedIds:string[]):void;
  editMessage(id: string, text: string): void;
  toggleSaveMessage(id: string): void;
  applyTweakedMessage(id: string, expectedText: string, nextText: string): void;
  setAppearance(appearance: Appearance): void;
  setImageStyle(style: ImageStyle): void;
  createAccount(input: AccountInput): string;
  createLinkedAccount(sourceId: string, input: AccountInput): string;
  updateAccount(id: string, input: AccountInput, expected?: AccountInput): void;
  archiveAccount(id: string, archived: boolean): void;
  duplicateAccount(id: string): string;
  deleteAccount(id: string): void;
  updatePostMetrics(id: string, metrics: PostMetrics, expected?: PostMetrics): void;
  updateStoryMetrics(id: string, metrics: StoryMetrics, expected?: StoryMetrics): void;
  updateStoryCast(id: string, ids: string[]): void;
  updatePostCast(id: string, ids: string[]): void;
  toggleFollow(targetId: string): void;
  respondFollowRequest(requesterId: string, accept: boolean): void;
  setPrivateAccount(accountId: string, value: boolean): void;
  toggleLike(postId: string): void;
  toggleSave(postId: string): void;
  addComment(postId: string, text: string, parentId?: string | null, replyToAuthorId?: string | null): void;
  toggleCommentLike(commentId: string): void;
  editComment(commentId: string, text: string): void;
  deleteComment(commentId: string): void;
  addCommunityComment(postId: string, handle: string, text: string): void;
  respondCollaboration(postId: string, accept: boolean): void;
  votePoll(postId: string, optionId: string): void;
  createPost(input: { image: string; media?: PostMedia[]; caption: string; location: string; taggedAccountIds?: string[]; depictedCharacterIds?: string[]; collaborationInvites?: string[]; poll?: import('@/domain/types').Post['poll']; commentsEnabled?: boolean; musicClip?: import('@/domain/types').MusicClip }): string;
  createStory(input: { image: string; mediaMimeType?: string; caption: string; mentionedAccountIds?: string[]; depictedCharacterIds?: string[]; music?: import('@workspace/api-client-react').StoryMusic; closeFriendsOnly?: boolean; musicClip?: import('@/domain/types').MusicClip; repostOfPostId?: string }): string;
  repostMentionedStory(storyId: string, caption?: string): string;
  deletePost(postId: string): void;
  deleteStory(storyId: string): void;
  toggleCloseFriend(characterId: string): void;
  seeStory(storyId: string): void;
  sendMessage(to: CharacterId, text: string, extra?: { storyId?: string; postId?: string; quoteMessageId?: string; attachments?: MessageAttachment[]; musicTrackId?: string; musicTitle?: string }): void;
  markThreadRead(otherId: CharacterId): void;
  markNotificationRead(id: string): void;
  markAllNotificationsRead(): void;
  switchIdentity(id: CharacterId): void;
  setPrimaryIdentity(id: CharacterId): void;
  retrySync(): Promise<void>;
  refreshAfterApproval(): Promise<void>;
  resetAll(): Promise<void>;
}

interface StoreValue {
  universeId: string;
  state: SocialState;
  me: Character;
  storageError: string | null;
  lastSavedAt: number | null;
  syncing: boolean;
  syncConflictCount: number;
  actions: SocialActions;
  dispatch(payload: SocialEventPayload, source?: EventSource): SocialEvent;
  adapter: ActivityAdapter;
  character(id: CharacterId): Character | undefined;
}

const Ctx = createContext<StoreValue | null>(null);

export function SocialStoreProvider({ children, fallback, userId }: { children: ReactNode; fallback: ReactNode; userId: string }) {
  const [mediaUniverseId] = useState(() => getActiveUniverseId(userId));
  const [view, setView] = useState<SyncView>({
    state: null, error: null, busy: false, lastSavedAt: null,
    conflicts: [], legacyAvailable: false, importVerified: false, importing: false,
  });
  const { state, error: storageError, busy: syncing, lastSavedAt } = view;
  const stateRef = useRef<SocialState | null>(null);
  const coordinator = useRef<UniverseSync | null>(null);
  stateRef.current = state;

  useEffect(() => {
    const engine = new UniverseSync(userId, createSeedState, next => {
      stateRef.current = next.state;
      setView(next);
    }, undefined, mediaUniverseId);
    coordinator.current = engine;
    void engine.initialize();
    // Focus, visibility and online events can fire together on mobile. Coalesce
    // them so one return to the app cannot trigger several revision requests.
    let lastRefresh = 0;
    const refresh = () => {
      if (document.visibilityState === 'hidden' || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastRefresh < 15000) return;
      lastRefresh = now;
      void engine.sync();
    };
    // Poll a small revision token; download the universe only when it changed.
    const timer = window.setInterval(refresh, 20000);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      engine.stop();
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId]);

  useEffect(() => {
    if (!state || view.conflicts.length) return;
    const t = setTimeout(() => void coordinator.current?.sync(), 400);
    return () => clearTimeout(t);
  }, [state, view.conflicts.length]);

  const retrySync = useCallback(async () => {
    const engine = coordinator.current;
    if (!engine) throw new Error('La sincronización no está disponible. Volvé a abrir ECHO antes de recuperar fotos.');
    if (!engine.view.state) await engine.initialize();
    else await engine.sync();
    if (engine.view.error || engine.view.conflicts.length)
      throw new Error(engine.view.error ?? 'Resuelve los cambios en conflicto para continuar.');
  }, []);

  const refreshAfterApproval = useCallback(async () => {
    const engine = coordinator.current;
    if (!engine) throw new Error('Sync unavailable');
    await engine.refreshAfterApproval();
  }, []);

  const dispatch = useCallback((payload: SocialEventPayload, source: EventSource = 'user') => {
    const ev = makeEvent(payload, source);
    coordinator.current?.edit(s => applyEvent(s, ev));
    return ev;
  }, []);

  const adapter = useMemo<ActivityAdapter>(
    () => ({ ingest: (events) => coordinator.current?.edit(s => events.reduce(applyEvent, s)) }),
    [],
  );

  const meId = state?.currentCharacterId;

  const actions = useMemo<SocialActions>(() => {
    const cur = () => stateRef.current!;
    const myId = () => cur().currentCharacterId;
    const send: SocialActions['sendMessage'] = (to, text, extra) => {
      const engine = coordinator.current;
      if (!engine?.view.state || engine.view.conflicts.length || engine.view.importing) throw new Error('Hay cambios pendientes de resolver. Tu borrador sigue aquí.');
      if (!cur().characters.some(c => c.id === to && !c.archived) || to === myId()) throw new Error('Elegí una cuenta disponible.');
      if (!text.trim() && !extra?.attachments?.length && !extra?.postId && !extra?.storyId && !extra?.musicTrackId) return;
      if (extra?.quoteMessageId && !cur().messages.some(m => m.id === extra.quoteMessageId && m.threadId === threadIdFor(myId(), to)))
        throw new Error('La cita debe pertenecer a esta conversación.');
      // Sending a reply means the sender has already engaged with this thread.
      // Clear older incoming unread markers before appending the outgoing message.
      const threadId = threadIdFor(myId(), to);
      const read = cur().messages.some(m => m.threadId === threadId && m.recipientId === myId() && !m.readBy.includes(myId())) ? makeEvent({type:'thread.read',threadId,actorId:myId()},'user') : null;
      const sent = makeEvent({ type: 'message.sent', message: { id: uid('m'), threadId, senderId: myId(), recipientId: to,
        text: text.trim(), createdAt: new Date().toISOString(), storyId: extra?.storyId ?? null, postId: extra?.postId ?? null,
        readBy: [myId()], origin: 'user', ...(extra?.quoteMessageId ? { quoteMessageId: extra.quoteMessageId } : {}),
        ...(extra?.attachments?.length ? { attachments: extra.attachments } : {}),
        ...(extra?.musicTrackId ? { musicTrackId: extra.musicTrackId, musicTitle: extra.musicTitle ?? 'ECHO Music' } : {}) } }, 'user');
      engine.edit(s => applyEvent(read ? applyEvent(s,read) : s,sent));
      playMessageSound('outgoing');
    };
    return {
      createAccount(input) {
        const data = validateAccount(input, cur());
        const id = uid('account');
        const account: Character = {
          ...data, id, occupation: data.occupation ?? '', location: data.location ?? '', accountType: data.accountType ?? 'personal',
          verified: data.verified ?? false, archived: false,
          providerRef: { provider: 'mock', externalId: null, status: 'not_connected', lastSyncAt: null },
          identity: data.identity ?? { provider: 'mock', referenceImages: [], seed: 0, appearance: '', styleNotes: '', updatedAt: new Date().toISOString() },
        };
        coordinator.current?.edit(s => ({ ...s, characters: [...s.characters, account] }));
        return id;
      },
      createLinkedAccount(sourceId, input) {
        const source = cur().characters.find(c => c.id === sourceId && !c.archived);
        if (!source) throw Error('No encontramos el personaje original.');
        const data = validateAccount(input, cur());
        const id = uid('account');
        const linked: Character = {
          ...source,
          ...data,
          id,
          personId: source.personId || source.id,
          configuration: structuredClone(source.configuration),
          identity: structuredClone(source.identity),
          accountType: data.accountType ?? source.accountType ?? 'personal',
          privateAccount: data.privateAccount ?? false,
          verified: false,
          archived: false,
          displayMetrics: { followers: null, following: null },
          accountIdentity: { description: '', voice: '', facts: '' },
          providerRef: { provider: 'mock', externalId: null, status: 'not_connected', lastSyncAt: null },
        };
        coordinator.current?.edit(s => ({ ...s, characters: [...s.characters, linked] }));
        return id;
      },
      updateAccount(id, input, expected) {
        const engine = coordinator.current;
        if (!engine) throw Error('La sincronización no está disponible. No se modificó el perfil.');
        engine.edit(current => {
          const existing = current.characters.find(c => c.id === id);
          if (!existing) throw Error('La cuenta ya no existe.');
          const primary = existing.personId && existing.personId !== id
            ? current.characters.find(c => c.id === existing.personId)
            : undefined;
          // Alternate accounts cannot fork the shared personality or visual reference.
          // Their profile fields stay independently editable.
          const accountInput = primary
            ? { ...input, configuration: existing.configuration, identity: existing.identity }
            : input;
          const accountExpected = primary && expected
            ? { ...expected, configuration: existing.configuration, identity: existing.identity }
            : expected;
          return editAccount(current, id, accountInput, accountExpected);
        });
      },
      duplicateAccount(id) {
        const newId = uid('account');
        const copy = duplicateCharacter(cur(), id, newId);
        coordinator.current?.edit(s => ({ ...s, characters: [...s.characters, copy] }));
        return newId;
      },
      deleteAccount(id) {
        const next = deleteUnusedAccount(cur(), id);
        coordinator.current?.edit(() => next);
      },
      archiveAccount(id, archived) {
        const next = archiveAccount(cur(), id, archived);
        coordinator.current?.edit(() => next);
      },
      updatePostMetrics(id, metrics, expected) {
        const next = editPostMetrics(cur(), id, metrics, expected);
        coordinator.current?.edit(() => next);
      },
      updateStoryMetrics(id, metrics, expected) {
        coordinator.current?.edit(s => editStoryMetrics(s, id, myId(), metrics, expected));
      },
      updatePostCast(id, ids) {
        coordinator.current?.edit(s=>{
          const allowed=new Set(s.characters.filter(c=>!c.archived&&c.accountType!=='business').map(c=>c.id));
          const cast=[...new Set(ids)].filter(id=>allowed.has(id)).slice(0,50);
          return {...s,posts:s.posts.map(p=>p.id===id?{...p,depictedCharacterIds:cast}:p)};
        });
      },
      updateStoryCast(id, ids) {
        coordinator.current?.edit(s => {
          const allowed = new Set(s.characters.filter(c => !c.archived && c.accountType !== 'business').map(c => c.id));
          const cast = [...new Set(ids)].filter(id=>allowed.has(id)).slice(0,50);
          return {...s,stories:s.stories.map(st=>st.id===id && st.authorId===myId()?{...st,depictedCharacterIds:cast}:st)};
        });
      },
      toggleFollow(targetId) {
        coordinator.current?.edit(s => {
          const actor = s.currentCharacterId;
          const target = s.characters.find(c => c.id === targetId && !c.archived);
          if (!target || actor === targetId) return s;
          const followed = s.follows[actor] ?? [];
          const pending = s.followRequests?.[targetId] ?? [];
          if (followed.includes(targetId)) return { ...s, follows: { ...s.follows, [actor]: followed.filter(id => id !== targetId) } };
          if (pending.includes(actor)) return { ...s, followRequests: { ...s.followRequests, [targetId]: pending.filter(id => id !== actor) } };
          if (target.privateAccount) return { ...s, followRequests: { ...s.followRequests, [targetId]: [...pending, actor] }, notifications: [{ id: uid('n'), recipientId: targetId, actorId: actor, kind: 'follow', postId: null, commentId: null, storyId: null, excerpt: 'follow_request', createdAt: new Date().toISOString(), read: false }, ...s.notifications] };
          return { ...s, follows: { ...s.follows, [actor]: [...followed, targetId] }, notifications: [{ id: uid('n'), recipientId: targetId, actorId: actor, kind: 'follow', postId: null, commentId: null, storyId: null, excerpt: '', createdAt: new Date().toISOString(), read: false }, ...s.notifications] };
        });
      },
      respondFollowRequest(requesterId, accept) {
        coordinator.current?.edit(s => {
          const target = s.currentCharacterId;
          const pending = s.followRequests?.[target] ?? [];
          // Older persisted universes may contain a follow-request notification but
          // no followRequests map. Recover only from a real notification addressed
          // to this identity; never approve an arbitrary requester.
          const hasRequestNotice = s.notifications.some(n => n.recipientId === target && n.actorId === requesterId && n.kind === 'follow' && n.excerpt === 'follow_request');
          if (!pending.includes(requesterId) && !hasRequestNotice) return s;
          return { ...s, followRequests: { ...s.followRequests, [target]: pending.filter(id => id !== requesterId) }, notifications: s.notifications.filter(n => !(n.recipientId === target && n.actorId === requesterId && n.kind === 'follow' && n.excerpt === 'follow_request')), ...(accept ? { follows: { ...s.follows, [requesterId]: Array.from(new Set([...(s.follows[requesterId] ?? []), target])) } } : {}) };
        });
      },
      setPrivateAccount(accountId, value) {
        coordinator.current?.edit(s => ({ ...s, characters: s.characters.map(c => c.id === accountId ? { ...c, privateAccount: value } : c) }));
      },
      toggleLike(postId) {
        const p = cur().posts.find((x) => x.id === postId);
        if (p) dispatch({ type: 'post.liked', postId, actorId: myId(), liked: !p.likes.includes(myId()) });
      },
      toggleSave(postId) {
        const p = cur().posts.find((x) => x.id === postId);
        if (p) dispatch({ type: 'post.saved', postId, actorId: myId(), saved: !p.savedBy.includes(myId()) });
      },
      addComment(postId, text, parentId = null, replyToAuthorId = null) {
        const post = cur().posts.find(p => p.id === postId);
        if (!post || post.commentsEnabled === false) throw new Error('Los comentarios de esta publicación están desactivados.');
        if (!text.trim()) return;
        if (parentId && !cur().comments.some(c => c.id === parentId && c.postId === postId)) throw new Error('El comentario original ya no está disponible.');
        dispatch({
          type: 'comment.created',
          comment: {
            id: uid('c'),
            postId,
            authorId: myId(),
            text: text.trim(),
            createdAt: new Date().toISOString(),
            parentId,
            replyToAuthorId,
            likes: [],
            origin: 'user',
          },
        });
      },
      addCommunityComment(postId, handle, text) {
        const post = cur().posts.find(p => p.id === postId);
        if (!post || post.authorId !== myId()) throw new Error('Solo podés agregar comentarios a tus publicaciones.');
        if (cur().characters.find(account => account.id === post.authorId)?.privateAccount) {
          throw new Error('Los comentarios de comunidad ficticia están disponibles para cuentas públicas.');
        }
        if (post.commentsEnabled === false) throw new Error('Esta publicación tiene los comentarios desactivados.');
        const safeHandle = handle.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 32);
        if (safeHandle.length < 3 || !text.trim() || text.length > 500) throw new Error('Ingresá un usuario válido y un comentario de hasta 500 caracteres.');
        coordinator.current?.edit(state => ({ ...state, comments: [...state.comments, { id: uid('community'), postId, authorId: post.authorId, guestHandle: safeHandle, text: text.trim(), createdAt: new Date().toISOString(), parentId: null, replyToAuthorId: null, likes: [], origin: 'user' as const }] }));
      },
      editComment(commentId, text) {
        const comment = cur().comments.find(c => c.id === commentId);
        if (!comment || comment.authorId !== myId() || comment.guestHandle) throw new Error('Solo podés editar comentarios de tu identidad activa.');
        if (!text.trim() || text.trim().length > 2000) throw new Error('El comentario debe tener entre 1 y 2000 caracteres.');
        coordinator.current?.edit(s => ({ ...s, comments: s.comments.map(c => c.id === commentId ? { ...c, text: text.trim(), editedAt: new Date().toISOString() } : c) }));
      },
      deleteComment(commentId) {
        const comment = cur().comments.find(c => c.id === commentId);
        if (!comment) throw new Error('El comentario ya no existe.');
        const post = cur().posts.find(p => p.id === comment.postId);
        if (comment.authorId !== myId() && post?.authorId !== myId()) throw new Error('Solo podés borrar tus comentarios o moderar tus publicaciones.');
        coordinator.current?.edit(s => ({ ...s, comments: s.comments.filter(c => c.id !== commentId), notifications: s.notifications.filter(n => n.commentId !== commentId) }));
      },
      toggleCommentLike(commentId) {
        const c = cur().comments.find((x) => x.id === commentId);
        if (c) dispatch({ type: 'comment.liked', commentId, actorId: myId(), liked: !c.likes.includes(myId()) });
      },
      editPost(id, patch, expected) { coordinator.current?.edit(s => editSocialPost(s, id, myId(), patch, expected)); },
      recoverLegacyMedia(oldPath, newPath) {
        if (!/^\/objects\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(oldPath) ||
            !/^\/objects\/r2\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(newPath))
          throw new Error('Referencia de recuperación inválida.');
        const snapshot = cur();
        const matches = snapshot.posts.some(post => (post.image === oldPath && (!post.media?.length || post.media[0]?.type === 'image')) || post.media?.some(item => item.type === 'image' && item.url === oldPath)) ||
          snapshot.stories.some(story => story.image === oldPath);
        if (!matches) throw new Error('La imagen antigua ya no está presente. Actualizá ECHO antes de intentar recuperarla.');
        const engine = coordinator.current;
        if (!engine) throw new Error('La sincronización no está disponible. No se modificaron las publicaciones.');
        if (engine.view.conflicts.length)
          throw new Error('Hay cambios en conflicto. Resolvé la sincronización antes de recuperar fotos; no se modificaron las publicaciones.');
        engine.edit(s => ({
          ...s,
          posts: s.posts.map(post => {
            const media = post.media?.map(item => item.type === 'image' && item.url === oldPath ? { ...item, url: newPath } : item);
            return {
              ...post,
              image: post.image === oldPath && (!post.media?.length || post.media[0]?.type === 'image') ? newPath : post.image,
              ...(media ? { media } : {}),
            };
          }),
          stories: s.stories.map(story => story.image === oldPath ? { ...story, image: newPath } : story),
        }));
      },
      pinPost(id, pinned) { coordinator.current?.edit(s => setPinnedPost(s, id, myId(), pinned)); },
      movePinnedPost(id, direction) { coordinator.current?.edit(s => movePinnedPost(s, id, myId(), direction)); },
      reactMessage(id, value) {
        coordinator.current?.edit(s => ({ ...s, messages: s.messages.map(m => m.id === id &&
          (m.senderId === myId() || m.recipientId === myId()) ? { ...m, reactions: toggleReaction(m.reactions, myId(), value) } : m) }));
      },
      editMessage(id, text) {
        const message = cur().messages.find(m => m.id === id);
        if (!message || message.senderId !== myId()) throw new Error('Solo podés editar tus propios mensajes.');
        if (!text.trim() || text.length > 10000) throw new Error('El mensaje debe tener entre 1 y 10000 caracteres.');
        coordinator.current?.edit(s => ({ ...s, messages: s.messages.map(m => m.id === id ? { ...m, text: text.trim(), editedAt: new Date().toISOString() } : m) }));
      },
      applyTweakedMessage(id, expectedText, nextText) {
        const m = cur().messages.find(m => m.id === id);
        if (!m || m.senderId === myId() || m.origin === 'user' || m.text !== expectedText || !nextText.trim() || nextText.length > 2000) throw new Error('La respuesta cambió. Volvé a generar el ajuste.');
        coordinator.current?.edit(s => ({ ...s, messages: s.messages.map(item => item.id === id && item.text === expectedText ? { ...item, text: nextText.trim(), editedAt: new Date().toISOString() } : item) }));
      },
      toggleSaveMessage(id) {
        const message = cur().messages.find(m => m.id === id);
        if (!message || ![message.senderId, message.recipientId].includes(myId())) throw new Error('Mensaje no disponible.');
        coordinator.current?.edit(s => ({ ...s, messages: s.messages.map(m => m.id === id ? { ...m, savedByIds: (m.savedByIds ?? []).includes(myId()) ? (m.savedByIds ?? []).filter(x => x !== myId()) : [...(m.savedByIds ?? []), myId()] } : m) }));
      },
      rewindMessage(peerId,anchorId,expectedIds) {
        const engine=coordinator.current;
        if(!engine||engine.view.busy||engine.view.conflicts.length)throw new Error('Terminá la sincronización antes de usar Rewind.');
        const actorId=myId();
        rewindDm(cur(),actorId,peerId,anchorId,expectedIds);
        engine.edit(s=>rewindDm(s,actorId,peerId,anchorId,expectedIds));
      },
      hideMessage(id) {
        coordinator.current?.edit(s => ({ ...s, messages: s.messages.map(m => m.id === id &&
          [m.senderId, m.recipientId].includes(myId())
          ? { ...m, hiddenForIds: [...new Set([...(m.hiddenForIds ?? []), myId()])] } : m) }));
      },
      addStoryComment(id, text) {
        const actor = myId();
        const comment = { id: uid('sc'), authorId: actor, text, createdAt: new Date().toISOString() };
        coordinator.current?.edit(s => addStoryComment(s, id, actor, comment));
      },
      deleteStoryComment(id, commentId) {
        const actor = myId();
        coordinator.current?.edit(s => removeStoryComment(s, id, actor, commentId));
      },
      toggleStoryLike(id) {
        const story = cur().stories.find(s => s.id === id);
        if (!story || !canViewStory(story, myId(), cur()) || !isStoryActive(story) || story.authorId === myId()) return;
        dispatch({ type: 'story.liked', storyId: id, actorId: myId(), liked: !(story.likes ?? []).includes(myId()) });
      },
      reactStory(id, value) {
        const story = cur().stories.find(s => s.id === id);
        if (!story || !canViewStory(story, myId(), cur()) || !isStoryActive(story) || story.authorId === myId()) return;
        const removing = story.reactions?.some(r => r.actorId === myId() && r.value === value);
        coordinator.current?.edit(s => ({ ...s, stories: s.stories.map(st => st.id === id ? { ...st, reactions: toggleReaction(st.reactions, myId(), value) } : st) }));
        if (!removing) send(story.authorId, value, { storyId: id });
      },
      toggleCloseFriend(characterId) {
        if (characterId === myId() || !cur().characters.some(c => c.id === characterId && !c.archived)) throw new Error('Elegí otro personaje disponible.');
        coordinator.current?.edit(s => {
          const list = s.closeFriends?.[myId()] ?? [];
          return { ...s, closeFriends: { ...(s.closeFriends ?? {}), [myId()]: list.includes(characterId) ? list.filter(id => id !== characterId) : [...list, characterId] } };
        });
      },
      deleteStory(storyId) {
        const story = cur().stories.find(s => s.id === storyId);
        if (!story || story.authorId !== myId()) throw new Error('Solo podés eliminar tus propias historias.');
        coordinator.current?.edit(s => ({
          ...s,
          stories: s.stories.filter(item => item.id !== storyId),
          highlights: (s.highlights ?? []).flatMap(h => {
            if (!h.storyIds.includes(storyId)) return [h];
            const storyIds = h.storyIds.filter(id => id !== storyId);
            return [{ ...h, storyIds, coverStoryId: h.coverStoryId === storyId ? null : h.coverStoryId }];
          }),
          notifications: s.notifications.filter(n => n.storyId !== storyId),
          messages: s.messages.map(m => m.storyId === storyId ? { ...m, storyId: null } : m),
        }));
      },
      saveHighlight(highlight, expected) { coordinator.current?.edit(s => saveHighlight(s, myId(), highlight, expected)); },
      deleteHighlight(id) { coordinator.current?.edit(s => ({ ...s, highlights: s.highlights?.filter(h => h.id !== id || h.authorId !== myId()) })); },
      setImageStyle(style) {
        if (!['natural', 'phone', 'analog', 'editorial', 'cinematic'].includes(style)) throw new Error('Estilo de imagen inválido.');
        coordinator.current?.edit(s => ({ ...s, imageStyle: style }));
      },
      setAppearance(appearance) {
        if (!['dark', 'light', 'system'].includes(appearance.theme) || !/^#[a-f0-9]{6}$/i.test(appearance.accent)) throw new Error('Apariencia inválida.');
        coordinator.current?.edit(s => ({ ...s, appearance }));
      },
      votePoll(postId, optionId) {
        dispatch({ type: 'post.poll.voted', postId, actorId: myId(), optionId });
      },
      respondCollaboration(postId, accept) {
        dispatch({ type: 'post.collaboration.responded', postId, actorId: myId(), accept });
      },
      createPost({ image, media, caption, location, taggedAccountIds, depictedCharacterIds, collaborationInvites, poll, commentsEnabled, musicClip }) {
        if (media) validatePostMedia(media);
        const id = uid('p');
        dispatch({
          type: 'post.created',
          post: {
            id,
            authorId: myId(),
            image: media?.[0].url ?? image,
            ...(media ? { media: structuredClone(media) } : {}),
            caption: caption.trim(),
            location: location.trim(),
            createdAt: new Date().toISOString(),
            likes: [],
            savedBy: [],
            origin: 'user',
            illustrative: false,
            ...(taggedAccountIds ? { taggedAccountIds } : {}),
            ...(depictedCharacterIds ? { depictedCharacterIds: [...new Set(depictedCharacterIds)].slice(0,50) } : {}),
            ...(poll ? { poll } : {}),
            ...(collaborationInvites?.length ? { collaborationInvites: [...new Set(collaborationInvites)].filter(id => id !== myId()).slice(0, 10) } : {}),
            ...(commentsEnabled !== undefined ? { commentsEnabled } : {}),
            ...(musicClip ? { musicClip } : {}),
          },
        });
        coordinator.current?.edit(s => mentionNotifications(s, caption, myId(), { postId: id }, taggedAccountIds));
        return id;
      },
      createStory({ image, mediaMimeType, caption, mentionedAccountIds, depictedCharacterIds, music, closeFriendsOnly, musicClip, repostOfPostId }) {
        if (repostOfPostId) {
          const source = cur().posts.find(post => post.id === repostOfPostId);
          const author = source && cur().characters.find(account => account.id === source.authorId);
          if (!author || author.archived || author.privateAccount) {
            throw new Error('Solo podés compartir publicaciones de cuentas públicas.');
          }
        }
        const allowedViewerIds = closeFriendsOnly ? (cur().closeFriends?.[myId()] ?? []) : [];
        if (closeFriendsOnly && !allowedViewerIds.length) throw new Error('Agregá al menos un mejor amigo antes de publicar.');
        const id = uid('s');
        dispatch({
          type: 'story.created',
          story: { id, authorId: myId(), image, ...(mediaMimeType ? { mediaMimeType } : {}), caption: caption.trim(), createdAt: new Date().toISOString(), seenBy: [], origin: 'user',
            ...(mentionedAccountIds ? { mentionedAccountIds: mentionedAccountIds.filter(id => !closeFriendsOnly || allowedViewerIds.includes(id)) } : {}),
            ...(depictedCharacterIds ? { depictedCharacterIds: [...new Set(depictedCharacterIds)].slice(0,50) } : {}),
            ...(closeFriendsOnly ? { closeFriendsOnly: true, allowedViewerIds } : {}), ...(music ? { music } : {}), ...(musicClip ? { musicClip } : {}), ...(repostOfPostId ? { repostOfPostId } : {}) },
        });
        coordinator.current?.edit(s => {
          const next = mentionNotifications(s, caption, myId(), { storyId: id }, mentionedAccountIds);
          return closeFriendsOnly ? { ...next, notifications: next.notifications.filter(n => n.storyId !== id || allowedViewerIds.includes(n.recipientId)) } : next;
        });
        return id;
      },
      repostMentionedStory(storyId, caption = '') {
        const source = cur().stories.find(s => s.id === storyId);
        if (!source || !canRepostMentionedStory(source, myId(), cur())) throw new Error('Esta historia no se puede repostear.');
        // A public-origin-only safeguard until server-side audience intersection
        // is enforced for private and close-friends originals on every media read.
        const author = cur().characters.find(c => c.id === source.authorId);
        if (!author || author.privateAccount || source.closeFriendsOnly) throw new Error('Todavía no se pueden repostear historias privadas.');
        const id = uid('s');
        dispatch({ type: 'story.created', story: {
          id, authorId: myId(), repostOfStoryId: source.id, image: source.image, ...(source.mediaMimeType ? { mediaMimeType: source.mediaMimeType } : {}),
          caption: caption.trim(), createdAt: new Date().toISOString(), seenBy: [], origin: 'user',
          ...(source.depictedCharacterIds !== undefined ? { depictedCharacterIds: source.depictedCharacterIds } : {}),
          ...(source.music ? { music: source.music } : {}),
          ...(source.musicClip ? { musicClip: source.musicClip } : {}),
        } });
        return id;
      },
      deletePost(postId) {
        dispatch({ type: 'post.deleted', postId, actorId: myId() });
      },
      seeStory(storyId) {
        const s = cur().stories.find((x) => x.id === storyId);
        if (s && canViewStory(s, myId(), cur()) && !s.seenBy.includes(myId()) && s.authorId !== myId())
          dispatch({ type: 'story.seen', storyId, actorId: myId() });
      },
      sendMessage(to, text, extra) {
        send(to, text, extra);
      },
      markThreadRead(otherId) {
        const tid = threadIdFor(myId(), otherId);
        const unread = cur().messages.some((m) => m.threadId === tid && !m.readBy.includes(myId()));
        if (unread) dispatch({ type: 'thread.read', threadId: tid, actorId: myId() });
      },
      markNotificationRead(id) {
        dispatch({ type: 'notification.read', notificationId: id });
      },
      markAllNotificationsRead() {
        dispatch({ type: 'notifications.readAll', recipientId: myId() });
      },
      setPrimaryIdentity(id) {
        if (cur().characters.some(c => c.id === id && !c.archived)) dispatch({ type: 'identity.primary-set', characterId: id });
      },
      switchIdentity(id) {
        if (cur().characters.some((character) => character.id === id && !character.archived)) {
          dispatch({ type: 'identity.switched', characterId: id });
        }
      },
      retrySync,
      refreshAfterApproval,
      async resetAll() {
        coordinator.current?.edit(() => createSeedState());
        await retrySync();
      },
    };
  }, [dispatch, retrySync, refreshAfterApproval]);

  const charactersById = useMemo(() => new Map(state?.characters.map(c => [c.id,c]) ?? []), [state?.characters]);
  const value = useMemo<StoreValue | null>(() => {
    if (!state || !meId) return null;
    const me = state.characters.find((c) => c.id === meId) ?? state.characters[0];
    return {
      universeId: mediaUniverseId,
      state,
      me,
      storageError,
      lastSavedAt,
      syncing,
      syncConflictCount: view.conflicts.length,
      actions,
      dispatch,
      adapter,
      character: (id) => charactersById.get(id),
    };
  }, [state, meId, mediaUniverseId, storageError, lastSavedAt, syncing, view.conflicts.length, actions, dispatch, adapter, charactersById]);

  if (!value) {
    if (!storageError) return <>{fallback}</>;
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-background px-6 text-foreground">
        <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-6">
          <h1 className="font-display text-xl">No se pudo abrir tu universo</h1>
          <p role="alert" className="mt-3 text-sm leading-relaxed text-muted-foreground">{storageError}</p>
          <button
            type="button"
            onClick={() => void retrySync().catch(() => undefined)}
            className="mt-5 h-11 w-full rounded-2xl bg-primary text-sm font-semibold text-primary-foreground"
          >
            Reintentar
          </button>
        </div>
      </main>
    );
  }
  return (
    <Ctx.Provider value={value}>
      <MediaScopeContext.Provider value={{ universeId: mediaUniverseId, state: value.state }}>
      {children}
      <SyncNotices view={view} engine={coordinator.current} />
      </MediaScopeContext.Provider>
    </Ctx.Provider>
  );
}

export function useSocial(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSocial must be used inside SocialStoreProvider');
  return v;
}
