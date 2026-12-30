import { describe, expect, it } from "vitest";
import { normalizeStatementDate } from "@/lib/csv-import";
import {
  dayOfMonthIST,
  daysInMonthISO,
  monthStartISO,
  parseRupeesToPaise,
  shiftISODate,
  shiftISOMonth,
  todayIST,
} from "@/lib/money";
import { netSpentByCategory } from "@/lib/spendwise";

describe("IST timezone business-date standardization", () => {
  it("converts late-evening UTC timestamps to next-day IST business dates", () => {
    // 2026-12-30T20:00:00Z = 2026-12-31T01:30:00+05:30
    const instant = new Date("2026-12-30T20:00:00.000Z");
    expect(todayIST(instant)).toBe("2026-12-31");
    expect(dayOfMonthIST(instant)).toBe(31);
    expect(monthStartISO(todayIST(instant))).toBe("2026-12-01");
  });

  it("handles month-end, year-end, and leap-year boundaries deterministically", () => {
    const nyeUtc = new Date("2026-12-31T19:00:00.000Z"); // 2027-01-01 00:30 IST
    expect(todayIST(nyeUtc)).toBe("2027-01-01");
    expect(shiftISOMonth("2027-01-01", -1)).toBe("2026-12-01");
    expect(shiftISOMonth("2027-01-01", -2)).toBe("2026-11-01");
    expect(daysInMonthISO("2028-02-01")).toBe(29);
    expect(daysInMonthISO("2026-02-01")).toBe(28);
    expect(shiftISODate("2028-02-28", 1)).toBe("2028-02-29");
    expect(shiftISODate("2026-02-28", 1)).toBe("2026-03-01");
    expect(shiftISODate("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftISODate("2027-01-01", -365)).toBe("2026-01-01");
  });
});

describe("Refund-adjusted netSpentByCategory helper", () => {
  it("subtracts posted refunds from matching category and clamps at 0", () => {
    const totals = netSpentByCategory(
      [
        { category_id: "food", amount: 500 },
        { category_id: "food", amount: 150.5 },
        { category_id: "shop", amount: 1000 },
      ],
      [
        { expense_category_id: "food", amount_paise: 20_000 }, // ₹200 refund
        { expense_category_id: "shop", amount_paise: 120_000 }, // exceeds ₹1,000 → clamped to 0
        { expense_category_id: null, amount_paise: 50_000 }, // ignored safely
      ],
    );
    expect(totals.get("food")).toBeCloseTo(450.5, 5);
    expect(totals.get("shop")).toBe(0);
  });
});

describe("CSV statement calendar-date validation", () => {
  it("rejects impossible calendar dates across ISO, DD/MM/YYYY, DD/MM/YY, and DD-Mon-YYYY", () => {
    expect(normalizeStatementDate("31/02/2026")).toBeNull();
    expect(normalizeStatementDate("29/02/2026")).toBeNull();
    expect(normalizeStatementDate("29/02/2028")).toBe("2028-02-29");
    expect(normalizeStatementDate("2026-02-30")).toBeNull();
    expect(normalizeStatementDate("31/13/26")).toBeNull();
    expect(normalizeStatementDate("32/01/26")).toBeNull();
    expect(normalizeStatementDate("31-Apr-2026")).toBeNull();
    expect(normalizeStatementDate("30-Apr-2026")).toBe("2026-04-30");
  });
});

describe("Exact paise parsing for dialog validations", () => {
  it("parses valid values and rejects negative or >2-decimal inputs", () => {
    expect(parseRupeesToPaise("180.50")).toBe(18050);
    expect(parseRupeesToPaise("0", { allowZero: true })).toBe(0);
    expect(() => parseRupeesToPaise("0")).toThrow();
    expect(() => parseRupeesToPaise("-10")).toThrow();
    expect(() => parseRupeesToPaise("12.345")).toThrow();
    expect(() => parseRupeesToPaise("abc")).toThrow();
  });
});
