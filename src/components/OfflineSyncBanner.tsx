import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Trash2, WifiOff } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSession } from "@/hooks/useSession";
import { useRecordTransaction } from "@/lib/ledger";
import { formatPaise } from "@/lib/money";
import {
  OFFLINE_QUEUE_EVENT,
  flushOfflineDrafts,
  loadOfflineDrafts,
  removeOfflineDraft,
  type OfflineTxDraft,
} from "@/lib/offline-queue";

function isAuthExpiryError(msg: string | null): boolean {
  if (!msg) return false;
  return /jwt|token|expired|not authenticated|unauthorized|401|auth/i.test(msg);
}

/**
 * Displays a calm offline indicator, lets users inspect/remove queued drafts,
 * and safely flushes queued idempotent drafts when online.
 */
export function OfflineSyncBanner() {
  const { user, openAuthModal } = useSession();
  const recordTx = useRecordTransaction();
  const [online, setOnline] = useState(true);
  const [drafts, setDrafts] = useState<OfflineTxDraft[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState<OfflineTxDraft | null>(null);
  const flushingRef = useRef(false);
  const mutateAsyncRef = useRef(recordTx.mutateAsync);
  mutateAsyncRef.current = recordTx.mutateAsync;

  const queuedCount = drafts.length;

  const syncPending = useCallback(async () => {
    if (!user?.id || flushingRef.current) return;
    const pending = loadOfflineDrafts(user.id);
    if (pending.length === 0) {
      setDrafts([]);
      setLastError(null);
      return;
    }
    flushingRef.current = true;
    setSyncing(true);
    setLastError(null);
    try {
      const {
        synced,
        remaining,
        lastError: errMsg,
      } = await flushOfflineDrafts(user.id, (d) =>
        mutateAsyncRef.current({
          txType: d.txType,
          amountPaise: d.amountPaise,
          occurredOn: d.occurredOn,
          title: d.title,
          accountId: d.accountId,
          toAccountId: d.toAccountId ?? null,
          expenseCategoryId: d.expenseCategoryId ?? null,
          incomeSourceId: d.incomeSourceId ?? null,
          note: d.note ?? null,
          clientRequestId: d.clientRequestId,
        }),
      );
      setDrafts(loadOfflineDrafts(user.id));
      if (synced > 0) {
        toast.success(`Synced ${synced} offline draft(s) safely.`);
      }
      if (remaining > 0 && errMsg) {
        if (isAuthExpiryError(errMsg)) {
          const authMsg =
            "Your session expired. Sign in again to sync — your queued drafts remain safely saved on this device.";
          setLastError(authMsg);
          toast.error("Session expired — sign in to sync queued drafts.");
        } else {
          setLastError(errMsg);
          toast.error(`Sync paused: ${errMsg}`);
        }
      } else if (remaining === 0) {
        setDetailsOpen(false);
      }
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const refreshQueue = () => setDrafts(loadOfflineDrafts(user?.id));

    setOnline(navigator.onLine !== false);
    refreshQueue();
    setLastError(null);

    const onOnline = () => {
      setOnline(true);
      void syncPending();
    };
    const onOffline = () => {
      setOnline(false);
      refreshQueue();
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, refreshQueue);
    window.addEventListener("storage", refreshQueue);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, refreshQueue);
      window.removeEventListener("storage", refreshQueue);
    };
  }, [user?.id, syncPending]);

  if (online && queuedCount === 0) return null;

  return (
    <>
      <div
        role="status"
        className="no-print fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-warn/40 bg-surface px-4 py-1.5 text-xs font-medium text-foreground lg:bottom-5"
      >
        <WifiOff className="size-3.5 shrink-0 text-warn" />
        <button
          type="button"
          onClick={() => queuedCount > 0 && setDetailsOpen(true)}
          className={
            queuedCount > 0
              ? "whitespace-nowrap underline-offset-2 hover:underline"
              : "whitespace-nowrap"
          }
        >
          {!online
            ? queuedCount > 0
              ? `Offline · ${queuedCount} draft${queuedCount === 1 ? "" : "s"}`
              : "Offline mode"
            : `${queuedCount} draft${queuedCount === 1 ? "" : "s"} pending`}
        </button>
        {online && queuedCount > 0 ? (
          <button
            type="button"
            onClick={() => void syncPending()}
            disabled={syncing}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`size-3 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing…" : "Sync now"}
          </button>
        ) : null}
      </div>

      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Queued offline drafts</DialogTitle>
            <DialogDescription>
              Drafts are isolated to your account on this device and carry unique request IDs so
              syncing never creates duplicates.
            </DialogDescription>
          </DialogHeader>

          {lastError ? (
            <div
              role="alert"
              className="space-y-2 rounded-xl border border-bad/40 bg-bad/5 px-3 py-2 text-xs text-bad"
            >
              <p>Last sync issue: {lastError}</p>
              {isAuthExpiryError(lastError) ? (
                <button
                  type="button"
                  onClick={() => {
                    setDetailsOpen(false);
                    openAuthModal("Sign in again to sync your queued offline drafts.");
                  }}
                  className="inline-flex min-h-8 items-center rounded-full bg-primary px-3 text-[11px] font-semibold text-primary-foreground"
                >
                  Sign in to sync
                </button>
              ) : null}
            </div>
          ) : null}

          <ul className="max-h-64 divide-y divide-border/70 overflow-y-auto rounded-xl border border-border">
            {drafts.map((d) => (
              <li key={d.clientRequestId} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{d.title}</p>
                  <p className="tabular text-[11px] text-muted-foreground">
                    {d.txType} · {d.occurredOn} · {formatPaise(d.amountPaise)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Remove draft ${d.title}`}
                  onClick={() => setConfirmDiscard(d)}
                  className="press grid size-10 shrink-0 place-items-center rounded-xl border border-border text-muted-foreground hover:border-bad/40 hover:text-bad"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>

          <DialogFooter className="flex-row justify-end gap-2">
            <button
              type="button"
              onClick={() => setDetailsOpen(false)}
              className="press rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
            >
              Close
            </button>
            {online && queuedCount > 0 ? (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void syncPending()}
                className="press inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                <RefreshCw className={`size-3.5 ${syncing ? "animate-spin" : ""}`} />
                {syncing ? "Syncing…" : "Sync all"}
              </button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={confirmDiscard !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDiscard(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsynced draft?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDiscard
                ? `"${confirmDiscard.title}" (${formatPaise(confirmDiscard.amountPaise)}) has not synced yet. Removing it permanently deletes this draft from this device.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmDiscard(null)}>
              Keep draft
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!user?.id || !confirmDiscard) return;
                const next = removeOfflineDraft(user.id, confirmDiscard.clientRequestId);
                setDrafts(next);
                setConfirmDiscard(null);
                if (next.length === 0) {
                  setLastError(null);
                  setDetailsOpen(false);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Discard draft
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
