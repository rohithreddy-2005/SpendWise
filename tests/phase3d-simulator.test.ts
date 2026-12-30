import { describe, expect, it } from "vitest";
import {
  simulateLoanPrepayment,
  simulateMonthsToTarget,
  simulateSavingsGoal,
} from "@/lib/simulator-math";

describe("Phase 3D deterministic financial simulator math", () => {
  it("calculates loan prepayment interest and months saved accurately", () => {
    const sim = simulateLoanPrepayment({
      principalPaise: 10_000_000, // ₹1,00,000
      annualInterestBps: 1200, // 12% p.a.
      monthlyEmiPaise: 888_488, // ~12-month EMI
      extraMonthlyPaise: 500_000, // +₹5,000 / mo
    });
    expect(sim.baselineMonths).toBe(12);
    expect(sim.acceleratedMonths).toBeLessThan(sim.baselineMonths);
    expect(sim.monthsSaved).toBe(sim.baselineMonths - sim.acceleratedMonths);
    expect(sim.interestSavedPaise).toBeGreaterThan(0);
  });

  it("projects monthly savings / SIP growth deterministically", () => {
    const zero = simulateSavingsGoal({
      currentSavedPaise: 100_000,
      monthlyContributionPaise: 500_000,
      annualReturnBps: 0,
      months: 12,
    });
    expect(zero.finalBalancePaise).toBe(6_100_000);
    expect(zero.estimatedGrowthPaise).toBe(0);

    const growth = simulateSavingsGoal({
      currentSavedPaise: 0,
      monthlyContributionPaise: 1_000_000,
      annualReturnBps: 1200,
      months: 12,
    });
    expect(growth.totalContributedPaise).toBe(12_000_000);
    expect(growth.estimatedGrowthPaise).toBeGreaterThan(0);
    expect(growth.finalBalancePaise).toBe(
      growth.totalContributedPaise + growth.estimatedGrowthPaise,
    );
  });

  it("estimates months to reach a unified savings goal", () => {
    expect(
      simulateMonthsToTarget({
        targetPaise: 5_000_000,
        currentSavedPaise: 2_000_000,
        monthlyContributionPaise: 1_000_000,
      }),
    ).toBe(3);
    expect(
      simulateMonthsToTarget({
        targetPaise: 5_000_000,
        currentSavedPaise: 5_000_000,
        monthlyContributionPaise: 0,
      }),
    ).toBe(0);
    expect(
      simulateMonthsToTarget({
        targetPaise: 5_000_000,
        currentSavedPaise: 1_000_000,
        monthlyContributionPaise: 0,
      }),
    ).toBeNull();
  });
});
