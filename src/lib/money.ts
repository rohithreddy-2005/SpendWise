/**
 * Exact integer-paise monetary utilities for SpendItWise (INR only in Phase 2A/2B).
 * Zero IEEE-754 floating-point multiplication for parsing, totals, or balances.
 */

export const MAX_AMOUNT_PAISE = 999_999_999_999; // ₹9,999,999,999.99 (matches numeric(12,2))
export const IST_TIMEZONE = "Asia/Kolkata";

const DECIMAL_INPUT_RE = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parse a rupee string (e.g. "1234.5", "₹1,234.50", "0") into exact integer paise.
 * Throws descriptive Error on invalid syntax, >2 decimals, or overflow.
 */
export function parseRupeesToPaise(
  raw: string,
  options: { allowZero?: boolean; allowNegative?: boolean } = {},
): number {
  const { allowZero = false, allowNegative = false } = options;
  const cleaned = raw.trim().replace(/[₹,\s]/g, "");
  if (!cleaned) {
    throw new Error("Enter an amount");
  }
  const match = DECIMAL_INPUT_RE.exec(cleaned);
  if (!match) {
    throw new Error("Enter a valid amount with up to 2 decimal places");
  }
  const isNeg = Boolean(match[1]);
  if (isNeg && !allowNegative) {
    throw new Error("Amount cannot be negative");
  }
  const wholePart = BigInt(match[2]!);
  const fracRaw = match[3] ?? "";
  const fracPart = BigInt(fracRaw.padEnd(2, "0"));
  const totalBig = wholePart * 100n + fracPart;
  if (totalBig > BigInt(MAX_AMOUNT_PAISE)) {
    throw new Error("Amount exceeds maximum limit (₹9,99,99,99,999.99)");
  }
  if (!allowZero && totalBig === 0n) {
    throw new Error("Enter an amount greater than ₹0");
  }
  const signed = isNeg && totalBig > 0n ? -Number(totalBig) : Number(totalBig);
  if (!Number.isSafeInteger(signed)) {
    throw new Error("Amount is outside safe numeric range");
  }
  return signed;
}

/** Convert integer paise to rupee string suitable for form inputs (e.g. 1250 -> "12.50", 1200 -> "12"). */
export function paiseToInputString(paise: number): string {
  const neg = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const base = frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, "0")}`;
  return neg ? `-${base}` : base;
}

/** Format integer paise in Indian INR format (e.g. 3750000 -> "₹37,500", 125050 -> "₹1,250.50"). */
export function formatPaise(paise: number, options: { compact?: boolean } = {}): string {
  const safe = Number.isFinite(paise) ? Math.trunc(paise) : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? "-" : "";
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;

  if (options.compact) {
    const approx = safe / 100;
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(approx);
  }

  const formattedWhole = new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0,
  }).format(whole);
  if (frac === 0) {
    return `${sign}₹${formattedWhole}`;
  }
  return `${sign}₹${formattedWhole}.${String(frac).padStart(2, "0")}`;
}

/** Today's business date (YYYY-MM-DD) in Asia/Kolkata (IST). */
export function todayIST(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

/** First day of a given YYYY-MM-DD month (YYYY-MM-01). */
export function monthStartISO(isoDate: string = todayIST()): string {
  return `${isoDate.slice(0, 7)}-01`;
}

/** Shift a YYYY-MM-DD calendar date by deltaDays using UTC calendar math (TZ-independent). */
export function shiftISODate(isoDate: string, deltaDays: number): string {
  const [y = 1970, m = 1, d = 1] = isoDate.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** Shift a YYYY-MM or YYYY-MM-DD date to the first day of month + deltaMonths (TZ-independent). */
export function shiftISOMonth(isoDate: string, deltaMonths: number): string {
  const [y = 1970, m = 1] = isoDate.slice(0, 7).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${yy}-${mm}-01`;
}

/** Day of month (1-31) in Asia/Kolkata (IST). */
export function dayOfMonthIST(now: Date = new Date()): number {
  return Number(todayIST(now).slice(8, 10));
}

/** Total days in the month of the given YYYY-MM-DD date (handles leap years). */
export function daysInMonthISO(isoDate: string = todayIST()): number {
  const [y = 1970, m = 1] = isoDate.slice(0, 7).split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Construct a local noon Date matching the IST calendar date of `now` (safe for Date-based helpers). */
export function todayISTDate(now: Date = new Date()): Date {
  const [y = 1970, m = 1, d = 1] = todayIST(now).split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

/** Exact integer sum of paise values with overflow/safety check. */
export function sumPaise(values: readonly number[]): number {
  let total = 0n;
  for (const v of values) {
    total += BigInt(Math.trunc(v));
  }
  const num = Number(total);
  if (!Number.isSafeInteger(num)) {
    throw new Error("Aggregate total exceeds safe integer range");
  }
  return num;
}

/** Generate a random client idempotency key for safe retries / duplicate-submit protection. */
export function newClientRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
