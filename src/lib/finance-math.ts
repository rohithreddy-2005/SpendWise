/**
 * Pure deterministic integer-paise financial math helpers mirroring Phase 2E PostgreSQL RPCs & views.
 * Handles leap years, shorter months, card utilization/overpayments, zero-interest & reducing-balance
 * EMI schedules with exact final residual closure, and tracked net financial position.
 */

export type DueDateMode = "fixed_day" | "offset_days";
export type InterestType = "none" | "reducing_balance" | "simple_flat";
export type PaymentFrequency = "monthly" | "quarterly" | "custom";

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInCalendarMonth(year: number, month1Based: number): number {
  if (month1Based === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month1Based)) return 30;
  return 31;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatYMD(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function shiftYearMonth(year: number, month1Based: number, deltaMonths: number): [number, number] {
  const zero = year * 12 + (month1Based - 1) + deltaMonths;
  const ny = Math.floor(zero / 12);
  const nm = (zero % 12) + 1;
  return [ny, nm];
}

export function clampMonthDay(year: number, month1Based: number, day: number): string {
  const safeDay = Math.min(Math.max(Math.trunc(day), 1), daysInCalendarMonth(year, month1Based));
  return formatYMD(year, month1Based, safeDay);
}

export function addDaysISO(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + Math.trunc(days)));
  return formatYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function computeCardCycleDates(
  asOfISO: string,
  statementDay: number,
): {
  latestStmtStart: string;
  latestStmtEnd: string;
  currentCycleStart: string;
  currentCycleEnd: string;
} {
  const [y, m] = asOfISO.split("-").map(Number);
  const thisStmt = clampMonthDay(y!, m!, statementDay);
  const [py, pm] = shiftYearMonth(y!, m!, -1);
  const [p2y, p2m] = shiftYearMonth(y!, m!, -2);
  const [ny, nm] = shiftYearMonth(y!, m!, 1);
  const prevStmt = clampMonthDay(py, pm, statementDay);
  const prev2Stmt = clampMonthDay(p2y, p2m, statementDay);
  const nextStmt = clampMonthDay(ny, nm, statementDay);

  if (asOfISO > thisStmt) {
    return {
      latestStmtStart: addDaysISO(prevStmt, 1),
      latestStmtEnd: thisStmt,
      currentCycleStart: addDaysISO(thisStmt, 1),
      currentCycleEnd: nextStmt,
    };
  }
  return {
    latestStmtStart: addDaysISO(prev2Stmt, 1),
    latestStmtEnd: prevStmt,
    currentCycleStart: addDaysISO(prevStmt, 1),
    currentCycleEnd: thisStmt,
  };
}

export function computeCardDueDate(
  statementEndISO: string,
  dueMode: DueDateMode,
  dueDay: number | null,
  dueOffsetDays: number | null,
): string {
  if (dueMode === "offset_days") {
    return addDaysISO(statementEndISO, dueOffsetDays ?? 20);
  }
  const [y, m, d] = statementEndISO.split("-").map(Number);
  const targetDay = dueDay ?? 1;
  if (targetDay > d!) {
    return clampMonthDay(y!, m!, targetDay);
  }
  const [ny, nm] = shiftYearMonth(y!, m!, 1);
  return clampMonthDay(ny, nm, targetDay);
}

/** Exact integer utilization basis points (e.g. 600000 / 12500000 -> 480 bps = 4.8%). */
export function computeUtilizationBps(owedPaise: number, creditLimitPaise: number): number {
  if (creditLimitPaise <= 0 || owedPaise <= 0) return 0;
  return Math.round((Math.trunc(owedPaise) * 10000) / Math.trunc(creditLimitPaise));
}

export function formatUtilizationPct(bps: number): string {
  const pct = bps / 100;
  return `${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(bps % 10 === 0 ? 1 : 2)}%`;
}

export function computeCardBalanceMetrics(
  rawBalancePaise: number,
  creditLimitPaise: number,
): {
  owedPaise: number;
  overpaidPaise: number;
  availableCreditPaise: number;
  overLimit: boolean;
  utilizationBps: number;
} {
  const raw = Math.trunc(rawBalancePaise);
  const limit = Math.trunc(creditLimitPaise);
  const owedPaise = Math.max(0, -raw);
  const overpaidPaise = Math.max(0, raw);
  const availableCreditPaise = limit - owedPaise;
  const overLimit = owedPaise > limit;
  const utilizationBps = computeUtilizationBps(owedPaise, limit);
  return { owedPaise, overpaidPaise, availableCreditPaise, overLimit, utilizationBps };
}

/** Parse annual percentage string (e.g. "10.5", "0", "12.75") into exact integer basis points (bps). */
export function parseInterestPctToBps(raw: string): number {
  const cleaned = raw.trim().replace(/[%\s]/g, "");
  if (!cleaned) return 0;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) throw new Error("Enter a valid annual interest rate (up to 2 decimal places)");
  const bps = Number(m[1]!) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (bps < 0 || bps > 10000) {
    throw new Error("Annual interest rate must be between 0% and 100%");
  }
  return bps;
}

export function bpsToPctString(bps: number): string {
  if (bps === 0) return "0";
  const pct = bps / 100;
  return pct % 1 === 0 ? String(pct) : pct.toFixed(bps % 10 === 0 ? 1 : 2);
}

export type ScheduleRow = {
  installmentNo: number;
  dueDate: string;
  openingPaise: number;
  principalPaise: number;
  interestPaise: number;
  totalPaise: number;
  closingPaise: number;
};

/** Compute deterministic installment amount in paise matching app_private.compute_loan_emi_paise. */
export function computeEmiPaise(
  principalPaise: number,
  annualInterestBps: number,
  interestType: InterestType,
  periods: number,
  periodsPerYear: number,
): number {
  const P = Math.trunc(principalPaise);
  if (periods <= 0 || P <= 0) return 0;
  if (interestType === "none" || annualInterestBps === 0) {
    return Math.ceil(P / periods);
  }
  if (interestType === "simple_flat") {
    const totalInt = Math.round(P * (annualInterestBps / 10000) * (periods / periodsPerYear));
    return Math.ceil((P + totalInt) / periods);
  }
  const r = annualInterestBps / 10000 / periodsPerYear;
  const factor = Math.pow(1 + r, periods);
  return Math.round((P * r * factor) / (factor - 1));
}

/** Generate estimated repayment schedule with exact residual closure (sum(principal) === P). */
export function generateLoanSchedule(input: {
  principalPaise: number;
  annualInterestBps: number;
  interestType: InterestType;
  tenureMonths: number;
  frequency: Exclude<PaymentFrequency, "custom">;
  startDateISO: string;
  emiDay?: number;
}): { emiPaise: number; rows: ScheduleRow[]; totalInterestPaise: number } {
  const P = Math.trunc(input.principalPaise);
  const stepMonths = input.frequency === "quarterly" ? 3 : 1;
  const periodsPerYear = 12 / stepMonths;
  const periods = Math.floor(input.tenureMonths / stepMonths);
  if (periods <= 0 || P <= 0) return { emiPaise: 0, rows: [], totalInterestPaise: 0 };

  const [sy, sm, sd] = input.startDateISO.split("-").map(Number);
  const dueDay = input.emiDay ?? sd!;
  const emiPaise = computeEmiPaise(
    P,
    input.annualInterestBps,
    input.interestType,
    periods,
    periodsPerYear,
  );
  const basePrin = Math.floor(P / periods);
  const totalFlatInt =
    input.interestType === "simple_flat"
      ? Math.round(P * (input.annualInterestBps / 10000) * (periods / periodsPerYear))
      : 0;
  const flatIntPer = periods > 0 ? Math.floor(totalFlatInt / periods) : 0;

  let open = P;
  let totalInterestPaise = 0;
  const rows: ScheduleRow[] = [];

  for (let i = 1; i <= periods && open > 0; i++) {
    const [dy, dm] = shiftYearMonth(sy!, sm!, i * stepMonths);
    const dueDate = clampMonthDay(dy, dm, dueDay);
    let interestPaise = 0;
    let principalPaise = 0;

    if (input.interestType === "none" || input.annualInterestBps === 0) {
      interestPaise = 0;
      principalPaise = i === periods ? open : Math.min(basePrin, open);
    } else if (input.interestType === "simple_flat") {
      interestPaise = i === periods ? totalFlatInt - flatIntPer * (periods - 1) : flatIntPer;
      principalPaise = i === periods ? open : Math.min(basePrin, open);
    } else {
      const r = input.annualInterestBps / 10000 / periodsPerYear;
      interestPaise = Math.round(open * r);
      principalPaise = i === periods ? open : Math.min(open, Math.max(0, emiPaise - interestPaise));
    }

    const closingPaise = open - principalPaise;
    totalInterestPaise += interestPaise;
    rows.push({
      installmentNo: i,
      dueDate,
      openingPaise: open,
      principalPaise,
      interestPaise,
      totalPaise: principalPaise + interestPaise,
      closingPaise,
    });
    open = closingPaise;
  }

  return { emiPaise, rows, totalInterestPaise };
}

/** Unified tracked net financial position (excludes credit limits and unredeemed points). */
export function computeTrackedNetPositionPaise(parts: {
  liquidAssetsPaise: number;
  archivedAssetsPaise?: number;
  cardCreditPaise?: number;
  receivablesPaise?: number;
  cardOwedPaise?: number;
  archivedCardOwedPaise?: number;
  loanOwedPaise?: number;
  otherPayablePaise?: number;
}): number {
  const net =
    BigInt(Math.trunc(parts.liquidAssetsPaise)) +
    BigInt(Math.trunc(parts.archivedAssetsPaise ?? 0)) +
    BigInt(Math.trunc(parts.cardCreditPaise ?? 0)) +
    BigInt(Math.trunc(parts.receivablesPaise ?? 0)) -
    BigInt(Math.trunc(parts.cardOwedPaise ?? 0)) -
    BigInt(Math.trunc(parts.archivedCardOwedPaise ?? 0)) -
    BigInt(Math.trunc(parts.loanOwedPaise ?? 0)) -
    BigInt(Math.trunc(parts.otherPayablePaise ?? 0));
  if (net > BigInt(Number.MAX_SAFE_INTEGER) || net < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error("Tracked net position exceeds safe integer paise bounds");
  }
  return Number(net);
}

export function daysUntilISO(targetISO: string, fromISO: string): number {
  const [ty, tm, td] = targetISO.split("-").map(Number);
  const [fy, fm, fd] = fromISO.split("-").map(Number);
  const ms = Date.UTC(ty!, tm! - 1, td!) - Date.UTC(fy!, fm! - 1, fd!);
  return Math.round(ms / 86_400_000);
}
