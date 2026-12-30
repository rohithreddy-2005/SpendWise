/**
 * Offline transaction draft queue (Phase 3E PWA).
 * Scoped strictly per userId in localStorage so switching accounts never leaks drafts.
 * Each draft carries a deterministic clientRequestId so reconnecting sync never duplicates.
 */

export type OfflineTxDraft = {
  clientRequestId: string;
  userId: string;
  txType: "expense" | "income" | "transfer";
  amountPaise: number;
  occurredOn: string;
  title: string;
  accountId: string;
  toAccountId?: string | null;
  expenseCategoryId?: string | null;
  incomeSourceId?: string | null;
  note?: string | null;
  createdAt: string;
};

export const OFFLINE_QUEUE_EVENT = "spenditwise:offline-queue-change";

const keyFor = (userId: string) => `spenditwise_offline_drafts_${userId}`;

function notifyQueueChange() {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  }
}

function extractErrorMessage(err: unknown): string {
  if (!err) return "";
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && "message" in err && typeof err.message === "string") {
    return err.message;
  }
  return String(err);
}

export function isLikelyOfflineError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (!err) return false;
  const msg = extractErrorMessage(err);
  return /failed to fetch|networkerror|network request failed|fetch failed|load failed|offline|err_internet_disconnected/i.test(
    msg,
  );
}

export function loadOfflineDrafts(userId: string | undefined, storage?: Storage): OfflineTxDraft[] {
  if (!userId) return [];
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  if (!store) return [];
  try {
    const raw = store.getItem(keyFor(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (d): d is OfflineTxDraft =>
        d &&
        typeof d === "object" &&
        d.userId === userId &&
        typeof d.clientRequestId === "string" &&
        (d.txType === "expense" || d.txType === "income" || d.txType === "transfer") &&
        typeof d.accountId === "string" &&
        d.accountId.length > 0 &&
        typeof d.amountPaise === "number" &&
        Number.isFinite(d.amountPaise) &&
        d.amountPaise > 0,
    );
  } catch {
    return [];
  }
}

export function enqueueOfflineDraft(draft: OfflineTxDraft, storage?: Storage): OfflineTxDraft[] {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  const existing = loadOfflineDrafts(draft.userId, store);
  if (existing.some((d) => d.clientRequestId === draft.clientRequestId)) {
    return existing;
  }
  const next = [...existing, draft].slice(-50);
  try {
    store?.setItem(keyFor(draft.userId), JSON.stringify(next));
    if (!storage) notifyQueueChange();
  } catch {
    // ignore quota errors safely
  }
  return next;
}

export function removeOfflineDraft(
  userId: string,
  clientRequestId: string,
  storage?: Storage,
): OfflineTxDraft[] {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  const next = loadOfflineDrafts(userId, store).filter(
    (d) => d.clientRequestId !== clientRequestId,
  );
  try {
    store?.setItem(keyFor(userId), JSON.stringify(next));
    if (!storage) notifyQueueChange();
  } catch {
    // ignore
  }
  return next;
}

export function clearOfflineDrafts(userId: string | undefined, storage?: Storage): void {
  if (!userId) return;
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : undefined);
  try {
    store?.removeItem(keyFor(userId));
    if (!storage) notifyQueueChange();
  } catch {
    // ignore
  }
}

export async function flushOfflineDrafts(
  userId: string,
  submit: (draft: OfflineTxDraft) => Promise<unknown>,
  storage?: Storage,
): Promise<{ synced: number; remaining: number; lastError?: string }> {
  const drafts = loadOfflineDrafts(userId, storage);
  let synced = 0;
  let lastError: string | undefined;
  for (const d of drafts) {
    try {
      await submit(d);
      removeOfflineDraft(userId, d.clientRequestId, storage);
      synced++;
    } catch (err) {
      // Stop early on connectivity or server error; draft stays queued safely for retry
      lastError = extractErrorMessage(err) || "Could not sync draft.";
      break;
    }
  }
  const remaining = loadOfflineDrafts(userId, storage).length;
  return lastError !== undefined ? { synced, remaining, lastError } : { synced, remaining };
}
