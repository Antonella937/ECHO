import type { ReactNode } from 'react';
import { EchoSplash } from '../branding/echo-brand';

/** All full app/route waits use the same launch branding, not placeholder cards. */
export function AppSkeleton() {
  return <EchoSplash />;
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-8 py-20 text-center" data-testid="empty-state">
      <div className="mb-5 h-14 w-14 rounded-full border border-dashed border-primary/40" />
      <p className="font-display text-xl font-light tracking-wide">{title}</p>
      <p className="mt-2 max-w-[280px] text-sm leading-relaxed text-muted-foreground">{body}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
