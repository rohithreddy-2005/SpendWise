import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Calculator, PiggyBank, Sparkles, TrendingUp } from "lucide-react";
import { AppShell, PageTitle } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { useWishlistItems } from "@/lib/data";
import { parseInterestPctToBps } from "@/lib/finance-math";
import { formatPaise, parseRupeesToPaise } from "@/lib/money";
import {
  simulateLoanPrepayment,
  simulateMonthsToTarget,
  simulateSavingsGoal,
} from "@/lib/simulator-math";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/simulator")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Financial Simulator & Goals — SpendItWise" },
      {
        name: "description",
        content:
          "Read-only deterministic what-if simulators for loan prepayment savings, SIP/goal projections, and unified savings targets.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Simulator">
      <SimulatorPage />
    </AppShell>
  ),
});

function SimulatorPage() {
  const { user } = useSession();
  const { data: wishlist = [] } = useWishlistItems(user?.id);
  const [tab, setTab] = useState<"loan" | "savings">("loan");

  const [loanPrin, setLoanPrin] = useState("500000");
  const [loanRate, setLoanRate] = useState("10.5");
  const [loanEmi, setLoanEmi] = useState("12000");
  const [loanExtra, setLoanExtra] = useState("3000");
  const [loanLump, setLoanLump] = useState("0");

  const [savCurrent, setSavCurrent] = useState("25000");
  const [savMonthly, setSavMonthly] = useState("10000");
  const [savRate, setSavRate] = useState("8");
  const [savMonths, setSavMonths] = useState("36");

  const loanSim = useMemo(() => {
    try {
      return simulateLoanPrepayment({
        principalPaise: parseRupeesToPaise(loanPrin),
        annualInterestBps: parseInterestPctToBps(loanRate),
        monthlyEmiPaise: parseRupeesToPaise(loanEmi),
        extraMonthlyPaise: parseRupeesToPaise(loanExtra, { allowZero: true }),
        lumpSumPaise: parseRupeesToPaise(loanLump, { allowZero: true }),
      });
    } catch {
      return null;
    }
  }, [loanPrin, loanRate, loanEmi, loanExtra, loanLump]);

  const savSim = useMemo(() => {
    try {
      return simulateSavingsGoal({
        currentSavedPaise: parseRupeesToPaise(savCurrent, { allowZero: true }),
        monthlyContributionPaise: parseRupeesToPaise(savMonthly, { allowZero: true }),
        annualReturnBps: parseInterestPctToBps(savRate),
        months: Number(savMonths) || 0,
      });
    } catch {
      return null;
    }
  }, [savCurrent, savMonthly, savRate, savMonths]);

  const plannedGoals = useMemo(() => wishlist.filter((w) => w.status === "planned"), [wishlist]);

  return (
    <div className="space-y-6 pb-6">
      <PageTitle
        title="Financial simulator"
        subtitle="Deterministic what-if projections only — never alters your balances, budgets, or ledger."
      />

      <div className="flex gap-1 rounded-2xl border border-border bg-surface p-1">
        {(
          [
            { key: "loan", label: "Loan prepayment", icon: Calculator },
            { key: "savings", label: "Savings & goals", icon: PiggyBank },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "press inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-medium transition-colors sm:min-h-10",
              tab === t.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon className="size-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {tab === "loan" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="panel space-y-3 p-5">
            <div>
              <h2 className="text-base font-semibold">Loan inputs</h2>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                Example values only — does not read your tracked loans or alter balances.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="sim-prin" className="label-meta mb-1 block text-muted-foreground">
                  Remaining principal (₹)
                </label>
                <input
                  id="sim-prin"
                  type="text"
                  inputMode="decimal"
                  value={loanPrin}
                  onChange={(e) => setLoanPrin(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                />
              </div>
              <div>
                <label htmlFor="sim-rate" className="label-meta mb-1 block text-muted-foreground">
                  Annual interest (%)
                </label>
                <input
                  id="sim-rate"
                  type="text"
                  inputMode="decimal"
                  value={loanRate}
                  onChange={(e) => setLoanRate(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                />
              </div>
              <div>
                <label htmlFor="sim-emi" className="label-meta mb-1 block text-muted-foreground">
                  Current EMI (₹/mo)
                </label>
                <input
                  id="sim-emi"
                  type="text"
                  inputMode="decimal"
                  value={loanEmi}
                  onChange={(e) => setLoanEmi(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                />
              </div>
              <div>
                <label htmlFor="sim-extra" className="label-meta mb-1 block text-muted-foreground">
                  Extra payment (₹/mo)
                </label>
                <input
                  id="sim-extra"
                  type="text"
                  inputMode="decimal"
                  value={loanExtra}
                  onChange={(e) => setLoanExtra(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="sim-lump" className="label-meta mb-1 block text-muted-foreground">
                  One-time lump sum today (₹)
                </label>
                <input
                  id="sim-lump"
                  type="text"
                  inputMode="decimal"
                  value={loanLump}
                  onChange={(e) => setLoanLump(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                />
              </div>
            </div>
          </div>

          <div className="panel space-y-4 p-5">
            <h2 className="text-base font-semibold">Projected savings</h2>
            {!loanSim ? (
              <p className="text-xs text-muted-foreground">
                Enter valid positive numbers to simulate.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="pastel-mint rounded-[18px] p-4">
                    <p className="pastel-sub text-[13px] font-medium">Interest saved</p>
                    <p className="figure-xl mt-1 text-[22px] tabular-nums">
                      {formatPaise(loanSim.interestSavedPaise)}
                    </p>
                  </div>
                  <div className="pastel-blue rounded-[18px] p-4">
                    <p className="pastel-sub text-[13px] font-medium">Months saved</p>
                    <p className="figure-xl mt-1 text-[22px] tabular-nums">
                      {loanSim.monthsSaved} mo
                    </p>
                  </div>
                </div>
                <div className="divide-y divide-border/60 text-xs">
                  <div className="flex justify-between py-2">
                    <span className="text-muted-foreground">Baseline payoff</span>
                    <span className="tabular">
                      {loanSim.baselineMonths} mo · {formatPaise(loanSim.baselineInterestPaise)}{" "}
                      int.
                    </span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-muted-foreground">With prepayment</span>
                    <span className="tabular font-semibold">
                      {loanSim.acceleratedMonths} mo ·{" "}
                      {formatPaise(loanSim.acceleratedInterestPaise)} int.
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="panel space-y-3 p-5">
              <h2 className="text-base font-semibold">Savings / SIP inputs</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="sv-cur" className="label-meta mb-1 block text-muted-foreground">
                    Saved today (₹)
                  </label>
                  <input
                    id="sv-cur"
                    type="text"
                    inputMode="decimal"
                    value={savCurrent}
                    onChange={(e) => setSavCurrent(e.target.value)}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="sv-mo" className="label-meta mb-1 block text-muted-foreground">
                    Monthly contribution (₹)
                  </label>
                  <input
                    id="sv-mo"
                    type="text"
                    inputMode="decimal"
                    value={savMonthly}
                    onChange={(e) => setSavMonthly(e.target.value)}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="sv-rate" className="label-meta mb-1 block text-muted-foreground">
                    Assumed annual return (%)
                  </label>
                  <input
                    id="sv-rate"
                    type="text"
                    inputMode="decimal"
                    value={savRate}
                    onChange={(e) => setSavRate(e.target.value)}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="sv-n" className="label-meta mb-1 block text-muted-foreground">
                    Duration (months)
                  </label>
                  <input
                    id="sv-n"
                    type="number"
                    min={1}
                    max={600}
                    value={savMonths}
                    onChange={(e) => setSavMonths(e.target.value)}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="panel space-y-4 p-5">
              <h2 className="flex items-center gap-1.5 text-base font-semibold">
                <TrendingUp className="size-4 text-primary" />
                Projected value
              </h2>
              {!savSim ? (
                <p className="text-xs text-muted-foreground">Enter valid numbers to project.</p>
              ) : (
                <>
                  <div className="rounded-xl bg-primary/10 p-4">
                    <p className="label-meta text-primary">
                      Estimated balance after {savMonths} mo
                    </p>
                    <p className="figure-xl mt-1 text-3xl text-primary tabular-nums">
                      {formatPaise(savSim.finalBalancePaise)}
                    </p>
                  </div>
                  <div className="divide-y divide-border/60 text-xs">
                    <div className="flex justify-between py-2">
                      <span className="text-muted-foreground">Total contributed</span>
                      <span className="tabular">{formatPaise(savSim.totalContributedPaise)}</span>
                    </div>
                    <div className="flex justify-between py-2">
                      <span className="text-muted-foreground">Estimated compounding growth</span>
                      <span className="tabular font-semibold text-good">
                        +{formatPaise(savSim.estimatedGrowthPaise)}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Illustrative fixed-rate projection only — actual investment returns vary.
                  </p>
                </>
              )}
            </div>
          </div>

          {plannedGoals.length > 0 ? (
            <section className="panel space-y-3 p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-base font-semibold">
                  <Sparkles className="size-4 text-primary" />
                  Your unified savings goals (Plan to buy)
                </h2>
                <Link to="/wishlist" className="text-xs font-medium text-primary hover:underline">
                  Manage goals →
                </Link>
              </div>
              <div className="divide-y divide-border/60 text-xs">
                {plannedGoals.map((g) => {
                  const targetP = Math.round(Number(g.price) * 100);
                  const savedP = Math.round(Number(g.saved_amount) * 100);
                  let monthlyP = 0;
                  try {
                    monthlyP = parseRupeesToPaise(savMonthly, { allowZero: true });
                  } catch {
                    monthlyP = 0;
                  }
                  const eta = simulateMonthsToTarget({
                    targetPaise: targetP,
                    currentSavedPaise: savedP,
                    monthlyContributionPaise: monthlyP,
                  });
                  return (
                    <div
                      key={g.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div>
                        <p className="text-sm font-medium">{g.name}</p>
                        <p className="tabular text-[11px] text-muted-foreground">
                          {formatPaise(savedP)} / {formatPaise(targetP)}
                        </p>
                      </div>
                      <span className="rounded-lg bg-muted px-2.5 py-1 tabular text-[11px]">
                        {eta === 0
                          ? "Goal funded"
                          : eta === null
                            ? "Set monthly amount"
                            : `~${eta} mo left`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
