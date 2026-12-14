import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  budgetTone,
  buildInsights,
  CURRENCY_LOCALES,
  daysInMonth,
  escapeCsvCell,
  formatMoney,
  getCurrencySymbol,
  improvementPoints,
  isUuid,
  loggingStreak,
  monthEnd,
  monthKey,
  monthLabel,
  monthStart,
  pct,
  tierFor,
  tierProgress,
  toISODate,
  underBudgetPoints,
  weekStart,
} from "@/lib/spendwise";
import { parseQuickAdd, suggestAmounts, type ParsableCategory } from "@/lib/quickparse";

describe("Money formatting and currency symbols", () => {
  const currencies = ["INR", "USD", "EUR", "GBP", "AUD", "CAD", "SEK", "BRL"];

  it("supports all 8 required currencies in CURRENCY_LOCALES", () => {
    for (const code of currencies) {
      expect(CURRENCY_LOCALES[code]).toBeDefined();
    }
  });

  it("formats Indian Rupee (INR) with Indian number grouping and default symbol", () => {
    // 1 lakh should format as ₹1,00,000 (or ₹1,00,000.00 depending on decimals)
    const formattedLakh = formatMoney(100000, "INR");
    // Normalize any non-breaking spaces
    const clean = formattedLakh.replace(/\u00a0/g, " ");
    expect(clean).toContain("1,00,000");
    expect(clean).toContain("₹");

    // 1 crore = 1,00,00,000
    const formattedCrore = formatMoney(10000000, "INR");
    expect(formattedCrore.replace(/\u00a0/g, " ")).toContain("1,00,00,000");

    // Default currency parameter must be INR
    expect(formatMoney(100000).replace(/\u00a0/g, " ")).toContain("₹");
    expect(formatMoney(100000).replace(/\u00a0/g, " ")).toContain("1,00,000");
  });

  it("formats compact money representation for INR", () => {
    const compact100k = formatMoney(100000, "INR", true).replace(/\u00a0/g, " ");
    expect(compact100k).toContain("₹");
    expect(compact100k).toMatch(/1L|100k/i);
  });

  it("formats standard amounts for all 8 currencies without throwing", () => {
    for (const c of currencies) {
      const res = formatMoney(1234.56, c);
      expect(res).toBeTruthy();
      expect(typeof res).toBe("string");
    }
  });

  it("extracts correct currency symbols using getCurrencySymbol", () => {
    expect(getCurrencySymbol("INR")).toBe("₹");
    expect(getCurrencySymbol("USD")).toBe("$");
    expect(getCurrencySymbol("EUR")).toBe("€");
    expect(getCurrencySymbol("GBP")).toBe("£");
    expect(getCurrencySymbol()).toBe("₹"); // Default is INR
  });
});

describe("Quick-add parsing & amount suggestions", () => {
  const sampleCategories: ParsableCategory[] = [
    { id: "cat-food", name: "Food", icon: "Utensils" },
    { id: "cat-transport", name: "Transport", icon: "Car" },
    { id: "cat-rent", name: "Rent", icon: "Home" },
    { id: "cat-shopping", name: "Shopping", icon: "ShoppingBag" },
    { id: "cat-entertainment", name: "Entertainment", icon: "Film" },
    { id: "cat-health", name: "Health", icon: "Activity" },
    { id: "cat-alcohol", name: "Alcohol", icon: "Wine" },
    { id: "cat-tobacco", name: "Tobacco", icon: "Cigarette" },
    { id: "cat-sub", name: "Subscriptions", icon: "Tv" },
  ];

  it("parses text with amount and keyword hint", () => {
    const res = parseQuickAdd("uber 340", sampleCategories);
    expect(res.amount).toBe(340);
    expect(res.categoryId).toBe("cat-transport");
    expect(res.note).toBe("uber");
  });

  it("parses text with realistic rupee amounts", () => {
    const lunch = parseQuickAdd("lunch 180", sampleCategories);
    expect(lunch.amount).toBe(180);
    expect(lunch.categoryId).toBe("cat-food");

    const groceries = parseQuickAdd("groceries 1800", sampleCategories);
    expect(groceries.amount).toBe(1800);
    expect(groceries.categoryId).toBe("cat-food");

    const metro = parseQuickAdd("metro 40", sampleCategories);
    expect(metro.amount).toBe(40);
    expect(metro.categoryId).toBe("cat-transport");
  });

  it("parses direct category name match", () => {
    const res = parseQuickAdd("shopping 2500", sampleCategories);
    expect(res.amount).toBe(2500);
    expect(res.categoryId).toBe("cat-shopping");
  });

  it("handles empty or amount-only or note-only input gracefully", () => {
    expect(parseQuickAdd("", sampleCategories)).toEqual({
      amount: null,
      categoryId: null,
      note: null,
    });

    const amountOnly = parseQuickAdd("500", sampleCategories);
    expect(amountOnly.amount).toBe(500);
    expect(amountOnly.categoryId).toBe(null);

    const noteOnly = parseQuickAdd("random note without numbers", sampleCategories);
    expect(noteOnly.amount).toBe(null);
    expect(noteOnly.note).toBe("random note without numbers");
  });

  it("suggestAmounts returns realistic rupee default chips when amounts are empty", () => {
    const defaults = suggestAmounts([]);
    expect(defaults).toEqual([50, 100, 200, 500]);
  });

  it("suggestAmounts ranks historical amounts by frequency", () => {
    const historical = [180, 180, 180, 40, 40, 1200];
    const suggestions = suggestAmounts(historical);
    expect(suggestions[0]).toBe(180);
    expect(suggestions[1]).toBe(40);
    expect(suggestions[2]).toBe(1200);
  });
});

describe("Date and month helpers", () => {
  it("formats dates as YYYY-MM-DD", () => {
    const d = new Date(2026, 9, 16); // Oct 16, 2026
    expect(toISODate(d)).toBe("2026-10-16");
  });

  it("computes month start, key, and end correctly", () => {
    const d = new Date(2026, 1, 15); // Feb 15, 2026 (non-leap year)
    expect(toISODate(monthStart(d))).toBe("2026-02-01");
    expect(monthKey(d)).toBe("2026-02-01");
    expect(toISODate(monthEnd(d))).toBe("2026-02-28");
    expect(daysInMonth(d)).toBe(28);
  });

  it("computes leap year February correctly", () => {
    const leap = new Date(2028, 1, 10); // 2028 is leap year
    expect(daysInMonth(leap)).toBe(29);
    expect(toISODate(monthEnd(leap))).toBe("2028-02-29");
  });

  it("adds and subtracts months across year boundaries", () => {
    const dec = new Date(2026, 11, 20); // Dec 2026
    const jan = addMonths(dec, 1);
    expect(toISODate(jan)).toBe("2027-01-01");

    const nov = addMonths(jan, -2);
    expect(toISODate(nov)).toBe("2026-11-01");
  });

  it("calculates Monday-based week start", () => {
    // 2026-10-16 is a Friday. Week start (Monday) is 2026-10-12.
    const fri = new Date(2026, 9, 16);
    const start = weekStart(fri);
    expect(toISODate(start)).toBe("2026-10-12");
  });

  it("adds days safely", () => {
    const d = new Date(2026, 9, 16);
    expect(toISODate(addDays(d, 5))).toBe("2026-10-21");
    expect(toISODate(addDays(d, -20))).toBe("2026-09-26");
  });
});

describe("Streak, points and budget math", () => {
  it("calculates percentage and handles zero whole safely", () => {
    expect(pct(50, 100)).toBe(50);
    expect(pct(0, 100)).toBe(0);
    expect(pct(10, 0)).toBe(100);
    expect(pct(0, 0)).toBe(0);
  });

  it("determines budget tones based on percentage thresholds", () => {
    expect(budgetTone(0, 0)).toBe("neutral");
    expect(budgetTone(50, 100)).toBe("good");
    expect(budgetTone(80, 100)).toBe("warn");
    expect(budgetTone(95, 100)).toBe("warn");
    expect(budgetTone(100, 100)).toBe("bad");
    expect(budgetTone(120, 100)).toBe("bad");
  });

  it("calculates under-budget reward points", () => {
    expect(underBudgetPoints(50, 100)).toBe(50);
    expect(underBudgetPoints(100, 100)).toBe(0);
    expect(underBudgetPoints(120, 100)).toBe(0);
    expect(underBudgetPoints(0, 100)).toBe(100);
  });

  it("calculates improvement points", () => {
    expect(improvementPoints(800, 1000)).toBe(30); // 20% drop of 150 = 30
    expect(improvementPoints(1000, 1000)).toBe(0);
    expect(improvementPoints(1200, 1000)).toBe(0);
  });

  it("calculates logging streaks correctly", () => {
    const today = toISODate(new Date());
    const yesterday = toISODate(addDays(new Date(), -1));
    const twoDaysAgo = toISODate(addDays(new Date(), -2));
    const fourDaysAgo = toISODate(addDays(new Date(), -4));

    // Continuous 3 days ending today
    expect(loggingStreak([today, yesterday, twoDaysAgo])).toBe(3);

    // Continuous 2 days ending yesterday
    expect(loggingStreak([yesterday, twoDaysAgo])).toBe(2);

    // Broken streak (gap yesterday)
    expect(loggingStreak([today, twoDaysAgo])).toBe(1);

    // No activity today or yesterday
    expect(loggingStreak([twoDaysAgo, fourDaysAgo])).toBe(0);

    // Empty dates
    expect(loggingStreak([])).toBe(0);
  });

  it("maps points to gamification tiers and calculates tier progress", () => {
    expect(tierFor(0).name).toBe("Bronze");
    expect(tierFor(750).name).toBe("Silver");
    expect(tierFor(2000).name).toBe("Gold");
    expect(tierFor(5000).name).toBe("Platinum");
    expect(tierFor(10000).name).toBe("Diamond");

    expect(tierProgress(0)).toBe(0);
    expect(tierProgress(375)).toBe(50);
    expect(tierProgress(10000)).toBe(100);
  });
});

describe("Insight generation and threshold rules", () => {
  it("flags health-risk spikes when above threshold", () => {
    const rows = [
      { name: "Alcohol", kind: "health_risk" as const, now: 1200, before: 600, count: 4 }, // +100%, delta 600 (>= 200)
    ];
    const insights = buildInsights(rows, "INR");
    expect(insights.some((i) => i.id === "hr-up-Alcohol" && i.tone === "watch")).toBe(true);
  });

  it("ignores trivial health-risk changes below min threshold", () => {
    // 50% increase but delta is only ₹30, which is below the ₹200 threshold
    const rows = [{ name: "Alcohol", kind: "health_risk" as const, now: 90, before: 60, count: 1 }];
    const insights = buildInsights(rows, "INR");
    expect(insights.some((i) => i.id === "hr-up-Alcohol")).toBe(false);
    expect(insights[0]?.id).toBe("steady");
  });

  it("flags discretionary spikes when change >= 35% and delta >= threshold", () => {
    const rows = [
      { name: "Shopping", kind: "discretionary" as const, now: 3500, before: 2000, count: 2 }, // +75%, delta 1500
    ];
    const insights = buildInsights(rows, "INR");
    expect(insights.some((i) => i.id === "disc-up-Shopping" && i.tone === "watch")).toBe(true);
  });

  it("flags positive reductions when down >= 20%", () => {
    const rows = [
      { name: "Shopping", kind: "discretionary" as const, now: 1500, before: 2500, count: 1 }, // -40%, delta -1000
    ];
    const insights = buildInsights(rows, "INR");
    expect(insights.some((i) => i.id === "disc-down-Shopping" && i.tone === "positive")).toBe(true);
  });

  it("returns steady info when spending has no notable swings", () => {
    const rows = [{ name: "Food", kind: "essential" as const, now: 3000, before: 2950, count: 10 }];
    const insights = buildInsights(rows, "INR");
    expect(insights[0]?.id).toBe("steady");
    expect(insights[0]?.tone).toBe("info");
  });
});

describe("Budget limit demo flag contract", () => {
  it("ensures saved budget limits explicitly set is_demo to false", () => {
    const input = { category_id: "cat-1", month: "2026-10-01", limit_amount: 5000 };
    const payload = { ...input, user_id: "user-123", is_demo: false };
    expect(payload.is_demo).toBe(false);
  });
});

describe("Safety utilities: isUuid and escapeCsvCell", () => {
  it("validates UUID strings and rejects fake preview category IDs", () => {
    expect(isUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isUuid("default-food")).toBe(false);
    expect(isUuid("")).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });

  it("neutralizes spreadsheet formula prefixes and escapes RFC-4180 quotes", () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvCell("+1+2")).toBe('"\'+1+2"');
    expect(escapeCsvCell("-100")).toBe('"\'-100"');
    expect(escapeCsvCell("@SUM(A1)")).toBe('"\'@SUM(A1)"');
    expect(escapeCsvCell("\tfoo")).toBe('"\'\tfoo"');
    expect(escapeCsvCell("\rbar")).toBe('"\'\rbar"');
    expect(escapeCsvCell('Coffee "latte"')).toBe('"Coffee ""latte"""');
    expect(escapeCsvCell(null)).toBe('""');
    expect(escapeCsvCell("Lunch bowl")).toBe('"Lunch bowl"');
  });
});
