/**
 * Pure deterministic date & schedule projection helpers for Phase 3A recurring rules
 * and unified financial calendar (mirrors app_private.advance_recurring_date).
 */

import { addDaysISO, clampMonthDay, daysInCalendarMonth, daysUntilISO } from "@/lib/finance-math";

export type RecurringFrequency = "daily" | "weekly" | "monthly" | "yearly";
export type RecurringStatus = "active" | "paused" | "completed";

export const RECURRING_FREQUENCY_LABEL: Record<RecurringFrequency, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly",
};

export function advanceRecurringDate(
  isoDate: string,
  frequency: RecurringFrequency,
  intervalCount: number,
  anchorDay?: number | null,
): string {
  const step = Math.max(1, Math.trunc(intervalCount));
  if (frequency === "daily") return addDaysISO(isoDate, step);
  if (frequency === "weekly") return addDaysISO(isoDate, step * 7);

  const [y, m, d] = isoDate.split("-").map(Number);
  const desired = anchorDay && anchorDay >= 1 ? Math.min(Math.trunc(anchorDay), 31) : d!;
  if (frequency === "monthly") {
    const zero = y! * 12 + (m! - 1) + step;
    const ny = Math.floor(zero / 12);
    const nm = (zero % 12) + 1;
    return clampMonthDay(ny, nm, desired);
  }
  return clampMonthDay(y! + step, m!, desired);
}

export function formatRecurringCadence(
  frequency: RecurringFrequency,
  intervalCount: number,
): string {
  const n = Math.max(1, Math.trunc(intervalCount));
  if (n === 1) return RECURRING_FREQUENCY_LABEL[frequency];
  const unit =
    frequency === "daily"
      ? "days"
      : frequency === "weekly"
        ? "weeks"
        : frequency === "monthly"
          ? "months"
          : "years";
  return `Every ${n} ${unit}`;
}

export function monthBoundsISO(
  year: number,
  month1Based: number,
): {
  start: string;
  end: string;
  days: number;
} {
  const mm = String(month1Based).padStart(2, "0");
  const days = daysInCalendarMonth(year, month1Based);
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(days).padStart(2, "0")}`,
    days,
  };
}

export function isReminderWindow(
  dueISO: string,
  todayISO: string,
  reminderDaysBefore: number,
): boolean {
  const days = daysUntilISO(dueISO, todayISO);
  return days <= Math.max(0, Math.trunc(reminderDaysBefore));
}

export type CalendarEventKind =
  "recurring_expense" | "recurring_income" | "recurring_transfer" | "card_due" | "loan_due";

export type CalendarEvent = {
  id: string;
  date: string;
  title: string;
  amountPaise: number;
  kind: CalendarEventKind;
  overdue: boolean;
  subtitle: string;
};

export type ProjectableRule = {
  id: string;
  title: string;
  tx_type: "expense" | "income" | "transfer";
  amount_paise: number;
  frequency: RecurringFrequency;
  interval_count: number;
  day_of_month: number | null;
  next_due_date: string;
  end_date: string | null;
  status: RecurringStatus;
  auto_record: boolean;
};

export function projectOccurrencesInRange(
  rule: ProjectableRule,
  rangeStartISO: string,
  rangeEndISO: string,
  maxOccurrences = 62,
): string[] {
  if (rule.status !== "active") return [];
  const dates: string[] = [];
  let cursor = rule.next_due_date;
  let guard = 0;

  while (cursor <= rangeEndISO && guard < 400 && dates.length < maxOccurrences) {
    if (rule.end_date && cursor > rule.end_date) break;
    if (cursor >= rangeStartISO) {
      dates.push(cursor);
    }
    const next = advanceRecurringDate(
      cursor,
      rule.frequency,
      rule.interval_count,
      rule.day_of_month,
    );
    if (next <= cursor) break;
    cursor = next;
    guard++;
  }
  return dates;
}

export function buildFinancialCalendarEvents(input: {
  todayISO: string;
  rangeStartISO: string;
  rangeEndISO: string;
  rules: ProjectableRule[];
  cardDues: Array<{
    account_id: string;
    name: string;
    next_due_date: string;
    remaining_statement_due_paise: number;
  }>;
  loanDues: Array<{
    account_id: string;
    name: string;
    next_due_date: string;
    amount_paise: number;
    direction: string;
  }>;
}): CalendarEvent[] {
  const events: CalendarEvent[] = [];

  for (const r of input.rules) {
    if (r.status !== "active") continue;
    const dates = projectOccurrencesInRange(r, input.rangeStartISO, input.rangeEndISO);
    const kind: CalendarEventKind =
      r.tx_type === "income"
        ? "recurring_income"
        : r.tx_type === "transfer"
          ? "recurring_transfer"
          : "recurring_expense";
    for (const d of dates) {
      events.push({
        id: `rec:${r.id}:${d}`,
        date: d,
        title: r.title,
        amountPaise: Number(r.amount_paise),
        kind,
        overdue: d < input.todayISO,
        subtitle: `${formatRecurringCadence(r.frequency, r.interval_count)}${r.auto_record ? " · Auto" : ""}`,
      });
    }
  }

  for (const c of input.cardDues) {
    if (
      c.remaining_statement_due_paise > 0 &&
      c.next_due_date >= input.rangeStartISO &&
      c.next_due_date <= input.rangeEndISO
    ) {
      events.push({
        id: `card:${c.account_id}:${c.next_due_date}`,
        date: c.next_due_date,
        title: `${c.name} statement due`,
        amountPaise: c.remaining_statement_due_paise,
        kind: "card_due",
        overdue: c.next_due_date < input.todayISO,
        subtitle: "Credit card payment",
      });
    }
  }

  for (const l of input.loanDues) {
    if (
      l.amount_paise > 0 &&
      l.next_due_date >= input.rangeStartISO &&
      l.next_due_date <= input.rangeEndISO
    ) {
      events.push({
        id: `loan:${l.account_id}:${l.next_due_date}`,
        date: l.next_due_date,
        title: l.direction === "lent" ? `${l.name} receivable due` : `${l.name} EMI due`,
        amountPaise: l.amount_paise,
        kind: "loan_due",
        overdue: l.next_due_date < input.todayISO,
        subtitle: l.direction === "lent" ? "Expected repayment" : "Loan / debt installment",
      });
    }
  }

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}
