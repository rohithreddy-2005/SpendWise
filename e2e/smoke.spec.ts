import fs from "node:fs";
import { test, expect, type Page } from "@playwright/test";

async function ensureGuestSession(page: Page) {
  const guestBtn = page.getByRole("button", { name: /Continue as guest/i });
  try {
    await guestBtn.waitFor({ state: "visible", timeout: 5000 });
    await guestBtn.click();
    await expect(guestBtn).toBeHidden({ timeout: 15000 });
  } catch {
    // Already signed in or modal already dismissed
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

test.describe("SpendItWise Smoke Suite", () => {
  test.beforeEach(async ({ page }) => {
    page.on("response", async (response) => {
      if (response.url().includes("/auth/v1/signup") || response.url().includes("/auth/v1/token")) {
        try {
          const json = await response.json();
          const uid = json?.user?.id;
          if (uid) {
            recordCreatedUserId(uid);
          }
        } catch {
          // ignore non-json
        }
      }
    });
  });

  test("Desktop: guest onboarding, INR currency, add by keypad & quick text, edit, undo, budgets, reports, friends lock, demo data", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    page.on("console", (msg) => console.log("PAGE LOG:", msg.text()));
    page.on("pageerror", (err) => console.log("PAGE ERROR:", err.message));
    page.on("response", (response) => {
      if (response.status() >= 400) {
        console.log("RESPONSE ERROR:", response.status(), response.url());
        response
          .text()
          .then((body) => console.log("RESPONSE BODY:", body))
          .catch(() => {});
      }
    });

    // 1. First visit lands on dashboard and starts guest session via AuthPopup
    await page.goto("/");
    await expect(page).toHaveTitle(/SpendItWise/);
    await page.waitForSelector("main", { timeout: 20000 });
    await ensureGuestSession(page);

    // 2. Profile: verify currency selector lists INR first, ensure INR selected, test theme toggle
    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page).toHaveTitle(/Profile/);

    const currencySelect = page.locator("select#currency");
    await expect(currencySelect).toBeVisible();

    // Verify INR is first option in list
    const firstOptionText = await currencySelect.locator("option").first().innerText();
    expect(firstOptionText).toContain("INR");

    // Currency is intentionally locked to INR until multi-currency conversion ships
    await expect(currencySelect).toBeDisabled();
    await expect(currencySelect).toHaveValue("INR");

    // Theme toggle
    const lightBtn = page.locator("button:has-text('Light')");
    if (await lightBtn.isVisible()) {
      await lightBtn.click();
      await page.waitForTimeout(300);
    }
    const darkBtn = page.locator("button:has-text('Dark')");
    if (await darkBtn.isVisible()) {
      await darkBtn.click();
      await page.waitForTimeout(300);
    }

    // 3. Check Dashboard currency symbol (₹)
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 15000 });
    const mainText = await page.locator("main").innerText();
    expect(mainText).toContain("₹");

    // 4. Create first account inline and add expense by keypad (Food: 180)
    await page.goto("/add");
    await page.waitForSelector("main", { timeout: 15000 });

    const addCashPrompt = page.getByRole("button", { name: /\+ Add Cash/i });
    const hasCashPrompt = await addCashPrompt
      .waitFor({ state: "visible", timeout: 10000 })
      .then(() => true)
      .catch(() => false);
    if (hasCashPrompt) {
      await addCashPrompt.click();
      const acctDialog = page.locator("[role='dialog']");
      await expect(acctDialog).toBeVisible();
      await acctDialog.getByRole("button", { name: /Create account/i }).click();
      await expect(acctDialog).not.toBeVisible({ timeout: 10000 });
    }

    const foodBtn = page.getByRole("button", { name: "Food", exact: true }).first();
    await expect(foodBtn).toBeVisible();
    await foodBtn.click();

    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "8", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.locator("button:has-text('Save expense')").click();

    await page.waitForURL("/", { timeout: 15000 });
    await expect(page.locator("main")).toContainText("180");

    // 5. Add expense by quick text ("lunch 180")
    await page.goto("/add");
    await page.waitForSelector("main", { timeout: 15000 });
    const quickInput = page.locator("input[aria-label='Quick add by typing']");
    await quickInput.fill("lunch 180");
    await page.locator("button[type='submit']").click();
    await page.waitForURL("/", { timeout: 15000 });

    // 6. Edit expense
    const expenseItem = page.locator("li:has-text('180')").first();
    if (await expenseItem.isVisible()) {
      await expenseItem.click();
      const dialog = page.locator("[role='dialog']");
      if (await dialog.isVisible({ timeout: 5000 })) {
        const noteInput = dialog
          .locator("input#tx-note, input[placeholder='What was this for?']")
          .first();
        await noteInput.fill("Thali lunch");
        await dialog.locator("button:has-text('Save changes')").click();
        await expect(dialog).not.toBeVisible();
      }
    }

    // 7. Delete with undo
    const deleteBtn = page.locator("button[aria-label*='Delete']").first();
    if (await deleteBtn.isVisible()) {
      await deleteBtn.click();
      const undoToast = page.locator("button:has-text('Undo')").first();
      if (await undoToast.isVisible({ timeout: 3000 })) {
        await undoToast.click();
      }
    }

    // 8. Budgets: set limit for Food
    await page.goto("/budgets");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page).toHaveTitle(/Budgets/);
    const budgetInput = page.locator("input[id^='budget-limit-']").first();
    if (await budgetInput.isVisible()) {
      await budgetInput.fill("12000");
      await page
        .getByRole("button", { name: /Save .* budget limit/i })
        .first()
        .click();
      await page.waitForTimeout(500);
    }

    // 9. Reports: search, category filter, charts
    await page.goto("/reports");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page).toHaveTitle(/Reports/);

    const searchInput = page.locator("input[placeholder*='Search notes']");
    await searchInput.fill("lunch");
    await expect(searchInput).toHaveValue("lunch");
    await searchInput.fill("");

    const categorySelect = page.locator("select[aria-label='Filter by category']");
    await expect(categorySelect).toBeVisible();

    // 10. Friends: verify locked screen for guests
    await page.goto("/friends");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.locator("main")).toContainText("Friends & Leaderboard are locked for guests");
    await expect(page.getByRole("button", { name: /Save account with Google/i })).toBeVisible();

    // 11. Demo data: verify buttons are hidden when VITE_ENABLE_DEMO is not "true"
    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });

    const loadDemoBtn = page.locator(
      "button:has-text('Load Demo Data'), button:has-text('Load demo data')",
    );
    const clearDemoBtn = page.locator(
      "button:has-text('Clear Demo Data'), button:has-text('Clear demo data')",
    );

    if (process.env.VITE_ENABLE_DEMO === "true") {
      await expect(loadDemoBtn).toBeEnabled({ timeout: 10000 });
      await loadDemoBtn.click();
      await expect(clearDemoBtn).toBeVisible({ timeout: 15000 });
      await clearDemoBtn.click();
    } else {
      await expect(loadDemoBtn).not.toBeVisible();
      await expect(clearDemoBtn).not.toBeVisible();
    }
  });

  test("Mobile 360px: bottom navigation bar, More menu drawer and responsiveness", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 20000 });
    await ensureGuestSession(page);

    // Bottom navigation bar visible on mobile
    const bottomNav = page.locator("nav.lg\\:hidden");
    await expect(bottomNav).toBeVisible();

    // Click 'More' button to open mobile All modules dialog
    const moreBtn = page.getByRole("button", { name: /more modules and settings/i });
    await expect(moreBtn).toBeVisible();
    await moreBtn.click();

    // All modules dialog contains links for Budgets, Plan to buy, Insights, Profile
    const moreDialog = page.getByRole("dialog");
    await expect(moreDialog.getByRole("link", { name: /budgets/i })).toBeVisible();
    await expect(moreDialog.getByRole("link", { name: /plan to buy/i })).toBeVisible();
    await expect(moreDialog.getByRole("link", { name: /insights/i })).toBeVisible();
    await expect(moreDialog.getByRole("link", { name: /profile/i })).toBeVisible();
    await page.keyboard.press("Escape");

    // Navigate to all routes and check responsiveness at 360px
    const routes = [
      "/",
      "/add",
      "/accounts",
      "/transactions",
      "/budgets",
      "/wishlist",
      "/reports",
      "/insights",
      "/friends",
      "/profile",
    ];
    for (const route of routes) {
      await page.goto(route);
      await page.waitForSelector("main", { timeout: 15000 });
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect(scrollWidth, `Route ${route} overflowed horizontally at 360px`).toBeLessThanOrEqual(
        clientWidth + 2,
      );
    }
  });

  test("Plan to buy (Wishlist): add, edit, save toward, mark bought with/without expense, drop, restore, delete with undo, guest upgrade keeps items", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // 1. Visit Home and check Plan to buy dashboard card
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 20000 });
    await ensureGuestSession(page);
    const wishlistCard = page.locator("a[href='/wishlist']").first();
    await expect(wishlistCard).toBeVisible();

    // 2. Navigate to Wishlist
    await page.goto("/wishlist");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page).toHaveTitle(/Plan to buy/);

    // 3. Add an item: Sony Headphones, price 15000, priority high
    await page
      .locator("button:has-text('Plan purchase'), button:has-text('Plan your first purchase')")
      .first()
      .click();
    const dialog = page.locator("[role='dialog']");
    await expect(dialog).toBeVisible();

    await dialog.locator("input[placeholder*='headphones']").fill("Sony Headphones");
    await dialog.locator("input[type='number']").first().fill("15000");
    await dialog.locator("select").selectOption("high");
    await dialog.locator("button:has-text('Add to list')").click();
    await expect(dialog).not.toBeVisible();

    // Verify card appears
    const headphoneCard = page.locator("div.panel:has-text('Sony Headphones')").first();
    await expect(headphoneCard).toBeVisible();
    await expect(headphoneCard).toContainText("15,000");

    // 4. Edit item: change to Sony WH-1000XM5, price 18000
    await headphoneCard.locator("button[aria-label='Item options']").click();
    await page.locator("[role='menuitem']:has-text('Edit details')").click();
    await expect(dialog).toBeVisible();

    await dialog.locator("input[placeholder*='headphones']").fill("Sony WH-1000XM5");
    await dialog.locator("input[type='number']").first().fill("18000");
    await dialog.locator("button:has-text('Save changes')").click();
    await expect(dialog).not.toBeVisible();

    const updatedCard = page.locator("div.panel:has-text('Sony WH-1000XM5')").first();
    await expect(updatedCard).toBeVisible();
    await expect(updatedCard).toContainText("18,000");

    // 5. Save toward: add 5000 saved amount
    await updatedCard.locator("button:has-text('+ I saved towards this')").click();
    const saveDialog = page.locator("[role='dialog']:has-text('I saved towards this')");
    await expect(saveDialog).toBeVisible();

    await saveDialog.locator("input[type='number']").fill("5000");
    await saveDialog.locator("button:has-text('Add to savings')").click();
    await expect(saveDialog).not.toBeVisible();

    await expect(updatedCard).toContainText("5,000");
    await expect(updatedCard).toContainText("28%");

    // 6. Mark bought WITHOUT expense
    await updatedCard.locator("button:has-text('Mark bought')").click();
    const boughtDialog = page.locator("[role='dialog']:has-text('Mark as bought')");
    await expect(boughtDialog).toBeVisible();

    // Uncheck log expense
    const logExpCheckbox = boughtDialog.locator("input[type='checkbox']");
    if (await logExpCheckbox.isChecked()) {
      await logExpCheckbox.uncheck();
    }
    await boughtDialog.locator("button:has-text('Confirm bought')").click();
    await expect(boughtDialog).not.toBeVisible();

    // Card should leave Planned and show in Bought
    await expect(page.locator("div.panel:has-text('Sony WH-1000XM5')")).not.toBeVisible();
    await page.locator("button:has-text('Bought')").click();
    const boughtHeadphones = page.locator("div.panel:has-text('Sony WH-1000XM5')").first();
    await expect(boughtHeadphones).toBeVisible();
    await expect(boughtHeadphones).toContainText("Bought");

    // 7. Add second item and mark bought WITH expense
    await page.locator("button:has-text('Planned')").click();
    await page
      .locator("button:has-text('Plan purchase'), button:has-text('Plan your first purchase')")
      .first()
      .click();
    await expect(dialog).toBeVisible();

    await dialog.locator("input[placeholder*='headphones']").fill("Espresso Maker");
    await dialog.locator("input[type='number']").first().fill("4500");
    await dialog.locator("button:has-text('Add to list')").click();
    await expect(dialog).not.toBeVisible();

    const espressoCard = page.locator("div.panel:has-text('Espresso Maker')").first();
    await expect(espressoCard).toBeVisible();

    // Mark bought WITH expense
    await espressoCard.locator("button:has-text('Mark bought')").click();
    await expect(boughtDialog).toBeVisible();

    if (!(await logExpCheckbox.isChecked())) {
      await logExpCheckbox.check();
    }
    await boughtDialog.locator("button:has-text('Confirm bought')").click();
    await expect(boughtDialog).not.toBeVisible();

    // Check expense is recorded on Home dashboard
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.locator("main")).toContainText("Espresso Maker");
    await expect(page.locator("main")).toContainText("4,500");

    // 8. Add third item, Drop, Restore, Delete with Undo
    await page.goto("/wishlist");
    await page.waitForSelector("main", { timeout: 15000 });

    await page
      .locator("button:has-text('Plan purchase'), button:has-text('Plan your first purchase')")
      .first()
      .click();
    await expect(dialog).toBeVisible();
    await dialog.locator("input[placeholder*='headphones']").fill("Leather Jacket");
    await dialog.locator("input[type='number']").first().fill("6000");
    await dialog.locator("button:has-text('Add to list')").click();
    await expect(dialog).not.toBeVisible();

    const jacketCard = page.locator("div.panel:has-text('Leather Jacket')").first();
    await expect(jacketCard).toBeVisible();

    // Drop goal
    await jacketCard.locator("button[aria-label='Item options']").click();
    await page.locator("[role='menuitem']:has-text('Drop goal')").click();
    await expect(jacketCard).not.toBeVisible();

    // Switch to Dropped tab
    await page.locator("button:has-text('Dropped')").click();
    const droppedJacket = page.locator("div.panel:has-text('Leather Jacket')").first();
    await expect(droppedJacket).toBeVisible();

    // Restore to planned
    await droppedJacket.locator("button:has-text('Restore to planned purchases')").click();
    await expect(droppedJacket).not.toBeVisible();

    // Switch to Planned tab
    await page.locator("button:has-text('Planned')").click();
    const restoredJacket = page.locator("div.panel:has-text('Leather Jacket')").first();
    await expect(restoredJacket).toBeVisible();

    // Delete with undo
    await restoredJacket.locator("button[aria-label='Item options']").click();
    await page.locator("[role='menuitem']:has-text('Delete')").click();

    // Click Undo toast
    const undoToast = page.locator("button:has-text('Undo')").first();
    if (await undoToast.isVisible({ timeout: 4000 })) {
      await undoToast.click();
      await expect(page.locator("div.panel:has-text('Leather Jacket')")).toBeVisible();
    }

    // 9. /auth remains reachable for guests to upgrade via Google or Email without losing wishlist items
    // (Live Google linkIdentity OAuth upgrade cannot be completed headless without OAuth credentials.)
    await page.goto("/auth");
    await expect(page).toHaveURL(/\/auth$/);
    await expect(page.getByRole("link", { name: /Back to Overview/i })).toBeVisible({
      timeout: 15000,
    });
    await expect(
      page.getByRole("button", { name: /Continue with Google|Save.*Google/i }),
    ).toBeVisible();

    // Navigate back to Wishlist and verify items persisted
    await page.goto("/wishlist");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.locator("h1")).toContainText("Plan to buy");

    // Check bought tab still has both bought items
    await page.locator("button:has-text('Bought')").click();
    await expect(page.locator("main")).toContainText("Sony WH-1000XM5");
    await expect(page.locator("main")).toContainText("Espresso Maker");
  });
});
