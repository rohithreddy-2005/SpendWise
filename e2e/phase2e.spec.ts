import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const ARTIFACT_DIR =
  "C:/Users/andem/.gemini/antigravity/brain/cd78deb0-4945-43c5-9ec4-5ad46a601158";
const CAPTURE_SCREENSHOTS = process.env["CAPTURE_P2E_SCREENSHOTS"] === "1";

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

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.evaluate((t) => {
    localStorage.setItem("spenditwise-theme", t);
    localStorage.setItem("spendwise-theme", t);
    document.documentElement.classList.toggle("dark", t === "dark");
    document.documentElement.dataset["theme"] = t;
  }, theme);
  await page.waitForTimeout(500);
}

async function maybeShot(page: Page, filename: string, fullPage = false) {
  if (!CAPTURE_SCREENSHOTS) return;
  await page.screenshot({ path: path.join(ARTIFACT_DIR, filename), fullPage });
}

test.describe("SpendItWise Phase 2E E2E", () => {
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

  test("Credit cards, cashback, statements, loans, EMIs, receivables, net position, and responsive audit", async ({
    page,
  }) => {
    test.setTimeout(120000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });
    page.on("pageerror", (e) => pageErrors.push(String(e)));

    await page.goto("/");
    await page.waitForSelector("main", { timeout: 20000 });
    await ensureGuestSession(page);

    // 1. Default hidden optional modules
    await expect(page.locator("aside nav a[aria-label='Credit cards']")).toHaveCount(0);
    await expect(page.locator("aside nav a[aria-label='Loans & EMIs']")).toHaveCount(0);

    // Enable both in Profile
    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: "Light", exact: true }).click();
    const cardsToggle = page.getByLabel("Toggle Credit cards");
    const loansToggle = page.getByLabel("Toggle Loans, EMIs & debts");
    await expect(cardsToggle).not.toBeChecked();
    await expect(loansToggle).not.toBeChecked();
    await cardsToggle.check();
    await loansToggle.check();
    await expect(page.locator("aside nav a[aria-label='Credit cards']")).toBeVisible({
      timeout: 10000,
    });
    await page.getByRole("button", { name: /^more modules$/i }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: /loans & emis/i })).toBeVisible(
      { timeout: 10000 },
    );
    await page.keyboard.press("Escape");

    // 2. Create bank account HDFC Bank ₹50,000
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
    await expect(page.locator("main")).toContainText("₹50,000");

    // 3. Credit Card Scenario: limit ₹1,25,000, purchase ₹10,000, repay ₹4,000, cashback ₹500
    await page.goto("/cards");
    await page.waitForSelector("main", { timeout: 15000 });
    await page
      .getByRole("button", { name: /Add credit card|Add card/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#cc-name").fill("HDFC Millennia");
    await dlg.locator("input#cc-issuer").fill("HDFC Bank");
    await dlg.locator("input#cc-limit").fill("125000");
    await dlg.locator("input#cc-stmt-day").fill("15");
    await dlg.locator("select#cc-due-mode").selectOption("offset_days");
    await dlg.locator("input#cc-due-offset").fill("20");
    await dlg.getByRole("button", { name: /Advanced details/i }).click();
    await dlg.locator("input#cc-last4").fill("4321");
    await dlg.locator("select#cc-network").selectOption("visa");
    await dlg
      .getByRole("button", { name: /Save|Create|Add card/i })
      .last()
      .click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("HDFC Millennia");
    await expect(page.locator("main")).toContainText("₹1,25,000");

    // Record ₹10,000 purchase
    await page
      .getByRole("button", { name: /^Purchase$/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#ca-amount").fill("10000");
    await dlg.locator("input#ca-title").fill("Laptop Accessories");
    if (CAPTURE_SCREENSHOTS) {
      await setTheme(page, "light");
      await maybeShot(page, "p2e_card_action_dialog_light.png");
    }
    await dlg.locator("button[type='submit']").click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("₹10,000");

    // Repay ₹4,000 from HDFC Bank
    await page
      .getByRole("button", { name: /Record payment/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#ca-amount").fill("4000");
    await dlg.locator("input#ca-title").fill("Card bill repayment");
    await dlg.locator("button[type='submit']").click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("₹6,000");
    await expect(page.locator("main")).toContainText("₹1,19,000");
    await expect(page.locator("main")).toContainText("4.8%");

    // Record ₹500 cashback to card
    await page
      .getByRole("button", { name: /^Cashback$/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#ca-amount").fill("500");
    await dlg.locator("input#ca-prog").fill("Millennia 5%");
    await dlg.locator("input#ca-title").fill("Online shopping cashback");
    await dlg.locator("button[type='submit']").click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("₹5,500");

    // Log statement snapshot
    await page
      .getByRole("button", { name: /^Statement$/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#ca-amount").fill("6000");
    await dlg.locator("input#ca-mindue").fill("300");
    await dlg.locator("button[type='submit']").click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });

    // Capture Credit cards light & dark screenshots
    await setTheme(page, "light");
    await maybeShot(page, "p2e_cards_overview_light.png", true);
    await setTheme(page, "dark");
    await maybeShot(page, "p2e_cards_overview_dark.png", true);
    await setTheme(page, "light");

    // 4. Loans & EMIs Scenario: Borrowed ₹1,00,000 disbursal -> pay ₹4,000 principal + ₹1,000 interest
    await page.goto("/loans");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByRole("button", { name: /Add loan \/ EMI/i }).click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#ln-name").fill("Car Loan");
    await dlg.locator("input#ln-cp").fill("SBI");
    await dlg.locator("input#ln-prin").fill("100000");
    await dlg.locator("input#ln-rate").fill("12");
    await dlg.locator("input#ln-tenure").fill("12");
    await dlg.getByRole("button", { name: /^Create$/i }).click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("Car Loan");
    await expect(page.locator("main")).toContainText("₹1,00,000");

    // Record EMI payment: ₹4,000 principal + ₹1,000 interest
    await page
      .getByRole("button", { name: /Record payment/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#la-prin").fill("4000");
    await dlg.locator("input#la-int").fill("1000");
    await dlg.locator("input#la-note").fill("EMI #1");
    if (CAPTURE_SCREENSHOTS) {
      await maybeShot(page, "p2e_loan_repayment_dialog_light.png");
    }
    await dlg.locator("button[type='submit']").click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("₹96,000");

    // Capture Loans & EMI Schedule screenshots (light + dark)
    await setTheme(page, "light");
    await maybeShot(page, "p2e_loans_emi_light.png", true);
    await setTheme(page, "dark");
    await maybeShot(page, "p2e_loans_emi_dark.png", true);
    await setTheme(page, "light");

    // 5. Personal Lending Receivable: Lend ₹10,000 -> receive ₹3,000 back -> ₹7,000 receivable
    await page.getByRole("button", { name: /I lent money/i }).click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#ln-name").fill("Lent to Arjun");
    await dlg.locator("input#ln-cp").fill("Arjun");
    await dlg.locator("input#ln-prin").fill("10000");
    await dlg.getByRole("button", { name: /^Create$/i }).click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });

    await page.getByRole("button", { name: /Receivables/i }).click();
    await expect(page.locator("main")).toContainText("Lent to Arjun");
    await page
      .getByRole("button", { name: /Receive payment/i })
      .first()
      .click();
    dlg = page.locator("[role='dialog']");
    await dlg.locator("input#la-prin").fill("3000");
    await dlg.locator("button[type='submit']").click();
    await expect(dlg).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator("main")).toContainText("₹7,000");

    await setTheme(page, "light");
    await maybeShot(page, "p2e_receivables_light.png", true);

    // 6. Dashboard Tracked Net Financial Position check:
    // Bank: 50,000 - 4,000 + 1,00,000 - 5,000 - 10,000 + 3,000 = ₹1,34,000
    // Card owed: ₹5,500 | Loan owed: ₹96,000 | Receivable: ₹7,000
    // Tracked net position: 1,34,000 + 7,000 - 5,500 - 96,000 = ₹39,500
    await page.goto("/");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.locator("main")).toContainText("Tracked net financial position");
    await expect(page.locator("main")).toContainText("₹1,34,000");
    await expect(page.locator("main")).toContainText("₹39,500");

    await setTheme(page, "light");
    await maybeShot(page, "p2e_dashboard_light.png", true);
    await setTheme(page, "dark");
    await maybeShot(page, "p2e_dashboard_dark.png", true);
    await setTheme(page, "light");

    // 7. Disable cards & loans modules -> nav hides them, Dashboard net position STILL shows ₹39,500!
    await page.goto("/profile");
    await page.waitForSelector("main", { timeout: 15000 });
    await page.getByLabel("Toggle Credit cards").uncheck();
    await page.getByLabel("Toggle Loans, EMIs & debts").uncheck();
    await expect(page.locator("aside nav").getByText("Credit cards")).toHaveCount(0);
    await expect(page.locator("aside nav").getByText("Loans & debts")).toHaveCount(0);

    await page.goto("/");
    await page.waitForSelector("main", { timeout: 15000 });
    await expect(page.locator("main")).toContainText("₹39,500");

    // Re-enable for mobile screenshot & responsive overflow audit across 8 viewports
    const viewports = [
      { width: 320, height: 640 },
      { width: 360, height: 740 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ];
    const overflows: string[] = [];
    for (const route of ["/", "/cards", "/loans"]) {
      await page.goto(route);
      await page.waitForSelector("main", { timeout: 15000 });
      for (const vp of viewports) {
        await page.setViewportSize(vp);
        await page.waitForTimeout(100);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        if (overflow) overflows.push(`${route}@${vp.width}x${vp.height}`);
        if (CAPTURE_SCREENSHOTS && route === "/" && vp.width === 360) {
          await setTheme(page, "light");
          await maybeShot(page, "p2e_mobile_360_dashboard_light.png", true);
          await setTheme(page, "dark");
          await maybeShot(page, "p2e_mobile_360_dashboard_dark.png", true);
          await setTheme(page, "light");
        }
        if (CAPTURE_SCREENSHOTS && route === "/cards" && vp.width === 360) {
          await maybeShot(page, "p2e_mobile_360_cards_light.png", true);
        }
      }
    }
    expect(overflows, `Horizontal overflow detected: ${overflows.join(", ")}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(
      consoleErrors.filter((e) => !e.includes("favicon")),
      `Console errors: ${consoleErrors.join("; ")}`,
    ).toEqual([]);
  });
});
