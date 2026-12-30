/**
 * Pure deterministic financial simulation math (Phase 3D Financial Simulator).
 * Read-only what-if projections — never writes to or modifies the authoritative ledger.
 */

export function simulateLoanPrepayment(input: {
  principalPaise: number;
  annualInterestBps: number;
  monthlyEmiPaise: number;
  extraMonthlyPaise: number;
  lumpSumPaise?: number;
}): {
  baselineMonths: number;
  baselineInterestPaise: number;
  acceleratedMonths: number;
  acceleratedInterestPaise: number;
  monthsSaved: number;
  interestSavedPaise: number;
} {
  const run = (principal: number, monthlyPay: number) => {
    let bal = Math.max(0, Math.trunc(principal));
    let totalInt = 0;
    let months = 0;
    const r = Math.max(0, input.annualInterestBps) / 10000 / 12;
    while (bal > 0 && months < 600) {
      const interest = Math.round(bal * r);
      const payment = Math.max(interest + 1, Math.trunc(monthlyPay));
      const prinPaid = Math.min(bal, payment - interest);
      if (prinPaid <= 0) break;
      bal -= prinPaid;
      totalInt += interest;
      months++;
    }
    return { months, totalInt };
  };

  const base = run(input.principalPaise, input.monthlyEmiPaise);
  const accel = run(
    Math.max(0, input.principalPaise - Math.max(0, input.lumpSumPaise ?? 0)),
    input.monthlyEmiPaise + Math.max(0, input.extraMonthlyPaise),
  );
  return {
    baselineMonths: base.months,
    baselineInterestPaise: base.totalInt,
    acceleratedMonths: accel.months,
    acceleratedInterestPaise: accel.totalInt,
    monthsSaved: Math.max(0, base.months - accel.months),
    interestSavedPaise: Math.max(0, base.totalInt - accel.totalInt),
  };
}

export function simulateSavingsGoal(input: {
  currentSavedPaise: number;
  monthlyContributionPaise: number;
  annualReturnBps: number;
  months: number;
}): {
  finalBalancePaise: number;
  totalContributedPaise: number;
  estimatedGrowthPaise: number;
} {
  const n = Math.max(0, Math.min(600, Math.trunc(input.months)));
  const r = Math.max(0, input.annualReturnBps) / 10000 / 12;
  let bal = Math.max(0, Math.trunc(input.currentSavedPaise));
  let contributed = Math.max(0, Math.trunc(input.currentSavedPaise));
  const monthly = Math.max(0, Math.trunc(input.monthlyContributionPaise));
  for (let i = 0; i < n; i++) {
    const growth = Math.round(bal * r);
    bal += growth + monthly;
    contributed += monthly;
  }
  return {
    finalBalancePaise: bal,
    totalContributedPaise: contributed,
    estimatedGrowthPaise: Math.max(0, bal - contributed),
  };
}

export function simulateMonthsToTarget(input: {
  targetPaise: number;
  currentSavedPaise: number;
  monthlyContributionPaise: number;
}): number | null {
  const rem = Math.max(0, Math.trunc(input.targetPaise) - Math.trunc(input.currentSavedPaise));
  if (rem === 0) return 0;
  if (input.monthlyContributionPaise <= 0) return null;
  return Math.ceil(rem / Math.trunc(input.monthlyContributionPaise));
}
