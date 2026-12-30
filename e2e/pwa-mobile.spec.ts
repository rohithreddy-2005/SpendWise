import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const BASE = process.env["PWA_BASE_URL"] ?? "http://localhost:4173";
const ARTIFACTS_DIR =
  process.env["ARTIFACTS_DIR"] ??
  "C:/Users/andem/.gemini/antigravity/brain/cd78deb0-4945-43c5-9ec4-5ad46a601158";
const TRACK_FILE = resolve(process.cwd(), "scratch/.playwright_created_users.json");

function trackCreatedUser(userId: string) {
  let list: string[] = [];
  if (existsSync(TRACK_FILE)) {
    try {
      const parsed = JSON.parse(readFileSync(TRACK_FILE, "utf8"));
      if (Array.isArray(parsed)) list = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      list = [];
    }
  }
  if (!list.includes(userId)) {
    list.push(userId);
    writeFileSync(TRACK_FILE, JSON.stringify(list, null, 2));
  }
}

test("PWA installability, SW privacy, real offline drafts, sync, recovery, and mobile layout", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  await page.setViewportSize({ width: 390, height: 844 });

  // 1. Verify manifest + PNG icons over HTTP
  const manifestRes = await request.get(`${BASE}/manifest.webmanifest`);
  expect(manifestRes.status()).toBe(200);
  const manifest = (await manifestRes.json()) as {
    display: string;
    start_url: string;
    scope: string;
    id: string;
    theme_color: string;
    background_color: string;
    icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
  };
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/");
  expect(manifest.scope).toBe("/");
  expect(manifest.id).toBe("/");
  expect(manifest.theme_color).toBe("#141517");
  expect(manifest.background_color).toBe("#FFFFFF");

  for (const icon of [
    "/pwa-192x192.png",
    "/pwa-512x512.png",
    "/pwa-maskable-512x512.png",
    "/apple-touch-icon.png",
  ]) {
    const r = await request.get(`${BASE}${icon}`);
    expect(r.status(), icon).toBe(200);
    expect(r.headers()["content-type"]).toContain("image/png");
  }

  // 2. Navigate & verify CDP installability + meta tags + Service Worker registration
  await page.goto(BASE, { waitUntil: "domcontentloaded" });

  // Dismiss auth popup check or sign in as fresh guest
  const guestBtn = page.getByRole("button", { name: /continue as guest/i });
  await guestBtn.waitFor({ state: "visible", timeout: 25_000 });

  const viewportContent = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(viewportContent).toContain("viewport-fit=cover");
  expect(await page.locator('meta[name="apple-mobile-web-app-capable"]').count()).toBeGreaterThan(
    0,
  );
  expect(await page.locator('link[rel="apple-touch-icon"]').count()).toBeGreaterThan(0);

  // Check Chromium CDP manifest & installability errors
  const cdp = await context.newCDPSession(page);
  const cdpManifest = await cdp.send("Page.getAppManifest");
  expect(cdpManifest.errors).toEqual([]);
  const installability = await cdp.send("Page.getInstallabilityErrors");
  console.log("CDP_INSTALLABILITY_ERRORS:", JSON.stringify(installability.installabilityErrors));
  // Playwright's default context is incognito-like; ignore only "in-incognito".
  const realInstallErrors = installability.installabilityErrors.filter(
    (e: { errorId?: string }) => e.errorId !== "in-incognito",
  );
  expect(realInstallErrors).toEqual([]);

  // Wait for Service Worker to register & activate (production build only)
  const swInfo = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const worker = reg.active ?? reg.waiting ?? reg.installing;
    if (worker && worker.state !== "activated") {
      await new Promise<void>((resolve) => {
        const check = () => {
          if (worker.state === "activated" || worker.state === "redundant") {
            worker.removeEventListener("statechange", check);
            resolve();
          }
        };
        worker.addEventListener("statechange", check);
        check();
      });
    }
    return {
      scope: reg.scope,
      activeState: reg.active?.state ?? null,
      scriptURL: reg.active?.scriptURL ?? null,
    };
  });
  console.log("SW_INFO:", JSON.stringify(swInfo));
  expect(swInfo.activeState).toBe("activated");
  expect(swInfo.scriptURL).toContain("/sw.js");

  // Sign in as isolated guest
  await guestBtn.click();
  await guestBtn.waitFor({ state: "hidden", timeout: 25_000 });

  // Extract guest user id from Supabase localStorage key for tracking & isolation checks
  const userId = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.includes("auth-token")) {
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || "{}") as {
            user?: { id?: string };
          };
          if (parsed?.user?.id) return parsed.user.id;
        } catch {
          // skip
        }
      }
    }
    return null;
  });
  expect(userId).toBeTruthy();
  trackCreatedUser(userId!);

  // Skip onboarding if visible
  const skipBtn = page.getByRole("button", { name: /skip/i }).first();
  if (await skipBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await skipBtn.click();
  }

  // Create two accounts (Cash ₹5,000 and HDFC Bank ₹10,000) so we can test expense/income/transfer offline
  await page.goto(`${BASE}/accounts`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);

  async function addAccount(name: string, typeValue: string, openingRupees: string) {
    await page
      .getByRole("button", { name: /add account/i })
      .first()
      .click();
    await page.locator("#acct-name").fill(name);
    await page.locator("#acct-type").selectOption(typeValue);
    await page.locator("#acct-opening").fill(openingRupees);
    await page
      .getByRole("button", { name: /create account|save account/i })
      .last()
      .click();
    await page.waitForTimeout(1000);
  }

  await addAccount("Cash", "cash", "5000");
  await addAccount("HDFC Bank", "savings_bank", "10000");
  await expect(page.getByRole("heading", { name: "Cash" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "HDFC Bank" })).toBeVisible();

  // Check mobile Profile + Install SpendItWise card + instructions dialog
  await page.goto(`${BASE}/profile`, { waitUntil: "domcontentloaded" });
  const installHeading = page.locator("main").getByText("Install SpendItWise");
  await installHeading.scrollIntoViewIfNeeded();
  await expect(installHeading).toBeVisible();
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/pwa_mobile_profile_install_light.png`,
    fullPage: false,
  });

  const installBtn = page
    .locator("main")
    .getByRole("button", { name: /how to install|install app/i });
  await installBtn.click();
  await expect(page.getByText("Android (Google Chrome)")).toBeVisible();
  await expect(page.getByText(/iPhone & iPad \(Safari\)/i)).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/pwa_mobile_install_dialog_light.png`,
    fullPage: false,
  });
  await page.getByRole("button", { name: /^done$/i }).click();

  // Visit Home and audit CacheStorage privacy BEFORE going offline
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("main").getByText(/available money/i)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/pwa_mobile_home_light.png`,
    fullPage: false,
  });

  const cachedUrls = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls: string[] = [];
    for (const n of names) {
      const c = await caches.open(n);
      const reqs = await c.keys();
      for (const r of reqs) urls.push(r.url);
    }
    return urls;
  });
  console.log("CACHED_URLS_COUNT:", cachedUrls.length);
  for (const u of cachedUrls) {
    const parsed = new URL(u);
    expect(parsed.origin).toBe(new URL(BASE).origin);
    expect(parsed.pathname).not.toMatch(/^\/(?:api|_server|auth|rest|functions|storage)(?:\/|$)/);
    expect(parsed.search).not.toMatch(/(?:code|token|access_token|refresh_token)=/i);
    // Only bare "/", static /offline.html fallback, or static assets/public icons may be cached — never SSR route HTML
    const isAllowedStatic =
      parsed.pathname === "/" ||
      parsed.pathname === "/offline.html" ||
      parsed.pathname.startsWith("/assets/") ||
      /\.(?:js|mjs|css|png|svg|ico|webp|woff2?|webmanifest)$/i.test(parsed.pathname);
    expect(isAllowedStatic, `Unexpected cached URL: ${u}`).toBe(true);
  }

  // Navigate to /add via mobile bottom nav "+" button (real standalone SPA navigation)
  await page
    .getByRole("link", { name: /add transaction/i })
    .last()
    .click();
  await page.waitForURL("**/add");
  await page.waitForTimeout(1000);

  // Inject an unrelated user's draft to verify strict account isolation
  await page.evaluate(() => {
    localStorage.setItem(
      "spenditwise_offline_drafts_other-user-999",
      JSON.stringify([
        {
          clientRequestId: "other-req-1",
          userId: "other-user-999",
          txType: "expense",
          amountPaise: 99900,
          occurredOn: "2026-12-30",
          title: "SECRET OTHER USER DRAFT",
          accountId: "fake",
          createdAt: "2026-12-30T09:00:00Z",
        },
      ]),
    );
  });

  // 3. GO OFFLINE in real Chromium!
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByText(/offline mode/i)).toBeVisible({ timeout: 5000 });

  // 3a. Expense draft (₹150 Food from Cash)
  await page.getByRole("button", { name: /Cash/i }).first().click();
  await page
    .getByRole("button", { name: /^Food$/i })
    .first()
    .click();
  for (const digit of ["1", "5", "0"]) {
    await page.getByRole("button", { name: digit, exact: true }).click();
  }
  await page.getByPlaceholder(/add a note/i).fill("Offline chai");
  await page.getByRole("button", { name: /save expense/i }).click();
  await expect(page.getByText(/saved offline/i).first()).toBeVisible({ timeout: 8000 });
  await expect(page.getByText(/1 draft/i)).toBeVisible({ timeout: 8000 });

  // Back to /add via mobile "+" button for Income draft (₹1,200 into Cash)
  await page.waitForURL(`${BASE}/`, { timeout: 8000 });
  await page
    .getByRole("link", { name: /add transaction/i })
    .last()
    .click();
  await page.waitForURL("**/add");
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /^income$/i }).click();
  await page.getByRole("button", { name: /Cash/i }).first().click();
  await page.locator("#inc-amount").fill("1200");
  await page.locator("#inc-note").fill("Offline freelance");
  await page.getByRole("button", { name: /save income/i }).click();
  await expect(page.getByText(/2 draft/i)).toBeVisible({ timeout: 8000 });

  // Back to /add via mobile "+" button for Transfer draft (HDFC Bank -> Cash ₹500)
  await page.waitForURL(`${BASE}/`, { timeout: 8000 });
  await page
    .getByRole("link", { name: /add transaction/i })
    .last()
    .click();
  await page.waitForURL("**/add");
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /^transfer$/i }).click();
  await page.locator("#xfer-amount").fill("500");
  const hdfcVal = await page
    .locator("#xfer-from option")
    .filter({ hasText: /HDFC Bank/i })
    .first()
    .getAttribute("value");
  const cashVal = await page
    .locator("#xfer-to option")
    .filter({ hasText: /Cash/i })
    .first()
    .getAttribute("value");
  expect(hdfcVal && cashVal).toBeTruthy();
  await page.locator("#xfer-from").selectOption(hdfcVal!);
  await page.locator("#xfer-to").selectOption(cashVal!);
  await page.locator("#xfer-note").fill("Offline ATM");
  await page.getByRole("button", { name: /save transfer/i }).click();
  await expect(page.getByText(/3 draft/i)).toBeVisible({ timeout: 8000 });

  // Verify other user's draft is NOT counted/visible
  const bannerText = await page.getByRole("status").innerText();
  expect(bannerText).toContain("3 draft");

  await page.waitForURL(`${BASE}/`, { timeout: 8000 });
  await expect(page.locator("main").getByText(/available money/i)).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(350);
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/pwa_mobile_offline_queued_light.png`,
    fullPage: false,
  });

  // Also inject a 4th invalid draft (pre-opening date 2020-01-01) to test failed-sync recovery
  await page.evaluate(
    ({ uid, acctId }) => {
      const key = `spenditwise_offline_drafts_${uid}`;
      const list = JSON.parse(localStorage.getItem(key) || "[]");
      list.push({
        clientRequestId: `bad-date-${Date.now()}`,
        userId: uid,
        txType: "expense",
        amountPaise: 10000,
        occurredOn: "2020-01-01",
        title: "Bad pre-opening draft",
        accountId: acctId,
        expenseCategoryId: list[0]?.expenseCategoryId ?? null,
        createdAt: new Date().toISOString(),
      });
      localStorage.setItem(key, JSON.stringify(list));
      window.dispatchEvent(new CustomEvent("spenditwise:offline-queue-change"));
    },
    { uid: userId!, acctId: cashVal! },
  );
  await expect(page.getByText(/4 draft/i)).toBeVisible({ timeout: 5000 });

  // Grab the first draft's clientRequestId before syncing so we can verify duplicate prevention
  const firstDraftMeta = await page.evaluate((uid) => {
    const list = JSON.parse(localStorage.getItem(`spenditwise_offline_drafts_${uid}`) || "[]");
    return list[0] ?? null;
  }, userId!);
  expect(firstDraftMeta?.clientRequestId).toBeTruthy();

  // 4. RECONNECT! Drafts 1-3 should sync atomically, draft 4 should pause with error
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText(/Synced 3 offline draft/i).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/1 draft/i).first()).toBeVisible({ timeout: 10_000 });

  // Open queued drafts details dialog -> confirm real error message + remove stuck draft
  await page
    .getByText(/1 draft/i)
    .first()
    .click();
  await expect(page.getByText("Bad pre-opening draft")).toBeVisible();
  const alertText = await page.getByRole("alert").innerText();
  expect(alertText).toMatch(/last sync issue:/i);
  expect(alertText).not.toContain("Could not sync draft.");
  await page.waitForTimeout(400);
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/pwa_mobile_queued_dialog_light.png`,
    fullPage: false,
  });
  await page.getByRole("button", { name: /remove draft bad pre-opening draft/i }).click();
  await expect(page.getByText(/discard unsynced draft\?/i)).toBeVisible({ timeout: 5000 });
  await page.getByRole("button", { name: /^discard draft$/i }).click();
  await expect(page.getByText(/queued offline drafts/i)).toBeHidden({ timeout: 5000 });

  // 5. Verify exact resulting balances on /accounts
  // Cash: 5000 - 150 + 1200 + 500 = ₹6,550 | HDFC Bank: 10000 - 500 = ₹9,500
  await page.goto(`${BASE}/accounts`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000);
  const accountsText = await page.locator("main").innerText();
  expect(accountsText).toContain("₹6,550");
  expect(accountsText).toContain("₹9,500");

  // 5b. Duplicate prevention: replay draft 1 with identical clientRequestId -> Cash MUST stay ₹6,550
  await page.evaluate(
    ({ uid, draft }) => {
      localStorage.setItem(`spenditwise_offline_drafts_${uid}`, JSON.stringify([draft]));
      window.dispatchEvent(new CustomEvent("spenditwise:offline-queue-change"));
    },
    { uid: userId!, draft: firstDraftMeta },
  );
  await page.getByRole("button", { name: /sync now/i }).click();
  await expect(page.getByText(/Synced 1 offline draft/i)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(800);
  const accountsAfterReplay = await page.locator("main").innerText();
  expect(accountsAfterReplay).toContain("₹6,550");
  expect(accountsAfterReplay).toContain("₹9,500");

  // 6. Verify 360px mobile overflow on /add
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`${BASE}/add`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("main").getByRole("button", { name: /^expense$/i })).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForTimeout(400);
  const overflow360 = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow360).toBe(false);
  await page.screenshot({
    path: `${ARTIFACTS_DIR}/pwa_mobile_360_add_light.png`,
    fullPage: false,
  });

  // 7. Logout privacy: queue a guest draft and sign out -> guest queue MUST be wiped
  await page.evaluate(
    ({ uid, acctId }) => {
      localStorage.setItem(
        `spenditwise_offline_drafts_${uid}`,
        JSON.stringify([
          {
            clientRequestId: `guest-logout-${Date.now()}`,
            userId: uid,
            txType: "expense",
            amountPaise: 5000,
            occurredOn: "2026-12-30",
            title: "Guest secret before logout",
            accountId: acctId,
            createdAt: new Date().toISOString(),
          },
        ]),
      );
    },
    { uid: userId!, acctId: cashVal! },
  );

  await page.goto(`${BASE}/profile`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /end guest session/i }).click();
  await page.getByRole("button", { name: /sign out & delete data/i }).click();
  await page.getByRole("button", { name: /continue as guest/i }).waitFor({ state: "visible" });

  const guestQueueAfterLogout = await page.evaluate(
    (uid) => localStorage.getItem(`spenditwise_offline_drafts_${uid}`),
    userId!,
  );
  expect(guestQueueAfterLogout).toBeNull();

  // Clean up unrelated test key
  await page.evaluate(() => localStorage.removeItem("spenditwise_offline_drafts_other-user-999"));

  expect(pageErrors).toEqual([]);
});
