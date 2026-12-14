import { AlertCircle, RefreshCw } from "lucide-react";

export function QueryErrorBanner({
  message = "Couldn't load your latest data. Check your connection and try again.",
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="panel flex flex-wrap items-center justify-between gap-3 border-bad/40 bg-bad/5 px-4 py-3 text-sm"
    >
      <div className="flex min-w-0 items-center gap-2.5 text-bad">
        <AlertCircle className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0">{message}</span>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="press inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
        >
          <RefreshCw className="size-3.5" aria-hidden />
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function PanelSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="panel divide-y divide-border/60 overflow-hidden" aria-busy="true">
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3.5 px-4 py-3.5">
          <div className="size-9 shrink-0 animate-pulse rounded-xl bg-muted" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-2/5 animate-pulse rounded bg-muted" />
            <div className="h-2.5 w-3/5 animate-pulse rounded bg-muted/70" />
          </div>
          <div className="h-4 w-16 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}
