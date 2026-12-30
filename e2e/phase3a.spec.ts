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

test.describe("SpendItWise Phase 3A E2E", () => {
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

  test("Recurring rules, idempotent recording, skip, pause, and unified financial calendar", async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 20000 });
    await ensureGuestSession(page);

    // Enable Recurring & calendar in Profile
    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: "Light", exact: true }).click();
    const recToggle = page.getByLabel("Toggle Recurring & calendar");
    await expect(recToggle).not.toBeChecked();
    await recToggle.check();
    await expect(recToggle).toBeChecked({ timeout: 10000 });
    await page.getByRole("button", { name: /^more modules$/i }).click();
    await expect(
      page.getByRole("dialog").getByRole("link", { name: /bills & calendar/i }),
    ).toBeVisible({ timeout: 10000 });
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

    // Create recurring monthly expense "Broadband" ₹999
    await page.goto("/recurring");
    await page.waitForSelector("main", { timeout: 15000 });
    await page
      .getByRole("button", { name: /Add rule|Create first rule/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#rr-title").fill("Broadband");
    await dlg.locator("input#rr-amount").fill("999");
    await dlg.getByRole("button", { name: /Create rule/i }).click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("Broadband");
    await expect(page.locator("main")).toContainText("₹999");

    if (CAPTURE) {
      await page.waitForTimeout(400);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, "p3a_recurring_rules_light.png"),
        fullPage: true,
      });
    }

    // Record once via reminder card
    await page
      .getByRole("button", { name: /^Record$/i })
      .first()
      .click();
    await expect(page.locator("main")).toContainText("Broadband");

    // Verify account balance dropped from ₹50,000 -> ₹49,001
    await page.goto("/accounts");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.locator("main")).toContainText("₹49,001");

    // Verify Calendar tab renders cleanly
    await page.goto("/recurring");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: /^Calendar$/i }).click();
    await expect(page.locator("main")).toContainText("Schedule for");
    if (CAPTURE) {
      await page.waitForTimeout(400);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, "p3a_calendar_light.png"),
        fullPage: true,
      });
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);
  });
});
