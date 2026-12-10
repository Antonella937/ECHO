import type { ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import { EchoSplash } from '../branding/echo-brand';

/** Ordinary route loading stays within the shell; never show launch branding here. */
export function AppSkeleton({testId}: {testId?:string} = {}) {
  return <div className="grid min-h-[32dvh] w-full place-items-center text-muted-foreground" role="status" aria-label="Cargando" aria-busy="true" data-testid={testId}><LoaderCircle className="h-6 w-6 motion-safe:animate-spin" strokeWidth={1.5}/></div>;
}

// Per document lifecycle, not per route, universe, or component mount.
let startupFinished=false;
export function finishInitialLoading(){startupFinished=true;}
export function InitialLoading({testId}: {testId?:string} = {}) {
  if(startupFinished)return <AppSkeleton testId={testId}/>;
  return <div data-echo-startup-wait="true" data-testid={testId}>{typeof document!=='undefined'&&document.getElementById('echo-launch-overlay')?null:<EchoSplash/>}</div>;
}

/** Only startup may cover the UI. Rare lazy routes have no separate loading screen. */
export function RouteLoading(){return startupFinished?null:<InitialLoading/>;}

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
