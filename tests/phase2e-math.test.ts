import { describe, expect, it } from "vitest";
import {
  addDaysISO,
  bpsToPctString,
  clampMonthDay,
  computeCardBalanceMetrics,
  computeCardCycleDates,
  computeCardDueDate,
  computeEmiPaise,
  computeTrackedNetPositionPaise,
  computeUtilizationBps,
  daysInCalendarMonth,
  daysUntilISO,
  formatUtilizationPct,
  generateLoanSchedule,
  isLeapYear,
  parseInterestPctToBps,
} from "@/lib/finance-math";
import { DEFAULT_ENABLED_MODULES, recommendModules } from "@/lib/preferences";

describe("Phase 2E calendar & billing cycle math", () => {
  it("handles leap years and shorter calendar months accurately", () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2025)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);

    expect(daysInCalendarMonth(2024, 2)).toBe(29);
    expect(daysInCalendarMonth(2025, 2)).toBe(28);
    expect(daysInCalendarMonth(2026, 4)).toBe(30);
    expect(daysInCalendarMonth(2026, 1)).toBe(31);

    expect(clampMonthDay(2025, 2, 31)).toBe("2025-02-28");
    expect(clampMonthDay(2024, 2, 31)).toBe("2024-02-29");
    expect(clampMonthDay(2026, 4, 31)).toBe("2026-04-30");
    expect(addDaysISO("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysISO("2025-02-28", 1)).toBe("2025-03-01");
  });

  it("computes card cycle windows for month-end statement days", () => {
    const afterStmt = computeCardCycleDates("2025-03-05", 31);
    expect(afterStmt.latestStmtEnd).toBe("2025-02-28");
    expect(afterStmt.latestStmtStart).toBe("2025-02-01");
    expect(afterStmt.currentCycleStart).toBe("2025-03-01");
    expect(afterStmt.currentCycleEnd).toBe("2025-03-31");

    const onStmtDay = computeCardCycleDates("2024-02-29", 31);
    expect(onStmtDay.latestStmtEnd).toBe("2024-01-31");
    expect(onStmtDay.currentCycleStart).toBe("2024-02-01");
    expect(onStmtDay.currentCycleEnd).toBe("2024-02-29");
  });

  it("computes both fixed-day and offset-days payment due dates", () => {
    expect(computeCardDueDate("2025-01-31", "fixed_day", 20, null)).toBe("2025-02-20");
    expect(computeCardDueDate("2025-01-10", "fixed_day", 25, null)).toBe("2025-01-25");
    expect(computeCardDueDate("2025-01-31", "fixed_day", 31, null)).toBe("2025-02-28");
    expect(computeCardDueDate("2024-01-31", "fixed_day", 31, null)).toBe("2024-02-29");
    expect(computeCardDueDate("2025-02-28", "offset_days", null, 20)).toBe("2025-03-20");
    expect(daysUntilISO("2025-03-20", "2025-02-28")).toBe(20);
  });
});

describe("Phase 2E credit card utilization & overpayment math", () => {
  it("computes exact utilization bps for mandatory credit card scenario", () => {
    // Bank ₹50,000, limit ₹1,25,000, purchase ₹10,000, repay ₹4,000 -> owed ₹6,000, avail ₹1,19,000, 4.8%
    const metrics = computeCardBalanceMetrics(-600_000, 12_500_000);
    expect(metrics.owedPaise).toBe(600_000);
    expect(metrics.overpaidPaise).toBe(0);
    expect(metrics.availableCreditPaise).toBe(11_900_000);
    expect(metrics.overLimit).toBe(false);
    expect(metrics.utilizationBps).toBe(480);
    expect(formatUtilizationPct(metrics.utilizationBps)).toBe("4.8%");
  });

  it("preserves intentional overpayments without clamping to zero", () => {
    const overpaid = computeCardBalanceMetrics(200_000, 10_000_000);
    expect(overpaid.owedPaise).toBe(0);
    expect(overpaid.overpaidPaise).toBe(200_000);
    expect(overpaid.availableCreditPaise).toBe(10_000_000);
    expect(overpaid.utilizationBps).toBe(0);
  });

  it("flags over-limit balances accurately", () => {
    const over = computeCardBalanceMetrics(-1_100_000, 1_000_000);
    expect(over.overLimit).toBe(true);
    expect(over.availableCreditPaise).toBe(-100_000);
    expect(computeUtilizationBps(over.owedPaise, 1_000_000)).toBe(11000);
  });
});

describe("Phase 2E interest parsing & EMI schedules", () => {
  it("parses percentage strings to exact integer basis points", () => {
    expect(parseInterestPctToBps("0")).toBe(0);
    expect(parseInterestPctToBps("10.5%")).toBe(1050);
    expect(parseInterestPctToBps("12.75")).toBe(1275);
    expect(bpsToPctString(1050)).toBe("10.5");
    expect(bpsToPctString(1200)).toBe("12");
    expect(() => parseInterestPctToBps("12.345")).toThrow();
    expect(() => parseInterestPctToBps("101")).toThrow();
  });

  it("closes zero-interest schedules with exact principal sum and zero residual", () => {
    const { rows, totalInterestPaise } = generateLoanSchedule({
      principalPaise: 1_000_000, // ₹10,000 split over 3 months
      annualInterestBps: 0,
      interestType: "none",
      tenureMonths: 3,
      frequency: "monthly",
      startDateISO: "2026-01-31",
    });
    expect(totalInterestPaise).toBe(0);
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.dueDate)).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(rows.reduce((s, r) => s + r.principalPaise, 0)).toBe(1_000_000);
    expect(rows[2]?.closingPaise).toBe(0);
  });

  it("closes reducing-balance and simple-flat schedules with exact principal sum", () => {
    const reducing = generateLoanSchedule({
      principalPaise: 10_000_000, // ₹1,00,000
      annualInterestBps: 1200, // 12% p.a.
      interestType: "reducing_balance",
      tenureMonths: 12,
      frequency: "monthly",
      startDateISO: "2026-01-15",
    });
    expect(reducing.rows).toHaveLength(12);
    expect(reducing.rows.reduce((s, r) => s + r.principalPaise, 0)).toBe(10_000_000);
    expect(reducing.rows.at(-1)?.closingPaise).toBe(0);
    expect(reducing.emiPaise).toBe(computeEmiPaise(10_000_000, 1200, "reducing_balance", 12, 12));

    const flat = generateLoanSchedule({
      principalPaise: 10_000_000,
      annualInterestBps: 1000,
      interestType: "simple_flat",
      tenureMonths: 12,
      frequency: "quarterly",
      startDateISO: "2026-01-15",
    });
    expect(flat.rows).toHaveLength(4);
    expect(flat.rows.reduce((s, r) => s + r.principalPaise, 0)).toBe(10_000_000);
    expect(flat.totalInterestPaise).toBe(1_000_000);
    expect(flat.rows.at(-1)?.closingPaise).toBe(0);
  });
});

describe("Phase 2E tracked net position & optional module defaults", () => {
  it("computes mandatory tracked net position scenarios exactly", () => {
    // Credit card scenario: ₹46k bank - ₹6k owed = ₹40k
    expect(
      computeTrackedNetPositionPaise({
        liquidAssetsPaise: 4_600_000,
        cardOwedPaise: 600_000,
      }),
    ).toBe(4_000_000);

    // Loan scenario: ₹1,45k bank - ₹96k owed = ₹49k
    expect(
      computeTrackedNetPositionPaise({
        liquidAssetsPaise: 14_500_000,
        loanOwedPaise: 9_600_000,
      }),
    ).toBe(4_900_000);

    // Personal lending scenario: ₹43k bank + ₹7k receivable = ₹50k
    expect(
      computeTrackedNetPositionPaise({
        liquidAssetsPaise: 4_300_000,
        receivablesPaise: 700_000,
      }),
    ).toBe(5_000_000);

    // Overpaid card credit adds to tracked net position without hiding money
    expect(
      computeTrackedNetPositionPaise({
        liquidAssetsPaise: 5_000_000,
        cardCreditPaise: 200_000,
        archivedAssetsPaise: 100_000,
      }),
    ).toBe(5_300_000);
  });

  it("keeps cards and loans optional (false by default) and enables them when selected as goals", () => {
    expect(DEFAULT_ENABLED_MODULES.cards).toBe(false);
    expect(DEFAULT_ENABLED_MODULES.loans).toBe(false);
    const rec = recommendModules(["manage_cards", "manage_loans"], "professional");
    expect(rec.cards).toBe(true);
    expect(rec.loans).toBe(true);
  });
});
