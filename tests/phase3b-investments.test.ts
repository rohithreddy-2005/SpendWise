import { describe, expect, it } from "vitest";
import {
  computeCompleteNetWorthPaise,
  computeMarketValuePaise,
  computeReturnBps,
  computeSellCostBasisPaise,
  formatMicrosToUnits,
  formatReturnPct,
  parseUnitsToMicros,
} from "@/lib/investments-math";

describe("Phase 3B exact investment math", () => {
  it("parses and formats fractional mutual fund units accurately", () => {
    expect(parseUnitsToMicros("10")).toBe(10_000_000);
    expect(parseUnitsToMicros("12.3456")).toBe(12_345_600);
    expect(parseUnitsToMicros("0.000001")).toBe(1);
    expect(formatMicrosToUnits(12_345_600)).toBe("12.3456");
    expect(formatMicrosToUnits(10_000_000)).toBe("10");
    expect(() => parseUnitsToMicros("0")).toThrow();
    expect(() => parseUnitsToMicros("1.1234567")).toThrow();
    expect(() => parseUnitsToMicros("-5")).toThrow();
  });

  it("computes market value and unrealized returns using exact integer arithmetic", () => {
    // 12.5 units @ ₹120.40 -> ₹1,505.00
    expect(computeMarketValuePaise(12_500_000, 12_040)).toBe(150_500);
    // 100 units @ ₹1,250.50 -> ₹1,25,050
    expect(computeMarketValuePaise(100_000_000, 125_050)).toBe(12_505_000);

    // Gain +₹25,050 on ₹1,00,000 cost = +25.05% (2505 bps)
    expect(computeReturnBps(2_505_000, 10_000_000)).toBe(2505);
    expect(formatReturnPct(2505)).toBe("+25.05%");
    expect(formatReturnPct(-500)).toBe("-5%");
  });

  it("reduces proportional cost basis on partial sell and clears exact remainder on full exit", () => {
    // ₹1,000 cost across 3 units; sell 1 unit -> ₹333.33 removed, ₹666.67 remaining
    const partial = computeSellCostBasisPaise(100_000, 3_000_000, 1_000_000);
    expect(partial.costRemovedPaise).toBe(33_333);
    expect(partial.remainingCostPaise).toBe(66_667);
    expect(partial.remainingMicros).toBe(2_000_000);

    // Full exit clears exact remaining basis
    const full = computeSellCostBasisPaise(66_667, 2_000_000, 2_000_000);
    expect(full).toEqual({ costRemovedPaise: 66_667, remainingCostPaise: 0, remainingMicros: 0 });
    expect(() => computeSellCostBasisPaise(100, 1_000_000, 2_000_000)).toThrow();
  });

  it("computes complete net worth combining tracked net position and investment valuations", () => {
    expect(computeCompleteNetWorthPaise(4_000_000, 12_505_000)).toBe(16_505_000);
  });
});
