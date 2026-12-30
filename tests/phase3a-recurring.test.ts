import { describe, expect, it } from "vitest";
import {
  advanceRecurringDate,
  buildFinancialCalendarEvents,
  formatRecurringCadence,
  isReminderWindow,
  monthBoundsISO,
  projectOccurrencesInRange,
} from "@/lib/recurring-math";

describe("Phase 3A recurring schedule & calendar math", () => {
  it("advances daily, weekly, monthly, and yearly dates with leap-year anchor clamping", () => {
    expect(advanceRecurringDate("2026-01-31", "daily", 3)).toBe("2026-02-03");
    expect(advanceRecurringDate("2026-01-10", "weekly", 2)).toBe("2026-01-24");

    // Month-end anchor 31 clamps cleanly then snaps back to 31 in March
    expect(advanceRecurringDate("2025-01-31", "monthly", 1, 31)).toBe("2025-02-28");
    expect(advanceRecurringDate("2025-02-28", "monthly", 1, 31)).toBe("2025-03-31");
    expect(advanceRecurringDate("2024-01-31", "monthly", 1, 31)).toBe("2024-02-29");

    // Leap day yearly anchor clamps in non-leap years and restores in 2028
    expect(advanceRecurringDate("2024-02-29", "yearly", 1, 29)).toBe("2025-02-28");
    expect(advanceRecurringDate("2027-02-28", "yearly", 1, 29)).toBe("2028-02-29");
  });

  it("formats cadence labels cleanly", () => {
    expect(formatRecurringCadence("monthly", 1)).toBe("Monthly");
    expect(formatRecurringCadence("weekly", 2)).toBe("Every 2 weeks");
    expect(formatRecurringCadence("yearly", 1)).toBe("Yearly");
  });

  it("projects bounded occurrences within a calendar month and respects end_date and paused status", () => {
    const bounds = monthBoundsISO(2026, 12);
    expect(bounds).toEqual({ start: "2026-12-01", end: "2026-12-31", days: 31 });

    const weekly = projectOccurrencesInRange(
      {
        id: "r1",
        title: "Gym",
        tx_type: "expense",
        amount_paise: 50000,
        frequency: "weekly",
        interval_count: 1,
        day_of_month: null,
        next_due_date: "2026-12-04",
        end_date: "2026-12-20",
        status: "active",
        auto_record: false,
      },
      bounds.start,
      bounds.end,
    );
    expect(weekly).toEqual(["2026-12-04", "2026-12-11", "2026-12-18"]);

    const paused = projectOccurrencesInRange(
      {
        id: "r2",
        title: "Paused sub",
        tx_type: "expense",
        amount_paise: 19900,
        frequency: "monthly",
        interval_count: 1,
        day_of_month: 5,
        next_due_date: "2026-12-05",
        end_date: null,
        status: "paused",
        auto_record: false,
      },
      bounds.start,
      bounds.end,
    );
    expect(paused).toEqual([]);
  });

  it("flags reminder windows and merges recurring, credit card, and loan due events sorted by date", () => {
    expect(isReminderWindow("2026-12-31", "2026-12-30", 1)).toBe(true);
    expect(isReminderWindow("2026-12-29", "2026-12-30", 0)).toBe(true);
    expect(isReminderWindow("2027-01-05", "2026-12-30", 2)).toBe(false);

    const events = buildFinancialCalendarEvents({
      todayISO: "2026-12-30",
      rangeStartISO: "2026-12-01",
      rangeEndISO: "2026-12-31",
      rules: [
        {
          id: "r1",
          title: "Internet Bill",
          tx_type: "expense",
          amount_paise: 99900,
          frequency: "monthly",
          interval_count: 1,
          day_of_month: 28,
          next_due_date: "2026-12-28",
          end_date: null,
          status: "active",
          auto_record: false,
        },
      ],
      cardDues: [
        {
          account_id: "c1",
          name: "HDFC Millennia",
          next_due_date: "2026-12-30",
          remaining_statement_due_paise: 450000,
        },
      ],
      loanDues: [
        {
          account_id: "l1",
          name: "Car Loan",
          next_due_date: "2026-12-31",
          amount_paise: 888488,
          direction: "borrowed",
        },
      ],
    });
    expect(events.map((e) => [e.date, e.kind, e.overdue])).toEqual([
      ["2026-12-28", "recurring_expense", true],
      ["2026-12-30", "card_due", false],
      ["2026-12-31", "loan_due", false],
    ]);
  });
});
