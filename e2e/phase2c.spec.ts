import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";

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

test.describe("SpendItWise Phase 2C E2E", () => {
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

  test("Pastel Light/Dark themes, brand rename, onboarding modules, and refund-adjusted Reports", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 20000 });
    await ensureGuestSession(page);

    // 1. Official brand name & theme colors (slim dark desktop rail + rounded workspace)
    await expect(page).toHaveTitle(/SpendItWise/);
    await expect(page.getByRole("link", { name: /SpendItWise/i }).first()).toBeVisible();

    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: "Light", exact: true }).click();
    await expect
      .poll(async () =>
        page.evaluate(() =>
          getComputedStyle(document.documentElement)
            .getPropertyValue("--background")
            .trim()
            .toLowerCase(),
        ),
      )
      .toMatch(/^#fff(fff)?$/);

    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await expect
      .poll(async () =>
        page.evaluate(() =>
          getComputedStyle(document.documentElement)
            .getPropertyValue("--background")
            .trim()
            .toLowerCase(),
        ),
      )
      .toBe("#16181c");

    // 2. Onboarding personalization from Profile & toggleable modules (zero permanent locks)
    const personalizeBtn = page.getByRole("button", { name: /Personalize setup|Re-run setup/i });
    await expect(personalizeBtn).toBeVisible({ timeout: 10000 });
    await personalizeBtn.click();

    const dlg = page.locator("[role='dialog']");
    await expect(dlg).toContainText("Personalize SpendItWise");
    await dlg.getByRole("button", { name: /Stick to monthly budgets/i }).click();
    await dlg.getByRole("button", { name: /Working professional/i }).click();
    await dlg.getByRole("button", { name: /Next: Modules/i }).click();
    await expect(dlg.getByLabel("Show Friends & leaderboard")).not.toBeChecked();
    await dlg.getByRole("button", { name: /Save workspace/i }).click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });

    // Friends hidden from sidebar nav, yet directly reachable
    await expect(page.locator("aside nav").getByText("Friends")).toHaveCount(0);
    await page.goto("/friends");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.locator("main")).toContainText("Friends & Leaderboard");

    // Re-enable Friends in Profile
    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });
    const friendsToggle = page.getByRole("switch", { name: "Toggle Friends & leaderboard" });
    await expect(friendsToggle).not.toBeChecked();
    await friendsToggle.click();
    await expect(friendsToggle).toBeChecked({ timeout: 10000 });

    // 3. Refund-adjusted Reports & Ledger CSV
    await page.goto("/accounts");
    await page.waitForSelector("main", { timeout: 15000 });
    await page
      .getByRole("button", { name: /Add account|Create account/i })
      .first()
      .click();
    let acctDlg = page.locator("[role='dialog']");
    await acctDlg.locator("input#acct-name").fill("Bank");
    await acctDlg.locator("input#acct-opening").fill("5000");
    await acctDlg.getByRole("button", { name: /Create account/i }).click();
    await expect(acctDlg).not.toBeVisible({ timeout: 10000 });

    await page.goto("/add");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: "Food", exact: true }).first().click();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.locator("input[placeholder='Add a note (optional)']").fill("Dinner");
    await page.getByRole("button", { name: /Save expense/i }).click();
    await page.waitForURL("/", { timeout: 15000 });

    await page.goto("/transactions");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("row", { name: /Dinner/i }).click();
    acctDlg = page.locator("[role='dialog']");
    await acctDlg.getByRole("button", { name: /Record refund/i }).click();
    await acctDlg.locator("input#tx-amount").fill("200");
    await acctDlg.getByRole("button", { name: /Save refund/i }).click();
    await expect(acctDlg).not.toBeVisible({ timeout: 10000 });

    await page.goto("/reports");
    await page.waitForSelector("main", { timeout: 15000 });
    const main = page.locator("main");
    await expect(main).toContainText("₹300", { timeout: 15000 });
    await expect(main).toContainText("Refunds ₹200", { timeout: 15000 });
    await expect(page.getByRole("button", { name: "Ledger CSV", exact: true })).toBeEnabled();

    // 4. Verify redundant floating Quick Add pill is gone on mobile 360px
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.getByRole("link", { name: "Add an expense" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Add transaction" })).toBeVisible();
  });
});
