import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  clearOfflineDrafts,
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

  it("clears only the targeted guest user drafts and drops malformed entries", () => {
    const store = makeMemoryStorage();
    enqueueOfflineDraft(sampleDraft("guest-1", "req-a"), store);
    enqueueOfflineDraft(sampleDraft("named-2", "req-b"), store);

    clearOfflineDrafts("guest-1", store);
    expect(loadOfflineDrafts("guest-1", store)).toHaveLength(0);
    expect(loadOfflineDrafts("named-2", store)).toHaveLength(1);

    // Inject corrupt/unsafe draft shapes under named-2
    store.setItem(
      "spenditwise_offline_drafts_named-2",
      JSON.stringify([
        sampleDraft("named-2", "valid"),
        { ...sampleDraft("named-2", "neg"), amountPaise: -100 },
        { ...sampleDraft("named-2", "badtype"), txType: "hack" },
        { ...sampleDraft("other-user", "leak"), userId: "other-user" },
      ]),
    );
    expect(loadOfflineDrafts("named-2", store).map((d) => d.clientRequestId)).toEqual(["valid"]);
  });

  it("enforces standalone manifest fields and strict SW privacy guards", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), "public/manifest.webmanifest"), "utf8"),
    ) as {
      display: string;
      start_url: string;
      scope: string;
      id: string;
      icons: Array<{ sizes: string; purpose: string; type: string }>;
      shortcuts: Array<{ url: string }>;
    };
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.id).toBe("/");
    expect(manifest.icons.some((i) => i.sizes === "192x192" && i.type === "image/png")).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(
      true,
    );
    expect(manifest.shortcuts.length).toBeGreaterThanOrEqual(2);

    const sw = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain('url.pathname.startsWith("/_server")');
    expect(sw).toContain('url.pathname.startsWith("/auth")');
    expect(sw).toContain('req.headers.has("authorization")');
    expect(sw).toContain("no-store");
    expect(sw).toContain("set-cookie");
    expect(sw).toContain("CLEAR_SHELL_NAV");
    expect(sw).toContain("access_token");
  });
});
