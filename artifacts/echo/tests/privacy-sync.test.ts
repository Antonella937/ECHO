import {inlineFormatMatches,italicContent} from '../src/lib/inline-format';
import {movePhoneItem} from '../src/domain/phone-layout';
import {postCommentThreads,editPostComment} from '../src/domain/post-comments';
import {selectInbox} from '../src/domain/inbox';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeUniverse, same } from '../src/store/merge';
import { UniverseSync } from '../src/store/synchronization';
import { RevisionConflict, type Recovery } from '../src/store/persistence';
import { applyEvent, makeEvent } from '../src/domain/events';
import type { SocialState, Post } from '../src/domain/types';

const clone = <T>(v: T): T => structuredClone(v);
function fixture(): SocialState {
  const character = (id: string) => ({
    id, name: id, handle: id, bio: '', occupation: '', location: '', avatar: 'asset:nela-avatar',
    providerRef: { provider: 'mock', externalId: null, status: 'not_connected', lastSyncAt: null },
    identity: { provider: 'mock', referenceImages: [], seed: 1, appearance: '', styleNotes: '', updatedAt: '2026-01-01T00:00:00Z' },
  });
  return {
    version: 1, currentCharacterId: 'nela', characters: ['nela', 'mar', 'noah'].map(character),
    follows: {}, posts: [], comments: [], stories: [], messages: [], notifications: [],
  } as SocialState;
}
const post = (id: string, caption = id): Post => ({
  id, caption, authorId: 'nela', image: 'asset:nela-avatar', location: '', likes: [], savedBy: [],
  createdAt: '2026-01-01T00:00:00Z', origin: 'user', illustrative: false,
});

function harness(initial = fixture(), legacy: SocialState | null = null) {
  let server = clone(initial), revision = 1, saves = 0, stale = 0, verifies = 0, offline = false, failVerify = false, recoveryBlocked = false;
  const recoveries = new Map<string, Recovery>(), receipts = new Set<string>(), converted = new Map<string, SocialState>(), claims = new Map<string, string>();
  const original = clone(legacy);
  const io = {
    async loadUniverse() { if (offline) throw Error('sin conexión'); return { state: clone(server), revision }; },
    async saveUniverse(state: SocialState, expected: number) {
      if (offline) throw Error('sin conexión');
      if (expected !== revision) { stale++; throw new RevisionConflict(); }
      server = clone(state); revision++; saves++; return { state: clone(server), revision };
    },
    async loadRecovery(owner: string) { return clone(recoveries.get(owner) ?? null); },
    async saveRecovery(owner: string, value: Recovery) { if (recoveryBlocked) throw Error('Almacenamiento lleno o bloqueado'); recoveries.set(owner, clone(value)); },
    async loadLegacyState() { return clone(legacy); },
    async fingerprint(s: SocialState) { return JSON.stringify(s); },
    async importedBy(owner: string, hash: string) { return receipts.has(owner + hash); },
    async legacyOwner(hash: string) { return claims.get(hash) ?? null; },
    async claimLegacy(owner: string, hash: string) {
      if (claims.has(hash) && claims.get(hash) !== owner) throw Error('otro propietario');
      claims.set(hash, owner);
    },
    async markImported(owner: string, hash: string) { receipts.add(owner + hash); },
    async cachedMigration(owner: string, hash: string) { return clone(converted.get(owner + hash) ?? null); },
    async cacheMigration(owner: string, hash: string, s: SocialState) { converted.set(owner + hash, clone(s)); },
    async moveLocalImagesToPrivateStorage(s: SocialState) { return clone(s); },
    async verifySavedUniverse(s: SocialState) {
      verifies++;
      if (failVerify) throw Error('foto no legible');
      assert.ok(same(s, server), 'se relee el servidor antes de marcar la importación');
    },
  };
  const device = (owner = 'owner-a') => new UniverseSync(owner, fixture, () => {}, io);
  return {
    device, io, recoveries, receipts, original, legacy: () => legacy,
    server: () => clone(server), stats: () => ({ saves, stale, verifies }),
    offline: (v: boolean) => { offline = v; }, recoveryBlocked: (v: boolean) => { recoveryBlocked = v; }, failVerify: (v: boolean) => { failVerify = v; },
  };
}

test('dos dispositivos conservan posts, comentarios, stories y DMs simultáneos', async () => {
  const h = harness(); const a = h.device(), b = h.device();
  await Promise.all([a.initialize(), b.initialize()]);
  a.edit(s => ({ ...s, posts: [post('a'), ...s.posts] }));
  b.edit(s => ({
    ...s, posts: [post('b'), ...s.posts],
    stories: [{ id: 's', authorId: 'mar', image: 'asset:mar-avatar', caption: '', createdAt: '2026-01-01', seenBy: [], origin: 'user' }],
    messages: [{ id: 'm', threadId: 'mar__nela', senderId: 'mar', recipientId: 'nela', text: 'hola', createdAt: '2026-01-01', readBy: ['mar'], storyId: null, postId: null, origin: 'user' }],
  }));
  await Promise.all([a.sync(), b.sync()]);
  await a.sync(); await b.sync();
  assert.deepEqual(new Set(h.server().posts.map(p => p.id)), new Set(['a', 'b']));
  assert.equal(h.server().messages.length, 1); assert.equal(h.server().stories.length, 1);
  a.edit(s => ({ ...s, comments: [{ id: 'c', postId: 'a', authorId: 'nela', text: 'hola', createdAt: '2026-01-01', parentId: null, replyToAuthorId: null, likes: [], origin: 'user' }] }));
  await a.sync(); await b.sync();
  assert.equal(b.view.state?.comments.length, 1);
  assert.ok(h.stats().stale >= 1, 'un guardado obsoleto se rechaza y se combina');
});

test('importación explícita combina remoto, conserva copia local, verifica y no duplica al repetir', async () => {
  const local = fixture(); local.posts.push(post('local')); local.comments = [];
  const remote = fixture(); remote.posts.push(post('remoto'));
  const h = harness(remote, local), d = h.device();
  await d.initialize();
  assert.ok(d.view.legacyAvailable);
  assert.equal(h.server().posts.length, 1, 'no se importa sin consentimiento');
  await d.importLegacy();
  assert.equal(d.view.conflicts.length, 0);
  assert.equal(h.server().posts.length, 2);
  assert.ok(d.view.importVerified);
  assert.ok(h.stats().verifies > 0);
  assert.deepEqual(h.legacy(), h.original, 'la copia antigua nunca se elimina ni modifica');
  await d.importLegacy();
  assert.equal(h.server().posts.length, 2);
});

test('fallo al verificar una foto conserva original y no marca importación completa', async () => {
  const local = fixture(); local.posts.push(post('local'));
  const h = harness(fixture(), local); h.failVerify(true);
  const d = h.device(); await d.initialize(); await d.importLegacy();
  assert.match(d.view.error!, /foto/);
  assert.equal(h.receipts.size, 0);
  assert.deepEqual(h.legacy(), local);
  h.failVerify(false); await d.sync(); await d.importLegacy();
  assert.ok(d.view.importVerified); assert.equal(h.server().posts.length, 1);
});

test('dos ediciones incompatibles requieren elección, nunca un reemplazo silencioso', async () => {
  const s = fixture(); s.posts.push(post('p', 'original'));
  const h = harness(s), a = h.device(), b = h.device();
  await a.initialize(); await b.initialize();
  a.edit(s => ({ ...s, posts: s.posts.map(p => ({ ...p, caption: 'A' })) }));
  b.edit(s => ({ ...s, posts: s.posts.map(p => ({ ...p, caption: 'B' })) }));
  await a.sync(); await b.sync();
  assert.equal(h.server().posts[0].caption, 'A');
  assert.equal(b.view.conflicts[0].path, 'posts.p.caption');
  b.resolve({ 'posts.p.caption': 'local' }); await b.sync();
  assert.equal(h.server().posts[0].caption, 'B');
});

test('un cambio remoto posterior invalida decisiones sobre una versión anterior', async () => {
  const base = fixture(); base.posts.push(post('p'));
  const h = harness(base), a = h.device(), b = h.device();
  await a.initialize(); await b.initialize();
  a.edit(s => ({ ...s, posts: [post('p', 'A')] })); await a.sync();
  b.edit(s => ({ ...s, posts: [post('p', 'B')] })); await b.sync();
  a.edit(s => ({ ...s, posts: [post('p', 'A2')] })); await a.sync();
  b.resolve({ 'posts.p.caption': 'local' }); await b.sync();
  assert.equal(h.server().posts[0].caption, 'A2');
  assert.equal(b.view.conflicts.length, 1);
});

test('borrado de post frente a comentario nuevo pide resolver la eliminación', () => {
  const base = fixture(); base.posts.push(post('p'));
  const local = clone(base); local.comments.push({ id: 'c', postId: 'p', authorId: 'nela', text: 'nuevo', createdAt: '', parentId: null, replyToAuthorId: null, likes: [], origin: 'user' });
  const remote = clone(base); remote.posts = [];
  const result = mergeUniverse(base, local, remote);
  assert.equal(result.conflicts[0].path, 'posts.p');
  const keep = mergeUniverse(base, local, remote, { 'posts.p': 'local' });
  assert.equal(keep.state.posts.length, 1); assert.equal(keep.state.comments.length, 1);
});

test('likes, lecturas y guardados se combinan sin duplicados', () => {
  const base = fixture(); base.posts.push(post('p'));
  const a = clone(base), b = clone(base);
  a.posts[0].likes = ['mar']; b.posts[0].likes = ['noah'];
  const m = mergeUniverse(base, a, b);
  assert.equal(m.conflicts.length, 0);
  assert.deepEqual(new Set(m.state.posts[0].likes), new Set(['mar', 'noah']));
});

test('cambios offline sobreviven a recarga y se sincronizan sin perder datos remotos', async () => {
  const h = harness(), a = h.device(); await a.initialize();
  h.offline(true); a.edit(s => ({ ...s, posts: [post('offline')] })); await a.sync();
  assert.match(a.view.error!, /conexión/); a.stop();
  h.offline(false);
  const b = h.device(); await b.initialize();
  assert.equal(h.server().posts[0].id, 'offline');
});

test('Nela inicial, identidad activa separada y cambios de personaje no borran contenido', async () => {
  const h = harness(), a = h.device(); await a.initialize();
  assert.equal(a.view.state?.currentCharacterId, 'nela');
  a.edit(s => applyEvent(s, makeEvent({ type: 'identity.switched', characterId: 'mar' })));
  await a.sync();
  assert.equal(a.view.state?.currentCharacterId, 'mar');
  assert.ok(h.recoveries.has('owner-a'));
  const other = h.device('owner-b');
  // Recovery is scoped by login owner, not the active character.
  assert.equal(await h.io.loadRecovery('owner-b'), null);
  other.stop();
});

test('JSONB key order no provoca guardados repetidos ni conflictos falsos', () => {
  assert.ok(same({ a: 1, b: { c: 3, d: 4 } }, { b: { d: 4, c: 3 }, a: 1 }));
});
test('un dispositivo inactivo no produce un bucle de guardados', async () => {
  const h = harness(), a = h.device(), b = h.device();
  await a.initialize(); await b.initialize();
  a.edit(s => ({ ...s, currentCharacterId: 'mar' })); await a.sync();
  const before = h.stats().saves;
  await b.sync(); await a.sync(); await b.sync();
  assert.equal(h.stats().saves, before);
  assert.equal(b.view.state?.currentCharacterId, 'nela');
});
test('la copia antigua vinculada a un propietario no se ofrece a otra cuenta', async () => {
  const local = fixture(); local.posts.push(post('antiguo'));
  const h = harness(fixture(), local), a = h.device('owner-a');
  await a.initialize(); await a.importLegacy();
  const b = h.device('owner-b'); await b.initialize();
  assert.equal(b.view.legacyAvailable, false);
});


test('Safari IndexedDB lleno no bloquea el guardado remoto de un comentario', async () => {
  const initial = fixture(); initial.posts.push(post('luca-post'));
  const h = harness(initial), d = h.device(); await d.initialize();
  h.recoveryBlocked(true);
  d.edit(s => ({ ...s, comments: [{ id: 'luca-comment', postId: 'luca-post', authorId: 'nela', text: 'love this', createdAt: '2026-11-18', parentId: null, replyToAuthorId: null, likes: [], origin: 'user' }] }));
  await d.sync();
  assert.equal(h.server().comments[0].id, 'luca-comment');
  assert.match(d.view.error ?? '', /copia de recuperación|Almacenamiento lleno/);
  assert.equal(h.stats().saves > 0, true, 'el comentario se guardó en el servidor');
});

test('Safari lleno y servidor desconectado muestra ambos fallos sin afirmar guardado', async () => {
  const h = harness(), d = h.device(); await d.initialize();
  h.recoveryBlocked(true); h.offline(true);
  d.edit(s => ({ ...s, posts: [post('unsaved')] }));
  await d.sync();
  assert.match(d.view.error ?? '', /conexión/);
  assert.match(d.view.error ?? '', /copia local/);
  assert.equal(h.server().posts.length, 0);
  assert.equal(d.view.state?.posts[0].id, 'unsaved');
});


test('Safari lleno al iniciar conserva el universo remoto visible', async () => {
  const initial = fixture(); initial.posts.push(post('existing'));
  const h = harness(initial); h.recoveryBlocked(true);
  const d = h.device(); await d.initialize();
  assert.equal(d.view.state?.posts[0].id, 'existing');
  assert.equal(d.view.busy, false);
  assert.equal(h.server().posts[0].id, 'existing');
});

 
import { addStoryComment, removeStoryComment, visibleStoryComments } from '../src/domain/social-features';
import type { Story } from '../src/domain/types';

const storyTime = '2026-01-01T12:00:00.000Z';
function storyFixture(): SocialState {
  const s = fixture();
  const story: Story = {id:'story-1',authorId:'nela',caption:'Hello',image:'asset:nela-avatar',createdAt:storyTime,seenBy:[],origin:'user',closeFriendsOnly:true,allowedViewerIds:['mar']};
  return {...s, stories:[story],closeFriends:{nela:['mar']}};
}
const publicEntry = {id:'sc-1',authorId:'mar',text:'🔥',createdAt:storyTime};
test('public story comments respect audience, create a notice, never send a DM',()=>{
  const s=storyFixture();
  const next=addStoryComment(s,'story-1','mar',publicEntry,Date.parse(storyTime));
  assert.equal(next.messages.length,0);
  assert.equal(next.notifications[0].kind,'story_comment');
  assert.equal(visibleStoryComments(next,next.stories[0],'nela').length,1);
  assert.equal(visibleStoryComments(next,next.stories[0],'noah').length,0);
  assert.throws(()=>addStoryComment(s,'story-1','noah',{...publicEntry,authorId:'noah'},Date.parse(storyTime)));
  assert.throws(()=>addStoryComment(s,'story-1','mar',publicEntry,Date.parse(storyTime)+86400000));
  assert.throws(()=>removeStoryComment(next,'story-1','noah','sc-1'));
  const deleted=removeStoryComment(next,'story-1','nela','sc-1');
  assert.equal(deleted.stories[0].storyComments?.length,0);
  assert.equal(deleted.notifications.length,0);
});
test('independent comments merge by ID from a legacy story without comments',()=>{
  const s=storyFixture();
  const left=addStoryComment(s,'story-1','mar',publicEntry,Date.parse(storyTime));
  const right=addStoryComment(s,'story-1','nela',{...publicEntry,id:'sc-2',authorId:'nela'},Date.parse(storyTime));
  const merged=mergeUniverse(s,left,right);
  assert.equal(merged.conflicts.length,0);
  assert.equal(merged.state.stories[0].storyComments?.length,2);
});
test('comment deletion is not resurrected by an unchanged peer',()=>{
  const s=addStoryComment(storyFixture(),'story-1','mar',publicEntry,Date.parse(storyTime));
  const remote=removeStoryComment(s,'story-1','nela','sc-1');
  const merged=mergeUniverse(s,structuredClone(s),remote);
  assert.equal(merged.conflicts.length,0);
  assert.equal(merged.state.stories[0].storyComments?.length,0);
});

test('story comment mentions notify only eligible viewers and are deleted with comment',()=>{
 const s=storyFixture();
 const next=addStoryComment(s,'story-1','nela',{...publicEntry,authorId:'nela',text:'@mar @noah'},Date.parse(storyTime));
 assert.deepEqual(next.notifications.map(n=>n.recipientId),['mar']);
 assert.equal(next.notifications[0].kind,'mention');
 assert.equal(removeStoryComment(next,'story-1','nela','sc-1').notifications.length,0);
});

test('un guardado lento no pierde cambios nuevos y los sincroniza sin esperar otro polling', async () => {
 const h=harness(),d=h.device();await d.initialize();
 const save=h.io.saveUniverse;let start!:()=>void,release!:()=>void;
 const started=new Promise<void>(ok=>{start=ok;});const gate=new Promise<void>(ok=>{release=ok;});let calls=0;
 h.io.saveUniverse=async(state,expected)=>{if(++calls===1){start();await gate;}return save(state,expected);};
 d.edit(s=>({...s,posts:[post('first'),...s.posts]}));const saving=d.sync();await started;
 d.edit(s=>({...s,posts:[post('second'),...s.posts]}));
 assert.equal(d.view.state?.posts.length,2,'la interfaz no espera el guardado remoto');
 release();await saving;
 assert.deepEqual(new Set(h.server().posts.map(p=>p.id)),new Set(['first','second']));
 assert.equal(d.view.conflicts.length,0);
});

test('long inbox histories count only visible unread turns after the last outgoing message',()=>{
 const state=fixture(),me='nela',peer='mar',threadId='mar__nela';
 const message=(id:string,senderId:string,createdAt:string,readBy:string[],hiddenForIds?:string[])=>({id,threadId,senderId,recipientId:senderId===me?peer:me,text:'test',createdAt,readBy,storyId:null,postId:null,origin:'user' as const,hiddenForIds});
 const day=(n:number)=>new Date(Date.UTC(2026,11,10,0,0,n)).toISOString();
 state.messages=[...Array.from({length:3000},(_,i)=>message('m'+i,peer,day(i),[peer])),message('out',me,day(3001),[me]),message('new',peer,day(3002),[peer]),message('read',peer,day(3003),[peer,me]),message('hidden',peer,day(3004),[peer],[me])];
 const threads=selectInbox(state,me);
 assert.equal(threads.length,1);
 assert.equal(threads[0].last.id,'read');assert.equal(threads[0].unread,1);
});

test('fictional fan comments do not turn independent character comments into replies',()=>{
 const s=fixture();s.posts=[post('p')];
 const base={postId:'p',createdAt:'2026-12-07T12:00:00Z',likes:[],origin:'user' as const,parentId:null,replyToAuthorId:null};
 s.comments=[{...base,id:'fan',authorId:'nela',guestHandle:'brokenhymn',text:'Fan'},
 {...base,id:'mar-c',authorId:'mar',text:'Direct',origin:'autonomy',parentId:'fan',replyToAuthorId:'nela'},
 {...base,id:'noah-c',authorId:'noah',text:'Direct too',origin:'autonomy',parentId:'fan',replyToAuthorId:'nela'},
 {...base,id:'real-reply',authorId:'nela',text:'Actual reply',parentId:'mar-c',replyToAuthorId:'mar'}];
 const {roots,replies}=postCommentThreads(s,'p');
 assert.deepEqual(roots.map(c=>c.id),['fan','mar-c','noah-c']);
 assert.equal(roots[1].replyToAuthorId,null);
 assert.deepEqual(replies.get('mar-c')?.map(c=>c.id),['real-reply']);
 assert.equal(s.comments[1].parentId,'fan','rendering must not mutate stored history');
 const revised=editPostComment(s,'mar-c','nela','Edited');
 assert.deepEqual(revised.comments[1],{...s.comments[1],text:'Edited'});
 assert.equal(editPostComment(s,'fan','nela','Fan edit').comments[0].text,'Fan edit');
 assert.throws(()=>editPostComment(s,'mar-c','noah','Forbidden'));
 assert.throws(()=>editPostComment(s,'mar-c','nela','  '));
 assert.equal(editPostComment(s,'mar-c','mar','Own edit').comments[1].text,'Own edit');
});

test('phone app and widget layout can be reordered, moved across pages and swapped into a full dock',()=>{
 const layout={first:['clock','photo','pulse','notes'],second:['world','texts','calendar'],dock:['mail','echo','gallery','music']};
 const widget=(id:string)=>id==='clock'||id==='photo';
 const reordered=movePhoneItem(layout,'pulse','first','notes',widget)!;
 assert.deepEqual(reordered.first,['clock','photo','notes','pulse']);
 const cross=movePhoneItem(reordered,'photo','second','texts',widget)!;
 assert.deepEqual(cross.second,['world','photo','texts','calendar']);
 assert.equal(cross.first.includes('photo'),false);
 const swapped=movePhoneItem(cross,'texts','dock','echo',widget)!;
 assert.deepEqual(swapped.dock,['mail','texts','gallery','music']);
 assert.deepEqual(swapped.second,['world','photo','echo','calendar']);
 assert.equal(movePhoneItem(swapped,'photo','dock','mail',widget),null);
 assert.equal(movePhoneItem(swapped,'world','dock',undefined,widget),null);
 assert.equal(new Set([...swapped.first,...swapped.second,...swapped.dock]).size,11);
 assert.deepEqual(layout.first,['clock','photo','pulse','notes']);
});

test('padded narrative markers render as italic without changing dialogue or other formatting',()=>{
 const tokens=(s:string)=>Array.from(inlineFormatMatches(s),m=>m[0]);
 for(const line of ['* I wipe my face with a towel.*','*I lean my head back against the mirror. *','* I open my eyes. *','*I tap the charcoal.*']){
  assert.deepEqual(tokens(line),[line]);
  assert.equal(italicContent(line),line.slice(1,-1).trim());
 }
 assert.deepEqual(tokens('Dialogue. * I smile. * More dialogue.'),['* I smile. *']);
 assert.deepEqual(tokens('* first\n* second'),[]);
 assert.deepEqual(tokens('* unfinished'),[]);
 assert.deepEqual(tokens('*   *'),[]);
 assert.deepEqual(tokens('**bold** ***both*** __underline__ <u>under</u>'),['**bold**','***both***','__underline__','<u>under</u>']);
});
