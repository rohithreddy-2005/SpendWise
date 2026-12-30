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

const keyFor = (userId: string) => `spenditwise_offline_drafts_${userId}`;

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
        typeof d.amountPaise === "number",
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
  } catch {
    // ignore
  }
  return next;
}

export async function flushOfflineDrafts(
  userId: string,
  submit: (draft: OfflineTxDraft) => Promise<unknown>,
  storage?: Storage,
): Promise<{ synced: number; remaining: number }> {
  const drafts = loadOfflineDrafts(userId, storage);
  let synced = 0;
  for (const d of drafts) {
    try {
      await submit(d);
      removeOfflineDraft(userId, d.clientRequestId, storage);
      synced++;
    } catch {
      // Stop early on connectivity failure; draft stays queued safely for retry
      break;
    }
  }
  return { synced, remaining: loadOfflineDrafts(userId, storage).length };
}
