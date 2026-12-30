import { describe, expect, it } from "vitest";
import {
  enqueueOfflineDraft,
  flushOfflineDrafts,
  isLikelyOfflineError,
  loadOfflineDrafts,
  removeOfflineDraft,
  type OfflineTxDraft,
} from "@/lib/offline-queue";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

const sampleDraft = (userId: string, id: string): OfflineTxDraft => ({
  clientRequestId: id,
  userId,
  txType: "expense",
  amountPaise: 25000,
  occurredOn: "2026-12-30",
  title: "Metro pass",
  accountId: "acct-1",
  expenseCategoryId: "cat-1",
  createdAt: "2026-12-30T08:00:00Z",
});

describe("Phase 3E offline draft queue", () => {
  it("scopes drafts strictly per user and deduplicates by clientRequestId", () => {
    const store = makeMemoryStorage();
    enqueueOfflineDraft(sampleDraft("u1", "req-1"), store);
    enqueueOfflineDraft(sampleDraft("u1", "req-1"), store); // duplicate ignored
    enqueueOfflineDraft(sampleDraft("u2", "req-2"), store);

    expect(loadOfflineDrafts("u1", store)).toHaveLength(1);
    expect(loadOfflineDrafts("u2", store)).toHaveLength(1);
    removeOfflineDraft("u1", "req-1", store);
    expect(loadOfflineDrafts("u1", store)).toHaveLength(0);
    expect(loadOfflineDrafts("u2", store)).toHaveLength(1);
  });

  it("flushes drafts sequentially and preserves remaining queue if offline error occurs", async () => {
    const store = makeMemoryStorage();
    enqueueOfflineDraft(sampleDraft("u1", "req-1"), store);
    enqueueOfflineDraft(sampleDraft("u1", "req-2"), store);

    const res = await flushOfflineDrafts(
      "u1",
      async (d) => {
        if (d.clientRequestId === "req-2") throw new Error("network down");
      },
      store,
    );
    expect(res).toEqual({ synced: 1, remaining: 1, lastError: "network down" });
    expect(loadOfflineDrafts("u1", store).map((d) => d.clientRequestId)).toEqual(["req-2"]);
  });

  it("classifies genuine connectivity errors without catching validation failures", () => {
    expect(isLikelyOfflineError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isLikelyOfflineError(new Error("NetworkError when attempting to fetch resource."))).toBe(
      true,
    );
    expect(isLikelyOfflineError(new Error("Load failed"))).toBe(true);
    expect(
      isLikelyOfflineError(
        new Error("Transaction date cannot be earlier than the account opening date."),
      ),
    ).toBe(false);
    expect(isLikelyOfflineError(new Error("Insufficient permission"))).toBe(false);
  });
});
