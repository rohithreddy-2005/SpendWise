import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const BASE = process.env["AUDIT_BASE_URL"] ?? "http://localhost:4173";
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

async function setTheme(page: Page, mode: "light" | "dark") {
  await page.evaluate((m) => {
    localStorage.setItem("spenditwise_theme", m);
    localStorage.setItem("spendwise-theme", m);
    document.documentElement.classList.toggle("dark", m === "dark");
  }, mode);
  await page.waitForTimeout(180);
}

async function checkNoOverflow(page: Page, route: string, width: number, mode: string) {
  const res = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  if (res.scrollW > res.innerW + 1) {
    return `${route} @ ${width}px (${mode}): scrollWidth=${res.scrollW} > innerWidth=${res.innerW}`;
  }
  return null;
}

test("Full redesigned app multi-viewport Light/Dark audit & screenshots", async ({ page }) => {
  test.setTimeout(180_000);
  const pageErrors: string[] = [];
  const externalFontHits: string[] = [];
  const overflows: string[] = [];

  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("request", (req) => {
    const u = req.url();
    if (u.includes("fonts.googleapis.com") || u.includes("fonts.gstatic.com")) {
      externalFontHits.push(u);
    }
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  const guestBtn = page.getByRole("button", { name: /continue as guest/i });
  await guestBtn.waitFor({ state: "visible", timeout: 25_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${ARTIFACTS_DIR}/live_auth_popup_light_1440.png` });

  // Verify self-hosted Inter loaded & zero external Google Fonts
  const loadedFonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family);
  });
  console.log("LOADED_FONTS:", JSON.stringify(loadedFonts));
  expect(loadedFonts.some((f) => f.toLowerCase().includes("inter"))).toBe(true);
  expect(externalFontHits).toEqual([]);

  // Sign in as isolated guest
  await guestBtn.click();
  await guestBtn.waitFor({ state: "hidden", timeout: 25_000 });

  const userId = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.includes("auth-token")) {
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || "{}") as { user?: { id?: string } };
          if (parsed?.user?.id) return parsed.user.id;
        } catch {
          // ignore
        }
      }
    }
    return null;
  });
  expect(userId).toBeTruthy();
  trackCreatedUser(userId!);

  // Seed realistic data for visual verification
  await page.goto(`${BASE}/accounts`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("main")).toBeVisible({ timeout: 30_000 });

  async function addAccount(name: string, typeValue: string, opening: string) {
    await page
      .getByRole("button", { name: /add account/i })
      .first()
      .click();
    await page.locator("#acct-name").fill(name);
    await page.locator("#acct-type").selectOption(typeValue);
    await page.locator("#acct-opening").fill(opening);
    await page
      .getByRole("button", { name: /create account|save account/i })
      .last()
      .click();
    await page.waitForTimeout(900);
  }

  await addAccount("HDFC Savings", "savings_bank", "50000");
  await addAccount("Cash Wallet", "cash", "4500");

  // Add income + expense via /add so dashboard & reports show real charts/rows
  await page.goto(`${BASE}/add`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /^income$/i }).click();
  await page.locator("#inc-amount").fill("30000");
  await page.locator("#inc-note").fill("Monthly salary");
  await page.getByRole("button", { name: /save income/i }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });

  await page.goto(`${BASE}/add`, { waitUntil: "domcontentloaded" });
  await page
    .getByRole("button", { name: /^Food$/i })
    .first()
    .click();
  for (const d of ["1", "2", "0", "0"]) {
    await page.getByRole("button", { name: d, exact: true }).click();
  }
  await page.getByPlaceholder(/add a note/i).fill("Groceries");
  await page.getByRole("button", { name: /save expense/i }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });

  await page.goto(`${BASE}/add`, { waitUntil: "domcontentloaded" });
  await page
    .getByRole("button", { name: /^Transport$/i })
    .first()
    .click();
  for (const d of ["3", "8", "0"]) {
    await page.getByRole("button", { name: d, exact: true }).click();
  }
  await page.getByPlaceholder(/add a note/i).fill("Cab ride");
  await page.getByRole("button", { name: /save expense/i }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 15_000 });

  // Add a credit card so /cards & dark upcoming card show rich real UI
  await page.goto(`${BASE}/cards`, { waitUntil: "domcontentloaded" });
  await page
    .getByRole("button", { name: /add card/i })
    .first()
    .click();
  let dlg = page.locator("[role='dialog']");
  await dlg.locator("input#cc-name").fill("Millennia Card");
  await dlg.locator("input#cc-issuer").fill("HDFC Bank");
  await dlg.locator("input#cc-limit").fill("150000");
  await dlg.locator("input#cc-stmt-day").fill("15");
  await dlg.locator("select#cc-due-mode").selectOption("offset_days");
  await dlg.locator("input#cc-due-offset").fill("20");
  await dlg
    .getByRole("button", { name: /Save|Create|Add card/i })
    .last()
    .click();
  await expect(dlg).not.toBeVisible({ timeout: 10_000 });

  await page
    .getByRole("button", { name: /^Purchase$/i })
    .first()
    .click();
  dlg = page.locator("[role='dialog']");
  await dlg.locator("input#ca-amount").fill("8450");
  await dlg.locator("input#ca-title").fill("Laptop Stand");
  await dlg.locator("button[type='submit']").click();
  await expect(dlg).not.toBeVisible({ timeout: 10_000 });

  // Desktop & Tablet & Mobile screenshot captures + full 8-width overflow matrix
  const routes = ["/", "/transactions", "/add", "/accounts", "/cards", "/reports", "/profile"];
  const widths = [320, 360, 390, 430, 768, 1024, 1440, 1920];

  for (const route of routes) {
    await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded" });
    await expect(page.locator("main")).toBeVisible({ timeout: 25_000 });
    await page.waitForTimeout(450);

    for (const w of widths) {
      await page.setViewportSize({ width: w, height: w >= 1024 ? 900 : 844 });
      await setTheme(page, "light");
      const errL = await checkNoOverflow(page, route, w, "light");
      if (errL) overflows.push(errL);

      // Capture curated screenshots
      if (route === "/" && [320, 360, 390, 768, 1024, 1440, 1920].includes(w)) {
        const tag = w >= 1024 ? "desktop" : w === 768 ? "tablet" : "mobile";
        await page.screenshot({ path: `${ARTIFACTS_DIR}/live_${tag}_home_light_${w}.png` });
      }
      if (w === 1440 && ["/transactions", "/accounts", "/cards", "/reports"].includes(route)) {
        const name = route.slice(1);
        await page.screenshot({ path: `${ARTIFACTS_DIR}/live_desktop_${name}_light_1440.png` });
      }
      if (w === 390 && ["/add", "/accounts", "/reports", "/profile"].includes(route)) {
        const name = route.slice(1);
        await page.screenshot({ path: `${ARTIFACTS_DIR}/live_mobile_${name}_light_390.png` });
      }
    }

    // Dark mode captures & overflow check on key viewports
    for (const w of [360, 390, 1440]) {
      await page.setViewportSize({ width: w, height: w >= 1024 ? 900 : 844 });
      await setTheme(page, "dark");
      const errD = await checkNoOverflow(page, route, w, "dark");
      if (errD) overflows.push(errD);

      if (route === "/" && (w === 390 || w === 1440)) {
        await page.screenshot({
          path: `${ARTIFACTS_DIR}/live_${w === 1440 ? "desktop" : "mobile"}_home_dark_${w}.png`,
        });
      }
      if (w === 390 && ["/transactions", "/add", "/cards", "/profile"].includes(route)) {
        await page.screenshot({
          path: `${ARTIFACTS_DIR}/live_mobile_${route.slice(1)}_dark_390.png`,
        });
      }
    }
  }

  // Also test More bottom sheet on mobile 390px
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, "light");
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("main", { timeout: 15_000 });
  await page.getByRole("button", { name: /more modules and settings/i }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${ARTIFACTS_DIR}/live_mobile_more_sheet_light_390.png` });

  console.log("OVERFLOWS:", JSON.stringify(overflows));
  expect(overflows).toEqual([]);
  expect(pageErrors).toEqual([]);
});
