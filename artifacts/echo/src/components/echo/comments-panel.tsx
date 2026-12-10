import { FormattingToolbar } from '@/components/echo/formatting-toolbar';
import { usePostInteractionsText } from '@/lib/post-interactions-translations';
import { useLanguage } from '@/lib/i18n';
const communityLabels: Record<string,Record<string,string>> = {"en":{"Comentarios de comunidad ficticia":"Fictional community comments","Cantidad por tanda":"Comments per batch","Ocasional · 1–2":"Occasional · 1–2","Normal · 3–4":"Normal · 3–4","Alta · 5–6":"High · 5–6","Generando…":"Generating…","Generar más comentarios con IA":"Generate more AI comments","Generar comentarios con IA":"Generate AI comments","Solo se generan al tocar el botón (máximo seis por tanda). Las publicaciones antiguas no se modifican automáticamente.":"Only generated when you tap the button (up to six per batch). Older posts are not changed automatically.","Cerrar":"Close","+ Agregar comentario manual":"+ Add manual comment","Usuario ficticio":"Fictional username","Comentario ficticio":"Fictional comment","Comentario de fan":"Fan comment","Agregar comentario":"Add comment","No se pudieron generar comentarios.":"Could not generate comments."},"pt":{"Comentarios de comunidad ficticia":"Comentários da comunidade fictícia","Cantidad por tanda":"Quantidade por lote","Ocasional · 1–2":"Ocasional · 1–2","Normal · 3–4":"Normal · 3–4","Alta · 5–6":"Alta · 5–6","Generando…":"Gerando…","Generar más comentarios con IA":"Gerar mais comentários com IA","Generar comentarios con IA":"Gerar comentários com IA","Solo se generan al tocar el botón (máximo seis por tanda). Las publicaciones antiguas no se modifican automáticamente.":"Gerados apenas ao tocar no botão (até seis por lote). Publicações antigas não mudam automaticamente.","Cerrar":"Fechar","+ Agregar comentario manual":"+ Adicionar comentário manual","Usuario ficticio":"Usuário fictício","Comentario ficticio":"Comentário fictício","Comentario de fan":"Comentário de fã","Agregar comentario":"Adicionar comentário","No se pudieron generar comentarios.":"Não foi possível gerar comentários."},"fr":{"Comentarios de comunidad ficticia":"Commentaires de communauté fictive","Cantidad por tanda":"Nombre par lot","Ocasional · 1–2":"Occasionnel · 1–2","Normal · 3–4":"Normal · 3–4","Alta · 5–6":"Élevée · 5–6","Generando…":"Génération…","Generar más comentarios con IA":"Générer plus de commentaires IA","Generar comentarios con IA":"Générer des commentaires IA","Solo se generan al tocar el botón (máximo seis por tanda). Las publicaciones antiguas no se modifican automáticamente.":"Générés uniquement sur demande (six maximum par lot). Les anciennes publications ne sont pas modifiées.","Cerrar":"Fermer","+ Agregar comentario manual":"+ Ajouter un commentaire manuel","Usuario ficticio":"Nom d’utilisateur fictif","Comentario ficticio":"Commentaire fictif","Comentario de fan":"Commentaire de fan","Agregar comentario":"Ajouter un commentaire","No se pudieron generar comentarios.":"Impossible de générer les commentaires."},"de":{"Comentarios de comunidad ficticia":"Kommentare der fiktiven Community","Cantidad por tanda":"Anzahl pro Durchlauf","Ocasional · 1–2":"Gelegentlich · 1–2","Normal · 3–4":"Normal · 3–4","Alta · 5–6":"Hoch · 5–6","Generando…":"Wird generiert…","Generar más comentarios con IA":"Weitere KI-Kommentare generieren","Generar comentarios con IA":"KI-Kommentare generieren","Solo se generan al tocar el botón (máximo seis por tanda). Las publicaciones antiguas no se modifican automáticamente.":"Nur per Knopfdruck (höchstens sechs pro Durchlauf). Ältere Beiträge bleiben unverändert.","Cerrar":"Schließen","+ Agregar comentario manual":"+ Manuellen Kommentar hinzufügen","Usuario ficticio":"Fiktiver Benutzername","Comentario ficticio":"Fiktiver Kommentar","Comentario de fan":"Fan-Kommentar","Agregar comentario":"Kommentar hinzufügen","No se pudieron generar comentarios.":"Kommentare konnten nicht generiert werden."},"it":{"Comentarios de comunidad ficticia":"Commenti della comunità fittizia","Cantidad por tanda":"Quantità per gruppo","Ocasional · 1–2":"Occasionale · 1–2","Normal · 3–4":"Normale · 3–4","Alta · 5–6":"Alta · 5–6","Generando…":"Generazione…","Generar más comentarios con IA":"Genera altri commenti IA","Generar comentarios con IA":"Genera commenti IA","Solo se generan al tocar el botón (máximo seis por tanda). Las publicaciones antiguas no se modifican automáticamente.":"Generati solo toccando il pulsante (massimo sei per gruppo). I vecchi post non cambiano automaticamente.","Cerrar":"Chiudi","+ Agregar comentario manual":"+ Aggiungi commento manuale","Usuario ficticio":"Nome utente fittizio","Comentario ficticio":"Commento fittizio","Comentario de fan":"Commento di fan","Agregar comentario":"Aggiungi commento","No se pudieron generar comentarios.":"Impossibile generare i commenti."},"ko":{"Comentarios de comunidad ficticia":"가상 커뮤니티 댓글","Cantidad por tanda":"회차당 댓글 수","Ocasional · 1–2":"가끔 · 1–2","Normal · 3–4":"보통 · 3–4","Alta · 5–6":"높음 · 5–6","Generando…":"생성 중…","Generar más comentarios con IA":"AI 댓글 더 생성","Generar comentarios con IA":"AI 댓글 생성","Solo se generan al tocar el botón (máximo seis por tanda). Las publicaciones antiguas no se modifican automáticamente.":"버튼을 누를 때만 생성됩니다(회차당 최대 6개). 이전 게시물은 자동 변경되지 않습니다.","Cerrar":"닫기","+ Agregar comentario manual":"+ 수동 댓글 추가","Usuario ficticio":"가상 사용자 이름","Comentario ficticio":"가상 댓글","Comentario de fan":"팬 댓글","Agregar comentario":"댓글 추가","No se pudieron generar comentarios.":"댓글을 생성하지 못했습니다."},"ja":{"Comentarios de comunidad ficticia":"架空コミュニティのコメント","Cantidad por tanda":"一回あたりの件数","Ocasional · 1–2":"ときどき · 1–2","Normal · 3–4":"通常 · 3–4","Alta · 5–6":"多め · 5–6","Generando…":"生成中…","Generar más comentarios con IA":"AIコメントをさらに生成","Generar comentarios con IA":"AIコメントを生成","Solo se generan al tocar el botón (máximo seis por tanda). Las publicaciones antiguas no se modifican automáticamente.":"ボタンを押したときだけ生成します（1回最大6件）。過去の投稿は自動変更されません。","Cerrar":"閉じる","+ Agregar comentario manual":"+ 手動でコメントを追加","Usuario ficticio":"架空のユーザー名","Comentario ficticio":"架空のコメント","Comentario de fan":"ファンのコメント","Agregar comentario":"コメントを追加","No se pudieron generar comentarios.":"コメントを生成できませんでした。"},"zh":{"Comentarios de comunidad ficticia":"虚构社区评论","Cantidad por tanda":"每批数量","Ocasional · 1–2":"偶尔 · 1–2","Normal · 3–4":"正常 · 3–4","Alta · 5–6":"较多 · 5–6","Generando…":"生成中…","Generar más comentarios con IA":"生成更多 AI 评论","Generar comentarios con IA":"生成 AI 评论","Solo se generan al tocar el botón (máximo seis por tanda). Las publicaciones antiguas no se modifican automáticamente.":"仅点击按钮时生成（每批最多六条）。旧帖子不会自动更改。","Cerrar":"关闭","+ Agregar comentario manual":"+ 手动添加评论","Usuario ficticio":"虚构用户名","Comentario ficticio":"虚构评论","Comentario de fan":"粉丝评论","Agregar comentario":"添加评论","No se pudieron generar comentarios.":"无法生成评论。"}};

import { VerifiedBadge } from './verified-badge';
import { customFetch } from '@workspace/api-client-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { Heart, X, MoreHorizontal } from 'lucide-react';
import { useSocial } from '@/store/social-store';
import { CharacterAvatar } from './avatar';
import { timeAgo } from '@/lib/media';
import { cn } from '@/lib/utils';
import { SocialText } from './social-text';
import type { Comment } from '@/domain/types';
import { postCommentThreads, canEditPostComment } from '@/domain/post-comments';

export function CommentList({ postId, onReply, highlightId }: { postId: string; onReply(c: Comment): void; highlightId?: string | null }) {
  const t = usePostInteractionsText();
  const { state } = useSocial();
  const post = state.posts.find((p) => p.id === postId);
  const visualCount = Math.max(0, Math.floor(Number(post?.displayMetrics?.comments) || 0));
  const { roots,replies }=useMemo(()=>postCommentThreads(state,postId),[state.comments,state.posts,postId]);
  const [openMenu,setOpenMenu]=useState<string|null>(null);
  useEffect(()=>{setOpenMenu(null);},[postId]);
  useEffect(()=>{
    if(!openMenu)return;
    const close=(e:PointerEvent)=>{if(!(e.target instanceof Element)||!e.target.closest('[data-comment-menu]'))setOpenMenu(null);};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpenMenu(null);};
    document.addEventListener('pointerdown',close);document.addEventListener('keydown',key);
    return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key);};
  },[openMenu]);

  if (!roots.length)
    return (
      <div className="py-12 text-center" data-testid="empty-comments">
        {visualCount > 0 ? (
          <>
            <p className="font-display text-lg font-light">{visualCount.toLocaleString()} {t("Comentarios contabilizados sin mensajes visibles")}</p>
          </>
        ) : (
          <>
            <p className="font-display text-lg font-light">{t("Todavía no hay comentarios")}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t("Di algo bonito. O algo cierto.")}</p>
          </>
        )}
      </div>
    );

  return (
    <ul className="flex flex-col gap-3.5 py-2">
      {roots.map((c) => (
        <CommentNode key={c.id} comment={c} replies={replies} onReply={onReply} highlightId={highlightId} openMenu={openMenu} setOpenMenu={setOpenMenu} />
      ))}
    </ul>
  );
}

function CommentNode({ comment, replies, onReply, highlightId,openMenu,setOpenMenu }: { comment: Comment; replies: Map<string, Comment[]>; onReply(c: Comment): void; highlightId?: string | null; openMenu:string|null;setOpenMenu(id:string|null):void }) {
  const threadReplies=replies.get(comment.id)??[];

  return (
    <li data-testid={`thread-comment-${comment.id}`} className="min-w-0">
      <CommentRow comment={comment} onReply={onReply} highlight={highlightId === comment.id} openMenu={openMenu} setOpenMenu={setOpenMenu} />
      {threadReplies.length > 0 && (
        <ul className="mt-3 ml-8 min-w-0 flex flex-col gap-3 pl-2">
          {threadReplies.map((reply) => (
            <li key={reply.id} className="min-w-0" data-testid={`thread-comment-${reply.id}`}>
              <CommentRow comment={reply} onReply={onReply} small highlight={highlightId === reply.id} openMenu={openMenu} setOpenMenu={setOpenMenu} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function CommentRow({ comment, onReply, small, highlight,openMenu,setOpenMenu }: { comment: Comment; onReply(c: Comment): void; small?: boolean; highlight?: boolean;openMenu:string|null;setOpenMenu(id:string|null):void }) {
  const t = usePostInteractionsText();
  const { character, me, actions, state } = useSocial();
  const menuOpen=openMenu===comment.id;
  const setMenuOpen=(value:boolean)=>setOpenMenu(value?comment.id:null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.text);
  const [error, setError] = useState<string | null>(null);
  const author = character(comment.authorId);
  const replyTo = small && comment.parentId && comment.replyToAuthorId ? character(comment.replyToAuthorId) : undefined;
  if (!author && !comment.guestHandle) return null;
  const liked = comment.likes.includes(me.id);
  const canEdit = canEditPostComment(state,comment,me.id);
  const canDelete = comment.authorId === me.id || state.posts.some(p => p.id === comment.postId && p.authorId === me.id);
  return (
    <div className={cn('flex gap-3 rounded-2xl transition-colors', highlight && 'bg-accent/50 -mx-2 p-2')} data-testid={`comment-${comment.id}`}>
      {comment.guestHandle ? <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-secondary text-xs">♡</div> : author && <Link href={`/profile/${author.id}`} className="shrink-0" data-testid={`link-comment-author-${comment.id}`}><CharacterAvatar character={author} size={small ? 26 : 32} /></Link>}
      <div className="min-w-0 flex-1">
        <p className="text-[14px] leading-snug">
          {comment.guestHandle ? <span className="mr-1.5 font-semibold">@{comment.guestHandle}</span> : author && <Link href={`/profile/${author.id}`} className="mr-1.5 font-semibold">{author.handle}<VerifiedBadge account={author} className="ml-0.5 h-3.5 w-3.5 align-[-2px]" /></Link>}
          {replyTo && <span className="mr-1 text-primary">@{replyTo.handle}</span>}
          <span className="text-foreground/90"><SocialText text={comment.text} /></span>
        </p>
        {editing && <form className="mt-2 flex flex-col gap-2" onSubmit={e => { e.preventDefault(); try { actions.editComment(comment.id, draft); setEditing(false); setError(null); } catch (err) { setError((err as Error).message); } }}><textarea className="w-full rounded-lg border border-border bg-background p-2 text-sm" value={draft} maxLength={comment.guestHandle?500:2000} autoFocus onChange={e => setDraft(e.target.value)} aria-label="Editar comentario" /><div className="flex gap-3 text-xs"><button type="submit" disabled={!draft.trim()} className="text-primary disabled:opacity-40">Guardar</button><button type="button" onClick={() => {setEditing(false);setError(null);}}>Cancelar</button></div></form>}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <div className="mt-1.5 flex items-center gap-4 text-xs text-muted-foreground">
          <span>{timeAgo(comment.createdAt)}</span>
          {comment.likes.length > 0 && <span>{comment.likes.length} {t("Me gusta")}</span>}
          {!comment.guestHandle && <button onClick={() => onReply(comment)} className="-my-3 h-11 font-semibold hover:text-foreground" data-testid={`button-reply-${comment.id}`}>
            Responder
          </button>}
        </div>
      </div>
      {(canEdit || canDelete) && <div className="relative shrink-0" data-comment-menu><button type="button" aria-label="Opciones del comentario" aria-expanded={menuOpen} data-testid={`comment-menu-${comment.id}`} className="grid h-11 w-8 place-items-center" onClick={() => setMenuOpen(!menuOpen)}><MoreHorizontal className="h-4 w-4" /></button>{menuOpen && <div className="absolute right-0 top-10 z-30 min-w-32 rounded-2xl border border-border/60 bg-card/95 p-1.5 shadow-lg backdrop-blur-xl">{canEdit && <button type="button" className="block min-h-10 w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-secondary/70" onClick={() => { setDraft(comment.text); setEditing(true); setMenuOpen(false); }}>Editar</button>}{canDelete && <button type="button" className="block w-full rounded px-3 py-2 text-left text-sm text-destructive" onClick={() => { setMenuOpen(false); if (window.confirm('¿Eliminar este comentario?')) { try { actions.deleteComment(comment.id); } catch (err) { setError((err as Error).message); } } }}>Eliminar</button>}</div>}</div>}
      <button
        onClick={() => actions.toggleCommentLike(comment.id)}
        className="tap -mr-2 grid h-11 w-11 shrink-0 place-items-center"
        aria-label={t(liked ? 'Quitar me gusta' : 'Me gusta')}
        aria-pressed={liked}
        data-testid={`button-like-comment-${comment.id}`}
      >
        <Heart className={cn('h-3.5 w-3.5', liked ? 'fill-primary text-primary' : 'text-muted-foreground')} strokeWidth={1.8} />
      </button>
    </div>
  );
}

export function CommentComposer({ postId, replyTo, onClearReply, autoFocus }: { postId: string; replyTo: Comment | null; onClearReply(): void; autoFocus?: boolean }) {
  const t = usePostInteractionsText();
  const language = useLanguage();
  const ct = (key:string) => language === 'es' ? key : (communityLabels[language]?.[key] ?? communityLabels.en[key] ?? key);
  const { me, character, actions, state, universeId } = useSocial();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [communityOpen, setCommunityOpen] = useState(false);
  const [guestHandle, setGuestHandle] = useState('');
  const [guestText, setGuestText] = useState('');
  const [communityFrequency, setCommunityFrequency] = useState('normal');
  const [generatingCommunity, setGeneratingCommunity] = useState(false);
  const [generatedBatches, setGeneratedBatches] = useState(0);
  const post = state.posts.find((p) => p.id === postId);
  const canAddCommunity = !me.privateAccount && post?.authorId === me.id && post.commentsEnabled !== false;
  const ref = useRef<HTMLTextAreaElement>(null);
  const target = replyTo ? character(replyTo.authorId) : undefined;

  const generateCommunity = async () => {
    if (generatingCommunity || !canAddCommunity) return;
    setGeneratingCommunity(true);
    setError(null);
    try {
      const range: Record<string, [number, number]> = { occasional: [1, 2], normal: [3, 4], high: [5, 6] };
      const [min, max] = range[communityFrequency] ?? range.normal;
      const count = min + Math.floor(Math.random() * (max - min + 1));
      const result = await customFetch<{ comments: Array<{ handle: string; text: string }> }>('/api/community-comments/draft', {
        method: 'POST', responseType: 'json', body: JSON.stringify({ universeId, postId, count }),
        headers: { 'Content-Type': 'application/json' },
      });
      const drafts = (result.comments ?? []).slice(0, 6);
      if (!drafts.length) throw new Error('La IA no devolvió comentarios válidos. Intentá nuevamente.');
      let saved = 0;
      for (const item of drafts) {
        try { actions.addCommunityComment(postId, item.handle, item.text); saved += 1; }
        catch (saveError) { if (!saved) throw saveError; console.warn('[community-comments] partial save', saveError); }
      }
      setGeneratedBatches(v => v + 1);
    } catch (err) { setError(`${ct('No se pudieron generar comentarios.')} ${err instanceof Error ? err.message : String(err)}`); }
    finally { setGeneratingCommunity(false); }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    try {
      if (replyTo) actions.addComment(postId, text, replyTo.id, replyTo.authorId);
      else actions.addComment(postId, text);
    } catch (err) {
      setError((err as Error).message);
      return;
    }
    setError(null);
    setText('');
    onClearReply();
  };

  if (post?.commentsEnabled === false)
    return (
      <p className="rounded-2xl bg-secondary px-4 py-3 text-center text-sm text-muted-foreground" data-testid="status-comments-disabled">
        Los comentarios están desactivados. El historial se conserva.
      </p>
    );

  return (
    <div>
      {error && <p role="alert" className="mb-2 text-xs text-destructive" data-testid="text-comment-error">{error}</p>}
      {replyTo && target && (
        <div className="mb-2 flex items-center justify-between rounded-full bg-secondary px-4 py-1.5 text-xs text-muted-foreground">
          <span>{t("Respondiendo a")} <span className="text-foreground">@{target.handle}</span></span>
          <button onClick={onClearReply} aria-label={t("Cancelar respuesta")} className="-my-3 grid h-11 w-11 place-items-center" data-testid="button-cancel-reply">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {canAddCommunity && <details key={postId} className="mb-3 rounded-xl border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">{ct("Comentarios de comunidad ficticia")}</summary>
        <div className="mt-3 space-y-2">
          <label className="block text-xs text-muted-foreground" htmlFor="community-frequency">{ct("Cantidad por tanda")}</label>
          <select id="community-frequency" className="w-full rounded-lg border border-input bg-background p-2" value={communityFrequency} onChange={e => setCommunityFrequency(e.target.value)}>
            <option value="occasional">{ct("Ocasional · 1–2")}</option>
            <option value="normal">{ct("Normal · 3–4")}</option>
            <option value="high">{ct("Alta · 5–6")}</option>
          </select>
          <button type="button" className="w-full rounded-lg border border-border px-3 py-2 text-primary disabled:opacity-50" disabled={generatingCommunity} onClick={() => void generateCommunity()}>{generatingCommunity ? ct("Generando…") : generatedBatches ? ct("Generar más comentarios con IA") : ct("Generar comentarios con IA")}</button>
          <p className="text-xs text-muted-foreground">{ct("Solo se generan al tocar el botón (máximo seis por tanda). Las publicaciones antiguas no se modifican automáticamente.")}</p>
          <button type="button" className="text-primary" onClick={() => setCommunityOpen(!communityOpen)}>{communityOpen ? ct('Cerrar') : ct('+ Agregar comentario manual')}</button>
          {communityOpen && <form className="space-y-2" onSubmit={e => { e.preventDefault(); try { actions.addCommunityComment(postId, guestHandle, guestText); setGuestText(''); setError(null); } catch (err) { setError((err as Error).message); } }}>
            <input className="w-full rounded-lg border border-input bg-background p-2" value={guestHandle} onChange={e => setGuestHandle(e.target.value)} placeholder={`@${me.handle}.fans`} maxLength={33} aria-label={ct("Usuario ficticio")} />
            <textarea className="w-full rounded-lg border border-input bg-background p-2" value={guestText} onChange={e => setGuestText(e.target.value)} placeholder={ct("Comentario de fan")} maxLength={500} aria-label={ct("Comentario ficticio")} />
            <button className="rounded-lg bg-primary px-3 py-2 text-primary-foreground" type="submit">{ct("Agregar comentario")}</button>
          </form>}
        </div>
      </details>}
      <form onSubmit={submit} className="flex flex-wrap items-center gap-3 pb-1"><FormattingToolbar inputRef={ref} value={text} onChange={setText} maxLength={500} className="w-full" />
        <CharacterAvatar character={me} size={34} />
        <textarea
          rows={1}
          ref={ref}
          key={replyTo?.id ?? 'root'}
          autoFocus={autoFocus || !!replyTo}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={replyTo ? t('Escribe tu respuesta…') : `${t('Comentar como')} ${me.name.split(' ')[0]}…`}
          className="min-h-11 min-w-0 flex-1 resize-none rounded-[22px] border border-input/60 bg-secondary/60 px-4 py-3 text-base placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
          aria-label={t("Comentario")}
          data-testid="input-comment"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          className="h-11 px-1 text-sm font-semibold text-primary disabled:opacity-40"
          data-testid="button-comment-submit"
        >
          Publicar
        </button>
      </form>
    </div>
  );
}
