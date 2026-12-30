import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const ARTIFACT_DIR =
  "C:/Users/andem/.gemini/antigravity/brain/cd78deb0-4945-43c5-9ec4-5ad46a601158";
const CAPTURE = process.env["CAPTURE_P3_SCREENSHOTS"] === "1";

async function ensureGuestSession(page: Page) {
  const guestBtn = page.getByRole("button", { name: /Continue as guest/i });
  try {
    await guestBtn.waitFor({ state: "visible", timeout: 5000 });
    await guestBtn.click();
    await expect(guestBtn).toBeHidden({ timeout: 15000 });
  } catch {
    // Already signed in
  }
}

function recordCreatedUserId(id: string) {
  const p = "scratch/.playwright_created_users.json";
  fs.mkdirSync("scratch", { recursive: true });
  let list: string[] = [];
  if (fs.existsSync(p)) {
    try {
      list = JSON.parse(fs.readFileSync(p, "utf-8"));
    } catch {
      list = [];
    }
  }
  if (!list.includes(id)) {
    list.push(id);
    fs.writeFileSync(p, JSON.stringify(list, null, 2));
  }
}

test.describe("SpendItWise Phase 3B–3E E2E", () => {
  test.beforeEach(async ({ page }) => {
    page.on("response", async (response) => {
      if (response.url().includes("/auth/v1/signup") || response.url().includes("/auth/v1/token")) {
        try {
          const json = await response.json();
          if (json?.user?.id) recordCreatedUserId(json.user.id);
        } catch {
          // ignore
        }
      }
    });
  });

  test("Investments, Complete Net Worth, CSV import preview, Financial Simulator, and PWA manifest", async ({
    page,
    request,
  }) => {
    test.setTimeout(120000);
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(String(e)));

    // Phase 3E manifest check
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.ok()).toBe(true);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe("SpendItWise");

    await page.goto("/");
    await page.waitForSelector("main", { timeout: 20000 });
    await ensureGuestSession(page);

    // Enable Investments module in Profile
    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: "Light", exact: true }).click();
    const invToggle = page.getByLabel("Toggle Investments & net worth");
    await expect(invToggle).not.toBeChecked();
    await invToggle.check();
    await expect(invToggle).toBeChecked({ timeout: 10000 });
    await page.getByRole("button", { name: /^more modules$/i }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: /investments/i })).toBeVisible({
      timeout: 10000,
    });
    await page.keyboard.press("Escape");

    // Create HDFC Bank ₹50,000
    await page.goto("/accounts");
    await page.waitForSelector("main", { timeout: 15000 });
    await page
      .getByRole("button", { name: /Add account|Create account/i })
      .first()
      .click();
    let dlg = page.locator("[role='dialog']");
    await dlg.locator("input#acct-name").fill("HDFC Bank");
    await dlg.locator("input#acct-opening").fill("50000");
    await dlg.getByRole("button", { name: /Create account/i }).click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });

    // Phase 3B: Buy 100 units NIFTYBEES @ ₹100 (₹10,000) from HDFC Bank
    await page.goto("/investments");
    await page.waitForSelector("main", { timeout: 15000 });
    await page
      .getByRole("button", { name: /Add holding|Add first holding/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#inv-sym").fill("NIFTYBEES");
    await dlg.locator("input#inv-name").fill("Nippon Nifty 50 ETF");
    await dlg.locator("input#inv-qty").fill("100");
    await dlg.locator("input#inv-cost").fill("10000");
    await dlg.locator("input#inv-price").fill("100");
    await dlg.locator("select#inv-cash").selectOption({ label: "HDFC Bank" });
    await dlg.getByRole("button", { name: /Save holding/i }).click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("NIFTYBEES");
    await expect(page.locator("main")).toContainText("₹50,000");

    // Manual valuation update to ₹120 -> Complete Net Worth ₹52,000
    await page
      .getByRole("button", { name: /Update price/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#ia-price").fill("120");
    await dlg.getByRole("button", { name: /^Confirm$/i }).click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("₹12,000");
    await expect(page.locator("main")).toContainText("₹52,000");
    if (CAPTURE) {
      await page.waitForTimeout(400);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, "p3b_investments_light.png"),
        fullPage: true,
      });
    }

    // Dashboard shows Complete Net Worth ₹52,000
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.locator("main")).toContainText("Complete net worth");
    await expect(page.locator("main")).toContainText("₹52,000");

    // Phase 3C: CSV Bank Statement Import preview & import
    await page.goto("/import");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.locator("input#csv-file-input").setInputFiles({
      name: "statement.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Date,Narration,Debit,Credit\n30/12/2026,Bookstore,500,\n30/12/2026,Cashback Credit,,250\n",
      ),
    });
    await expect(page.locator("main")).toContainText("Bookstore");
    await expect(page.locator("main")).toContainText("2 ready to import");
    if (CAPTURE) {
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, "p3c_csv_import_light.png"),
        fullPage: true,
      });
    }
    await page.getByRole("button", { name: /Import 2 row/i }).click();
    await expect(page.locator("main")).toContainText("Imported 2 transaction(s)", {
      timeout: 15000,
    });

    // Phase 3D: Financial Simulator
    await page.goto("/simulator");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.locator("main")).toContainText("Interest saved");
    if (CAPTURE) {
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, "p3d_simulator_light.png"),
        fullPage: true,
      });
    }
    await page.getByRole("button", { name: /Savings & goals/i }).click();
    await expect(page.locator("main")).toContainText("Estimated balance");

    // Responsive check at 360px
    await page.setViewportSize({ width: 360, height: 740 });
    for (const r of ["/investments", "/import", "/simulator"]) {
      await page.goto(r);
      await page.waitForSelector("main", { timeout: 15000 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow, `Overflow on ${r}@360px`).toBe(false);
    }

    expect(pageErrors).toEqual([]);
  });
});
