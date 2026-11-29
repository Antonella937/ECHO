import { usePostComposeText } from '@/lib/post-compose-translations';
import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { useSocial } from '@/store/social-store';
import { Sheet } from './sheet';
import { AccountPicker } from './account-picker';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/hooks/use-toast';
import { postMedia } from '@/domain/post-media';
import { compressImage, uploadPrivateImage, uploadPublicationImage, useMediaResolver } from '@/lib/media';
import type { Post, PostMedia } from '@/domain/types';
import type { PostEdit } from '@/domain/social-features';

type Draft = { caption: string; location: string; taggedAccountIds: string[]; commentsEnabled: boolean; media: PostMedia[] };
const snap = (p: Post) => ({ caption: p.caption, location: p.location, taggedAccountIds: p.taggedAccountIds, commentsEnabled: p.commentsEnabled, media: p.media, image: p.image });

export function EditPostSheet({ post, open, onClose }: { post: Post; open: boolean; onClose(): void }) {
  const t = usePostComposeText();
  const { actions, me } = useSocial();
  const resolveMedia = useMediaResolver();
  const [uploading, setUploading] = useState(false);
  const original = useRef<ReturnType<typeof snap> | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && !draft) {
      original.current = snap(post);
      setDraft({ caption: post.caption, location: post.location, taggedAccountIds: post.taggedAccountIds ?? [], commentsEnabled: post.commentsEnabled !== false, media: postMedia(post) });
      setError(null);
    }
  }, [open, draft, post]);

  if (!draft) return null;
  const close = () => { if (uploading) return; setDraft(null); setError(null); onClose(); };

  const replacePhoto = async (file: File, index: number) => {
    setUploading(true);
    setError(null);
    try {
      const isGif = file.type === 'image/gif';
      const url = isGif
        ? await uploadPublicationImage(file)
        : await uploadPrivateImage(await compressImage(file));
      setDraft(current => current && {
        ...current,
        media: current.media.map((item, position) => position === index
          ? { id: item.id, type: 'image', url, ...(isGif ? { mimeType: 'image/gif' } : {}) }
          : item),
      });
    } catch (e) {
      setError((e as Error).message || t('No se pudo guardar. Tu borrador sigue aquí.'));
    } finally {
      setUploading(false);
    }
  };

  const save = () => {
    if (uploading) return;
    const o = original.current!;
    const patch: Partial<PostEdit> = {};
    const expected: Partial<PostEdit> & Pick<Partial<Post>, 'image'> = {};
    if (draft.media.some((item, index) => item.url !== (o.media?.length ? o.media[index]?.url : o.image))) {
      patch.media = draft.media;
      expected.media = o.media;
      expected.image = o.image;
    }
    if (draft.caption !== o.caption) { patch.caption = draft.caption; expected.caption = o.caption; }
    if (draft.location !== o.location) { patch.location = draft.location; expected.location = o.location; }
    const tagsSame = JSON.stringify([...(o.taggedAccountIds ?? [])].sort()) === JSON.stringify([...draft.taggedAccountIds].sort());
    if (!tagsSame) { patch.taggedAccountIds = draft.taggedAccountIds; expected.taggedAccountIds = o.taggedAccountIds; }
    if (draft.commentsEnabled !== (o.commentsEnabled !== false)) { patch.commentsEnabled = draft.commentsEnabled; expected.commentsEnabled = o.commentsEnabled; }
    if (!Object.keys(patch).length) return close();
    try {
      actions.editPost(post.id, patch, expected);
      toast({ title: t('Publicación actualizada') });
      close();
    } catch (e) {
      setError((e as Error).message || t('No se pudo guardar. Tu borrador sigue aquí.'));
    }
  };

  return (
    <Sheet open={open} onClose={close} title={t("Editar publicación")} testId="sheet-edit-post"
      footer={<button onClick={save} disabled={uploading} className="tap h-12 w-full rounded-2xl bg-primary text-[15px] font-semibold text-primary-foreground" data-testid="button-edit-post-save">{t("Guardar cambios")}</button>}>
      <div className="pb-2">
        {draft.media.map((item, index) => item.type === 'image' && (
          <label key={item.id} className="mb-3 flex cursor-pointer items-center gap-3 rounded-2xl border border-border p-2">
            <img src={resolveMedia(item.url, { sourceType: 'post', sourceContentId: post.id }) || undefined} alt="" className="h-12 w-12 rounded-lg bg-secondary object-cover" />
            <span className="text-sm font-medium">{t(uploading ? 'Procesando…' : 'Cambiar foto')}{draft.media.length > 1 ? ` ${index + 1}` : ''}</span>
            <input type="file" accept="image/*,.heic,.heif" disabled={uploading} className="sr-only" onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void replacePhoto(file, index);
            }} />
          </label>
        ))}
        <textarea value={draft.caption} onChange={(e) => setDraft({ ...draft, caption: e.target.value.slice(0, 5000) })} rows={3} aria-label={t("Pie de foto")}
          className="min-h-[88px] w-full resize-none rounded-2xl border border-input bg-card px-4 py-3 text-[15px] leading-relaxed focus:border-primary/60 focus:outline-none" data-testid="input-edit-caption" />
        <p className="mt-1 text-right text-xs text-muted-foreground">{draft.caption.length}/5000</p>
        <label className="mt-3 flex items-center gap-3 rounded-2xl border border-input bg-card px-4">
          <MapPin className="h-4 w-4 text-muted-foreground" strokeWidth={1.6} />
          <input aria-label={t("Ubicación")} value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value.slice(0, 80) })} placeholder={t("Añadir ubicación")}
            className="h-12 flex-1 bg-transparent text-[15px] placeholder:text-muted-foreground focus:outline-none" data-testid="input-edit-location" />
        </label>
        <AccountPicker label={t("Etiquetar cuentas")} value={draft.taggedAccountIds} onChange={(ids) => setDraft({ ...draft, taggedAccountIds: ids })} excludeId={me.id} testIdPrefix="button-edit-tag" />
        <label className="mt-3 flex items-center justify-between rounded-2xl border border-border px-4 py-3">
          <span><span className="block text-sm font-medium">{t("Permitir comentarios")}</span><span className="text-xs text-muted-foreground">{t("Los comentarios existentes se conservan.")}</span></span>
          <Switch checked={draft.commentsEnabled} onCheckedChange={(v) => setDraft({ ...draft, commentsEnabled: v })} data-testid="switch-edit-comments" />
        </label>
        {error && <p role="alert" className="mt-3 rounded-2xl bg-destructive/15 px-4 py-3 text-sm text-destructive" data-testid="text-edit-post-error">{error}</p>}
      </div>
    </Sheet>
  );
}
