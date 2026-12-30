/**
 * Pure exact integer arithmetic for Phase 3B Manual Investment Portfolio & Complete Net Worth.
 * Units are stored as integer micros (1 unit = 1,000,000 micros) for fractional mutual funds/ETFs;
 * monetary amounts are exact integer paise (INR). Zero floating-point drift and zero live APIs.
 */

export const UNITS_MICROS_SCALE = 1_000_000;
const SCALE_BIG = 1_000_000n;
const MAX_UNITS_MICROS = 999_999_999_999_000n; // 999,999,999.999 units

export type InvestmentAssetKind =
  "equity" | "mutual_fund" | "etf" | "gold" | "bond" | "fd" | "ppf_epf" | "crypto" | "other";

export const INVESTMENT_KIND_LABEL: Record<InvestmentAssetKind, string> = {
  equity: "Stocks / Equity",
  mutual_fund: "Mutual fund",
  etf: "ETF",
  gold: "Gold / SGB",
  bond: "Bond / NCD",
  fd: "Fixed deposit",
  ppf_epf: "PPF / EPF",
  crypto: "Crypto",
  other: "Other",
};

const DECIMAL_UNITS_RE = /^(\d+)(?:\.(\d{1,6}))?$/;

export function parseUnitsToMicros(raw: string): number {
  const cleaned = raw.trim().replace(/[,\s]/g, "");
  if (!cleaned) throw new Error("Enter quantity / units");
  const match = DECIMAL_UNITS_RE.exec(cleaned);
  if (!match) throw new Error("Enter valid units (up to 6 decimal places)");
  const whole = BigInt(match[1]!);
  const frac = BigInt((match[2] ?? "").padEnd(6, "0"));
  const total = whole * SCALE_BIG + frac;
  if (total <= 0n) throw new Error("Units must be greater than 0");
  if (total > MAX_UNITS_MICROS) throw new Error("Units exceed supported limit");
  return Number(total);
}

export function formatMicrosToUnits(micros: number): string {
  const abs = Math.abs(Math.trunc(micros));
  const whole = Math.floor(abs / UNITS_MICROS_SCALE);
  const frac = abs % UNITS_MICROS_SCALE;
  const sign = micros < 0 ? "-" : "";
  if (frac === 0) return `${sign}${whole.toLocaleString("en-IN")}`;
  const trimmed = String(frac).padStart(6, "0").replace(/0+$/, "");
  return `${sign}${whole.toLocaleString("en-IN")}.${trimmed}`;
}

/** Exact half-up rounded market value in integer paise: round(qty_micros * price_paise / 1e6). */
export function computeMarketValuePaise(quantityMicros: number, pricePaise: number): number {
  const q = BigInt(Math.max(0, Math.trunc(quantityMicros)));
  const p = BigInt(Math.max(0, Math.trunc(pricePaise)));
  if (q === 0n || p === 0n) return 0;
  return Number((q * p + SCALE_BIG / 2n) / SCALE_BIG);
}

/** Exact proportional average-cost basis reduction on sell (closes exact remainder on full exit). */
export function computeSellCostBasisPaise(
  totalCostBasisPaise: number,
  totalQuantityMicros: number,
  sellQuantityMicros: number,
): { costRemovedPaise: number; remainingCostPaise: number; remainingMicros: number } {
  const c = BigInt(Math.max(0, Math.trunc(totalCostBasisPaise)));
  const q = BigInt(Math.max(0, Math.trunc(totalQuantityMicros)));
  const s = BigInt(Math.max(0, Math.trunc(sellQuantityMicros)));
  if (s <= 0n || s > q) {
    throw new Error("Sell quantity exceeds held units");
  }
  if (s === q) {
    return { costRemovedPaise: Number(c), remainingCostPaise: 0, remainingMicros: 0 };
  }
  const removed = (c * s + q / 2n) / q;
  const rem = c - removed;
  return {
    costRemovedPaise: Number(removed),
    remainingCostPaise: Number(rem),
    remainingMicros: Number(q - s),
  };
}

export function computeReturnBps(gainPaise: number, costBasisPaise: number): number {
  if (costBasisPaise <= 0) return 0;
  return Math.round((Math.trunc(gainPaise) * 10000) / Math.trunc(costBasisPaise));
}

export function formatReturnPct(bps: number): string {
  const sign = bps > 0 ? "+" : "";
  const pct = bps / 100;
  return `${sign}${pct % 1 === 0 ? pct.toFixed(0) : pct.toFixed(Math.abs(bps) % 10 === 0 ? 1 : 2)}%`;
}

export function computeCompleteNetWorthPaise(
  trackedNetPositionPaise: number,
  investmentMarketValuePaise: number,
): number {
  const total =
    BigInt(Math.trunc(trackedNetPositionPaise)) + BigInt(Math.trunc(investmentMarketValuePaise));
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error("Net worth exceeds safe integer paise bounds");
  }
  return Number(total);
}
