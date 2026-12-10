import { useFeedText } from '@/lib/feed-translations';
import { Link } from 'wouter';
import { useState } from 'react';
import { useSocial } from '@/store/social-store';
import { Bell, Plus, Send } from 'lucide-react';
import { StoryRail } from '@/components/echo/story-rail';
import { PostCard } from '@/components/echo/post-card';
import { EmptyState } from '@/components/echo/skeletons';
import { useFeed, useUnreadCounts } from '@/hooks/use-social-selectors';

export default function HomePage() {
  const { universeId, me } = useSocial();
  return <FeedView key={universeId+':'+me.id} />;
}
const FEED_BATCH=24;
function FeedView() {
  const [visible,setVisible]=useState(FEED_BATCH);
  const t = useFeedText();
  const feed = useFeed();
  const { notifications, messages } = useUnreadCounts();

  return (
    <div className="echo-v2-feed">
      <header className="echo-v2-feed-header sticky top-0 z-30 bg-background pt-[calc(env(safe-area-inset-top,0px)+12px)] lg:pt-0">
        <div className="relative flex h-16 items-center justify-center px-3">
          <h1 className="echo-interface-wordmark text-foreground" data-testid="text-wordmark">Echo</h1>
          <Link href="/create" aria-label={t("Crear publicación")} className="tap absolute left-2 grid h-11 w-11 place-items-center rounded-full lg:hidden" data-testid="link-header-create">
            <Plus className="h-7 w-7" strokeWidth={1.7} />
          </Link>
          <div className="absolute right-2 flex items-center lg:hidden">
            <Link href="/notifications" aria-label={t("Avisos")} className="tap relative grid h-11 w-11 place-items-center rounded-full" data-testid="link-header-notifications">
              <Bell className="h-6 w-6" strokeWidth={1.5} />
              {notifications > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-primary ring-2 ring-background" />}
            </Link>
            <Link href="/messages" aria-label={t("Mensajes")} className="tap relative grid h-11 w-11 place-items-center rounded-full" data-testid="link-header-messages">
              <Send className="h-[23px] w-[23px]" strokeWidth={1.5} />
              {messages > 0 && (
                <span className="absolute right-0.5 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[10.5px] font-bold text-primary-foreground ring-2 ring-background">
                  {messages}
                </span>
              )}
            </Link>
          </div>
        </div>
      </header>

      <div className="pt-1 lg:pt-6">
        <StoryRail />
        <div className="mb-3 h-px bg-border/60" />
        {feed.length === 0 ? (
          <EmptyState
            title={t("Un silencio raro")}
            body={t("No hay publicaciones todavía. Comparte la primera foto de este pequeño universo.")}
            action={<Link href="/create" className="inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground" data-testid="link-empty-create">{t("Crear publicación")}</Link>}
          />
        ) : (
          feed.slice(0,visible).map((p, i) => <PostCard key={p.id} post={p} eager={i < 2} />)
        )}
        {feed.length>visible && <button type="button" onClick={()=>setVisible(v=>v+FEED_BATCH)} className="mx-auto mb-5 block min-h-11 rounded-full border border-border px-5 text-sm font-medium text-muted-foreground" data-testid="button-load-older-feed">{t("Cargar publicaciones anteriores")}</button>}
        {feed.length > 0 && feed.length<=visible && (
          <p className="pb-6 pt-2 text-center text-xs tracking-[0.2em] text-muted-foreground/60">{t("ESTÁS AL DÍA")}</p>
        )}
      </div>
    </div>
  );
}
