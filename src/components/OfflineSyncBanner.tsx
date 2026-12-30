import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/hooks/useSession";
import { useRecordTransaction } from "@/lib/ledger";
import { flushOfflineDrafts, loadOfflineDrafts } from "@/lib/offline-queue";

/**
 * Displays a calm offline indicator and safely flushes queued idempotent drafts when online.
 */
export function OfflineSyncBanner() {
  const { user } = useSession();
  const recordTx = useRecordTransaction();
  const [online, setOnline] = useState(true);
  const [queuedCount, setQueuedCount] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setOnline(navigator.onLine);
    setQueuedCount(loadOfflineDrafts(user?.id).length);

    const onOnline = async () => {
      setOnline(true);
      if (!user?.id) return;
      const pending = loadOfflineDrafts(user.id);
      if (pending.length === 0) return;
      const { synced, remaining } = await flushOfflineDrafts(user.id, (d) =>
        recordTx.mutateAsync({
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
    };
    const onOffline = () => {
      setOnline(false);
      setQueuedCount(loadOfflineDrafts(user?.id).length);
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [user?.id, recordTx]);

  if (online && queuedCount === 0) return null;

  return (
    <div
      role="status"
      className="no-print fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-warn/40 bg-surface px-4 py-1.5 text-xs font-medium text-foreground shadow-card lg:bottom-5"
    >
      <WifiOff className="size-3.5 text-warn" />
      <span>
        {!online ? "Offline mode" : "Back online"}
        {queuedCount > 0 ? ` · ${queuedCount} queued draft(s)` : ""}
      </span>
    </div>
  );
}
