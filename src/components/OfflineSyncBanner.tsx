import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/hooks/useSession";
import { useRecordTransaction } from "@/lib/ledger";
import { OFFLINE_QUEUE_EVENT, flushOfflineDrafts, loadOfflineDrafts } from "@/lib/offline-queue";

/**
 * Displays a calm offline indicator and safely flushes queued idempotent drafts when online.
 */
export function OfflineSyncBanner() {
  const { user } = useSession();
  const recordTx = useRecordTransaction();
  const [online, setOnline] = useState(true);
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const flushingRef = useRef(false);
  const mutateAsyncRef = useRef(recordTx.mutateAsync);
  mutateAsyncRef.current = recordTx.mutateAsync;

  const syncPending = useCallback(async () => {
    if (!user?.id || flushingRef.current) return;
    const pending = loadOfflineDrafts(user.id);
    if (pending.length === 0) {
      setQueuedCount(0);
      return;
    }
    flushingRef.current = true;
    setSyncing(true);
    try {
      const { synced, remaining, lastError } = await flushOfflineDrafts(user.id, (d) =>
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
      setQueuedCount(remaining);
      if (synced > 0) {
        toast.success(`Synced ${synced} offline draft(s) safely.`);
      }
      if (remaining > 0 && lastError) {
        toast.error(`Sync paused: ${lastError}`);
      }
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const refreshCount = () => setQueuedCount(loadOfflineDrafts(user?.id).length);

    setOnline(navigator.onLine !== false);
    refreshCount();

    const onOnline = () => {
      setOnline(true);
      void syncPending();
    };
    const onOffline = () => {
      setOnline(false);
      refreshCount();
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, refreshCount);
    window.addEventListener("storage", refreshCount);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, refreshCount);
      window.removeEventListener("storage", refreshCount);
    };
  }, [user?.id, syncPending]);

  if (online && queuedCount === 0) return null;

  return (
    <div
      role="status"
      className="no-print fixed bottom-20 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-warn/40 bg-surface px-4 py-1.5 text-xs font-medium text-foreground shadow-card lg:bottom-5"
    >
      <WifiOff className="size-3.5 shrink-0 text-warn" />
      <span className="truncate">
        {!online ? "Offline mode" : "Pending sync"}
        {queuedCount > 0 ? ` · ${queuedCount} draft(s)` : ""}
      </span>
      {online && queuedCount > 0 ? (
        <button
          type="button"
          onClick={() => void syncPending()}
          disabled={syncing}
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
        >
          <RefreshCw className={`size-3 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Syncing…" : "Sync now"}
        </button>
      ) : null}
    </div>
  );
}
