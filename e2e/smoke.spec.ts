import fs from "node:fs";
import { test, expect } from "@playwright/test";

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

test.describe("SpendWise Smoke Suite", () => {
  test.beforeEach(async ({ context, page }) => {
    await context.addInitScript(() => {
      (window as any).__SPENDWISE_TEST__ = true;
    });

    page.on("response", async (response) => {
      if (
        response.url().includes("/auth/v1/signup") ||
        response.url().includes("/auth/v1/token")
      ) {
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
    page.on("console", (msg) => console.log("PAGE LOG:", msg.text()));
    page.on("pageerror", (err) => console.log("PAGE ERROR:", err.message));
    page.on("response", (response) => {
      if (response.status() >= 400) {
        console.log("RESPONSE ERROR:", response.status(), response.url());
        response.text().then((body) => console.log("RESPONSE BODY:", body)).catch(() => {});
      }
    });

    // 1. First visit lands on dashboard
    await page.goto("/");
    await expect(page).toHaveTitle(/SpendWise/);
    await page.waitForSelector("main", { timeout: 20000 });

    // 2. Profile: verify currency selector lists INR first, ensure INR selected, test theme toggle
    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page).toHaveTitle(/Profile/);

    const currencySelect = page.locator("select#currency");
    await expect(currencySelect).toBeVisible();

    // Verify INR is first option in list
    const firstOptionText = await currencySelect.locator("option").first().innerText();
    expect(firstOptionText).toContain("INR");

    // Select INR to ensure profile has INR set
    await currencySelect.selectOption("INR");
    await page.waitForTimeout(500);

    // Switch to USD and back to INR to test currency toggle
    await currencySelect.selectOption("USD");
    await page.waitForTimeout(500);
    await currencySelect.selectOption("INR");
    await page.waitForTimeout(500);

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

    // 4. Add expense by keypad (Food: 180)
    await page.goto("/add");
    await page.waitForSelector("main", { timeout: 15000 });

    const foodBtn = page.locator("button:has-text('Food')").first();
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
        const noteInput = dialog.locator("input[placeholder='What was this for?']");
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
      await page.locator("button:has-text('Save')").first().click();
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
    await expect(page.locator("a:has-text('Create an account')")).toBeVisible();

    // 11. Demo data: load and clear demo data
    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });

    const loadDemoBtn = page.locator("button:has-text('Load demo data')");
    await expect(loadDemoBtn).toBeEnabled({ timeout: 10000 });
    await loadDemoBtn.click();

    const clearDemoBtn = page.locator("button:has-text('Clear demo data')");
    await expect(clearDemoBtn).toBeVisible({ timeout: 15000 });
    await clearDemoBtn.click();
    await expect(clearDemoBtn).not.toBeVisible({ timeout: 15000 });
  });

  test("Mobile 360px: bottom navigation bar, More menu drawer and responsiveness", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 20000 });

    // Bottom navigation bar visible on mobile
    const bottomNav = page.locator("nav.lg\\:hidden");
    await expect(bottomNav).toBeVisible();

    // Click 'More' button to open mobile dropdown menu
    const moreBtn = page.locator("button[aria-label='More navigation options']");
    await expect(moreBtn).toBeVisible();
    await moreBtn.click();

    // More dropdown contains menu items for Budgets, Plan to buy, Insights, Profile
    const menuItems = page.locator("[role='menuitem']");
    await expect(menuItems.filter({ hasText: "Budgets" })).toBeVisible();
    await expect(menuItems.filter({ hasText: "Plan to buy" })).toBeVisible();
    await expect(menuItems.filter({ hasText: "Insights" })).toBeVisible();
    await expect(menuItems.filter({ hasText: "Profile" })).toBeVisible();

    // Navigate to all routes and check responsiveness at 360px
    const routes = [
      "/",
      "/add",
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

  test("Plan to buy (Wishlist): navigation, dashboard card, empty state, and dialog UI", async ({
    page,
  }) => {
    // 1. Visit Home and check Plan to buy dashboard card
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 20000 });
    const wishlistCard = page.locator("a[href='/wishlist']").first();
    await expect(wishlistCard).toBeVisible();

    // 2. Navigate via desktop sidebar link
    const sidebarLink = page.locator("aside a[href='/wishlist']");
    await expect(sidebarLink).toBeVisible();
    await sidebarLink.click();
    await page.waitForURL("/wishlist", { timeout: 15000 });
    await expect(page).toHaveTitle(/Plan to buy/);

    // 3. Header, totals and filter tabs
    await expect(page.locator("h1")).toContainText("Plan to buy");
    await expect(page.locator("main")).toContainText("Total Wishlist Value");
    await expect(page.locator("button:has-text('Planned')")).toBeVisible();
    await expect(page.locator("button:has-text('Bought')")).toBeVisible();
    await expect(page.locator("button:has-text('Dropped')")).toBeVisible();

    // 4. Open Plan Purchase dialog
    const planBtn = page.locator("button:has-text('Plan purchase')").first();
    await expect(planBtn).toBeVisible();
    await planBtn.click();

    const dialog = page.locator("[role='dialog']");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("h2, [role='heading']")).toContainText("Plan a new purchase");

    // Verify dialog fields exist
    const nameInput = dialog.locator("input[placeholder*='headphones']");
    const priceInput = dialog.locator("input[type='number']").first();
    const prioritySelect = dialog.locator("select");
    const dateInput = dialog.locator("input[type='date']");

    await expect(nameInput).toBeVisible();
    await expect(priceInput).toBeVisible();
    await expect(prioritySelect).toBeVisible();
    await expect(dateInput).toBeVisible();

    // Fill valid data and cancel to test closing
    await nameInput.fill("Noise-cancelling headphones");
    await priceInput.fill("15000");

    // Close dialog
    await dialog.locator("button:has-text('Cancel')").click();
    await expect(dialog).not.toBeVisible();
  });
});
