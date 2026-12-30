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

test.describe("SpendItWise Unified Ledger E2E", () => {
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

  test("Accounts, income, expenses, transfer, refund, and dashboard match exact INR math", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 20000 });
    await ensureGuestSession(page);

    // 1. Create HDFC Bank (₹10,000) and Cash Wallet (₹1,000)
    await page.goto("/accounts");
    await page.waitForSelector("main", { timeout: 15000 });

    await page
      .getByRole("button", { name: /Add account|Create account/i })
      .first()
      .click();
    let dialog = page.locator("[role='dialog']");
    await dialog.locator("input#acct-name").fill("HDFC Bank");
    await dialog.locator("select#acct-type").selectOption("savings_bank");
    await dialog.locator("input#acct-opening").fill("10000");
    await dialog.getByRole("button", { name: /Create account/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 10000 });

    await page.getByRole("button", { name: /Add account/i }).click();
    dialog = page.locator("[role='dialog']");
    await dialog.locator("input#acct-name").fill("Cash Wallet");
    await dialog.locator("select#acct-type").selectOption("cash");
    await dialog.locator("input#acct-opening").fill("1000");
    await dialog.getByRole("button", { name: /Create account/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 10000 });

    await expect(page.locator("main")).toContainText("₹11,000");

    // 2. Record income ₹30,000 into HDFC Bank
    await page.goto("/add");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: /^Income$/i }).click();
    await page.getByRole("button", { name: /HDFC Bank/i }).click();
    await page.locator("input#inc-amount").fill("30000");
    await page.locator("input#inc-note").fill("December Salary");
    await page.getByRole("button", { name: /Save income/i }).click();
    await page.waitForURL("/", { timeout: 15000 });

    // 3. Record expense ₹500 from HDFC Bank
    await page.goto("/add");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: /HDFC Bank/i }).click();
    await page.getByRole("button", { name: "Food", exact: true }).first().click();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.locator("input[placeholder='Add a note (optional)']").fill("Groceries");
    await page.getByRole("button", { name: /Save expense/i }).click();
    await page.waitForURL("/", { timeout: 15000 });

    // 4. Transfer ₹2,000 HDFC Bank -> Cash Wallet
    await page.goto("/add");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: /^Transfer$/i }).click();
    await page.locator("input#xfer-amount").fill("2000");
    const fromSelect = page.locator("select#xfer-from");
    const hdfcVal = await fromSelect
      .locator("option", { hasText: "HDFC Bank" })
      .getAttribute("value");
    const cashVal = await fromSelect
      .locator("option", { hasText: "Cash Wallet" })
      .getAttribute("value");
    await fromSelect.selectOption(hdfcVal!);
    await page.locator("select#xfer-to").selectOption(cashVal!);
    await page.locator("input#xfer-note").fill("ATM withdrawal");
    await page.getByRole("button", { name: /Save transfer/i }).click();
    await page.waitForURL("/", { timeout: 15000 });

    // 5. Record expense ₹200 from Cash Wallet
    await page.goto("/add");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: /Cash Wallet/i }).click();
    await page.getByRole("button", { name: "Food", exact: true }).first().click();
    await page.getByRole("button", { name: "2", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.getByRole("button", { name: "0", exact: true }).click();
    await page.locator("input[placeholder='Add a note (optional)']").fill("Lunch");
    await page.getByRole("button", { name: /Save expense/i }).click();
    await page.waitForURL("/", { timeout: 15000 });

    // 6. Assert EXACT mandatory Dashboard numbers (auto-retry while queries resolve)
    const main = page.locator("main");
    await expect(main).toContainText("₹40,300", { timeout: 15000 }); // Available money
    await expect(main).toContainText("₹30,000", { timeout: 15000 }); // Monthly income
    await expect(main).toContainText("₹700", { timeout: 15000 }); // Monthly expenses
    await expect(main).toContainText("₹29,300", { timeout: 15000 }); // Monthly surplus
    await expect(main).toContainText("₹37,500", { timeout: 15000 }); // HDFC Bank
    await expect(main).toContainText("₹2,800", { timeout: 15000 }); // Cash Wallet

    // 7. Record partial refund ₹200 against Groceries (₹500) on /transactions
    await page.goto("/transactions");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("row", { name: /Groceries/i }).click();
    dialog = page.locator("[role='dialog']");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /Record refund/i }).click();
    await dialog.locator("input#tx-amount").fill("200");
    await dialog.getByRole("button", { name: /Save refund/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 10000 });

    // Verify refund updates Dashboard & Accounts accurately
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 15000 });
    const mainAfter = page.locator("main");
    await expect(mainAfter).toContainText("₹40,500", { timeout: 15000 }); // Available money
    await expect(mainAfter).toContainText("₹500", { timeout: 15000 }); // Net expense
    await expect(mainAfter).toContainText("₹29,500", { timeout: 15000 }); // Surplus
    await expect(mainAfter).toContainText("₹37,700", { timeout: 15000 }); // HDFC Bank
  });
});
