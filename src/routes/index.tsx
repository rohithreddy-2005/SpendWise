import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  HandCoins,
  MoreVertical,
  Plus,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { AiChatPanel } from "@/components/AiChatPanel";
import { AppShell } from "@/components/AppShell";
import { BudgetBar } from "@/components/BudgetBar";
import { CategoryIcon } from "@/components/CategoryIcon";
import { EditExpenseDialog } from "@/components/EditExpenseDialog";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import { ReceiptScanner } from "@/components/ReceiptScanner";
import { TransactionDialog } from "@/components/TransactionDialog";
import { WishlistDashboardCard } from "@/components/WishlistDashboardCard";
import { useSession } from "@/hooks/useSession";
import { useCreditCards } from "@/lib/cards";
import {
  useBudgets,
  useCategories,
  useProfile,
  useRecentExpenses,
  type ExpenseWithCategory,
} from "@/lib/data";
import { computeUtilizationBps, formatUtilizationPct } from "@/lib/finance-math";
import { useCompleteNetWorth } from "@/lib/investments";
import {
  TX_TYPE_LABEL,
  useAccounts,
  useLedgerMonthlyRange,
  useLedgerTransactions,
  useNetWorthSummary,
  useRefundsRange,
  type LedgerTransactionDetail,
} from "@/lib/ledger";
import { useLoans } from "@/lib/loans";
import { formatPaise, monthStartISO, sumPaise, todayIST } from "@/lib/money";
import { DEFAULT_USER_PREFERENCES, useUserPreferences } from "@/lib/preferences";
import {
  addMonths,
  formatMoney,
  monthKey,
  monthStart,
  netSpentByCategory,
  pct,
  toISODate,
} from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Overview — SpendItWise" },
      {
        name: "description",
        content:
          "Available liquid balance, monthly income, expenses, net worth, upcoming bills, and recent activity in one clean view.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Overview">
      <Dashboard />
    </AppShell>
  ),
});

type RangeKey = "1W" | "1M" | "3M" | "6M" | "1Y" | "ALL";
const RANGE_DAYS: Record<RangeKey, number | null> = {
  "1W": 7,
  "1M": 30,
  "3M": 90,
  "6M": 180,
  "1Y": 365,
  ALL: null,
};

function compactPaise(paise: number): string {
  const abs = Math.abs(paise);
  const sign = paise < 0 ? "−" : "";
  if (abs >= 1_00_00_000_00) return `${sign}₹${(abs / 1_00_00_000_00).toFixed(2)}Cr`;
  if (abs >= 1_00_000_00) return `${sign}₹${(abs / 1_00_000_00).toFixed(2)}L`;
  return formatPaise(paise);
}

function Dashboard() {
  const { user, isGuest, upgradeWithGoogle } = useSession();
  const { data: profile } = useProfile(user?.id);
  const { data: categories = [] } = useCategories();
  const {
    data: expenses = [],
    isLoading: expensesLoading,
    isError: expensesError,
    refetch: refetchExpenses,
  } = useRecentExpenses(user?.id);
  const {
    data: budgets = [],
    isLoading: budgetsLoading,
    isError: budgetsError,
    refetch: refetchBudgets,
  } = useBudgets(user?.id);
  const {
    data: accounts = [],
    isError: accountsError,
    refetch: refetchAccounts,
  } = useAccounts(user?.id);
  const thisMonthISO = monthStartISO();
  const prevMonthISO = toISODate(addMonths(monthStart(), -1));
  const { data: monthSummaries = [] } = useLedgerMonthlyRange(user?.id, [
    prevMonthISO,
    thisMonthISO,
  ]);
  const ledgerSummary = useMemo(
    () => monthSummaries.find((s) => s.month === thisMonthISO) ?? null,
    [monthSummaries, thisMonthISO],
  );
  const prevLedgerSummary = useMemo(
    () => monthSummaries.find((s) => s.month === prevMonthISO) ?? null,
    [monthSummaries, prevMonthISO],
  );
  const { data: netWorth } = useNetWorthSummary(user?.id);
  const { data: completeNetWorth } = useCompleteNetWorth(user?.id);
  const { data: prefs } = useUserPreferences(user?.id);
  const resolvedPrefs = prefs ?? DEFAULT_USER_PREFERENCES;
  const modules = resolvedPrefs.enabled_modules;

  // Gate detail fetches (never aggregate net worth!) so simple users with 0 cards/loans avoid extra roundtrips
  const shouldFetchCards =
    Boolean(netWorth) &&
    (modules.cards ||
      Number(netWorth?.card_owed_paise ?? 0) > 0 ||
      Number(netWorth?.card_credit_paise ?? 0) > 0 ||
      Number(netWorth?.total_credit_limit_paise ?? 0) > 0);
  const shouldFetchLoans =
    Boolean(netWorth) &&
    (modules.loans ||
      Number(netWorth?.loan_owed_paise ?? 0) > 0 ||
      Number(netWorth?.other_payable_paise ?? 0) > 0 ||
      Number(netWorth?.receivables_paise ?? 0) > 0);

  const { data: creditCards = [] } = useCreditCards(user?.id, { enabled: shouldFetchCards });
  const { data: loans = [] } = useLoans(user?.id, { enabled: shouldFetchLoans });
  const { data: allActiveTx = [], isLoading: recentTxLoading } = useLedgerTransactions(user?.id, {
    limit: 120,
    status: "active",
  });
  const { data: monthRefunds = [] } = useRefundsRange(user?.id, thisMonthISO, undefined, {
    enabled: expenses.length > 0,
  });

  const [selectedTx, setSelectedTx] = useState<LedgerTransactionDetail | null>(null);
  const [editingExpense, setEditingExpense] = useState<ExpenseWithCategory | null>(null);
  const [range, setRange] = useState<RangeKey>("1M");
  const [hideBalances, setHideBalances] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return localStorage.getItem("spenditwise_hide_balances") === "true";
    } catch {
      return false;
    }
  });

  function toggleHideBalances() {
    setHideBalances((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("spenditwise_hide_balances", String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  const mask = (v: string) => (hideBalances ? "••••••" : v);

  const activeAssets = useMemo(
    () => accounts.filter((a) => a.status === "active" && a.account_class === "asset"),
    [accounts],
  );
  const availablePaise = useMemo(
    () => sumPaise(activeAssets.map((a) => Number(a.current_balance_paise ?? 0))),
    [activeAssets],
  );
  const archivedAssetPaise = useMemo(
    () =>
      sumPaise(
        accounts
          .filter((a) => a.status === "archived" && a.account_class === "asset")
          .map((a) => Number(a.current_balance_paise ?? 0)),
      ),
    [accounts],
  );

  const assetIds = useMemo(
    () => new Set(activeAssets.map((a) => a.id).filter(Boolean)),
    [activeAssets],
  );

  const monthIncomePaise = Number(ledgerSummary?.income_paise ?? 0);
  const monthNetExpensePaise = Number(ledgerSummary?.net_expense_paise ?? 0);
  const monthSurplusPaise = Number(ledgerSummary?.surplus_paise ?? 0);

  // Only show MoM delta when real prior-month ledger totals exist (never fabricated!)
  const prevMonthIncomePaise = Number(prevLedgerSummary?.income_paise ?? 0);
  const prevMonthExpensePaise = Number(prevLedgerSummary?.net_expense_paise ?? 0);
  const incomeDeltaPct =
    prevMonthIncomePaise > 0
      ? ((monthIncomePaise - prevMonthIncomePaise) / prevMonthIncomePaise) * 100
      : null;
  const expenseDeltaPct =
    prevMonthExpensePaise > 0
      ? ((monthNetExpensePaise - prevMonthExpensePaise) / prevMonthExpensePaise) * 100
      : null;

  // Real liquid balance history reconstructed backward from posted asset-account postings
  const balanceSeries = useMemo(() => {
    if (allActiveTx.length < 2 || activeAssets.length === 0) return [];
    const days = RANGE_DAYS[range];
    const cutoff =
      days !== null ? toISODate(new Date(Date.now() - days * 24 * 60 * 60 * 1000)) : "0000-01-01";
    const dailyDelta = new Map<string, number>();
    for (const tx of allActiveTx) {
      if (tx.status !== "posted") continue;
      let net = 0;
      for (const p of tx.ledger_postings) {
        if (assetIds.has(p.account_id)) {
          net += Number(p.signed_amount_paise ?? 0);
        }
      }
      if (net !== 0) {
        dailyDelta.set(tx.occurred_on, (dailyDelta.get(tx.occurred_on) ?? 0) + net);
      }
    }
    const dates = [...dailyDelta.keys()].filter((d) => d >= cutoff).sort();
    if (dates.length < 2) return [];

    let running = availablePaise;
    const points: { date: string; value: number }[] = [];
    for (let i = dates.length - 1; i >= 0; i--) {
      const d = dates[i]!;
      points.push({ date: d, value: running });
      running -= dailyDelta.get(d) ?? 0;
    }
    return points.reverse();
  }, [allActiveTx, activeAssets.length, assetIds, availablePaise, range]);

  const currency = "INR";
  const thisMonth = monthKey();
  const nextMonth = toISODate(addMonths(monthStart(), 1));

  const budgetRows = useMemo(() => {
    const inMonth = expenses.filter((e) => e.spent_on >= thisMonth && e.spent_on < nextMonth);
    const byCategory = netSpentByCategory(inMonth, monthRefunds);
    return categories
      .map((c) => ({
        category: c,
        spent: byCategory.get(c.id) ?? 0,
        limit: Number(budgets.find((b) => b.category_id === c.id)?.limit_amount ?? 0),
      }))
      .filter((r) => r.spent > 0 || r.limit > 0)
      .sort((a, b) => {
        const ap = a.limit > 0 ? pct(a.spent, a.limit) : -1;
        const bp = b.limit > 0 ? pct(b.spent, b.limit) : -1;
        return bp - ap;
      });
  }, [expenses, budgets, categories, monthRefunds, thisMonth, nextMonth]);

  const cardOwed =
    Number(netWorth?.card_owed_paise ?? 0) + Number(netWorth?.archived_card_owed_paise ?? 0);
  const cardCredit = Number(netWorth?.card_credit_paise ?? 0);
  const loanOwed = Number(netWorth?.loan_owed_paise ?? 0);
  const otherPayable = Number(netWorth?.other_payable_paise ?? 0);
  const receivables = Number(netWorth?.receivables_paise ?? 0);
  const totalLimit = Number(netWorth?.total_credit_limit_paise ?? 0);
  const availableCreditPaise = Math.max(0, totalLimit - Number(netWorth?.card_owed_paise ?? 0));
  const utilBps = computeUtilizationBps(Number(netWorth?.card_owed_paise ?? 0), totalLimit);
  const invMV = Number(completeNetWorth?.investment_market_value_paise ?? 0);
  const invCost = Number(completeNetWorth?.investment_cost_basis_paise ?? 0);
  const invGainPct = invCost > 0 ? ((invMV - invCost) / invCost) * 100 : null;
  const trackedNet = Number(netWorth?.tracked_net_position_paise ?? availablePaise);
  const headlineNet =
    invMV > 0 ? Number(completeNetWorth?.complete_net_worth_paise ?? trackedNet) : trackedNet;

  const hasExtended =
    cardOwed > 0 ||
    cardCredit > 0 ||
    loanOwed > 0 ||
    otherPayable > 0 ||
    receivables > 0 ||
    totalLimit > 0 ||
    invMV > 0;

  const upcoming = useMemo(() => {
    const today = todayIST();
    return [
      ...creditCards
        .filter(
          (c) =>
            c.status === "active" &&
            c.next_due_date &&
            Number(c.remaining_statement_due_paise ?? 0) > 0,
        )
        .map((c) => ({
          id: `card-${c.account_id}`,
          label: `${c.name} statement due`,
          date: c.next_due_date!,
          amountPaise: Number(c.remaining_statement_due_paise ?? 0),
          minDuePaise: Number(c.min_due_paise ?? 0),
          to: "/cards" as const,
          cta: "Review & record payment",
          isOverdue: c.next_due_date! < today,
        })),
      ...loans
        .filter((l) => l.loan_status === "active" && l.next_due_date)
        .map((l) => ({
          id: `loan-${l.account_id}`,
          label: `${l.name} (${l.direction === "lent" ? "receivable" : "EMI due"})`,
          date: l.next_due_date!,
          amountPaise: Number(l.next_installment_paise ?? l.remaining_principal_paise ?? 0),
          minDuePaise: 0,
          to: "/loans" as const,
          cta: l.direction === "lent" ? "Review receivable" : "Review & record payment",
          isOverdue: l.next_due_date! < today,
        })),
    ].sort((a, b) => a.date.localeCompare(b.date));
  }, [creditCards, loans]);

  const primaryUpcoming = upcoming[0] ?? null;
  const recentTx = allActiveTx.slice(0, 6);
  const showInvCard = invMV > 0 || modules.investments;
  const totalUpcomingPaise = sumPaise(upcoming.map((u) => u.amountPaise));
  const legacyRecent = expenses
    .filter((e) => e.spent_on >= thisMonth && e.spent_on < nextMonth)
    .slice(0, 6);

  return (
    <div className="space-y-6 pb-4">
      {expensesError || budgetsError || accountsError ? (
        <QueryErrorBanner
          message="Couldn't refresh your latest financial data. Check your connection and retry."
          onRetry={() => {
            if (expensesError) void refetchExpenses();
            if (budgetsError) void refetchBudgets();
            if (accountsError) void refetchAccounts();
          }}
        />
      ) : null}

      {/* Top Split Row: Balance (pastel blue + real sparkline) | Your finances (3 vertical pastel cards) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:gap-6">
        <section className="min-w-0">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-[17px] font-semibold tracking-tight text-foreground">Balance</h2>
            <button
              type="button"
              onClick={toggleHideBalances}
              aria-label={hideBalances ? "Show balances" : "Hide balances"}
              className="grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {hideBalances ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>

          <div className="pastel-blue flex min-h-[196px] flex-col justify-between overflow-hidden rounded-[22px] p-5 lg:min-h-[236px]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="figure-xl truncate text-[30px] leading-[1.1] lg:text-[36px]">
                  {mask(formatPaise(availablePaise))}
                </p>
                <p className="pastel-sub mt-1.5 text-[13px]">
                  Available money · {activeAssets.length} active account
                  {activeAssets.length === 1 ? "" : "s"}
                  {archivedAssetPaise !== 0
                    ? ` · +${formatPaise(archivedAssetPaise)} archived`
                    : ""}
                </p>
              </div>
              <Link
                to="/accounts"
                aria-label="Manage accounts"
                className="grid size-9 shrink-0 place-items-center rounded-full opacity-75 transition-colors hover:bg-black/5 hover:opacity-100"
              >
                <MoreVertical className="size-4" />
              </Link>
            </div>

            {balanceSeries.length >= 2 ? (
              <div className="mt-4">
                <BalanceSparkline points={balanceSeries} hidden={hideBalances} />
                <div className="mt-2 flex items-center gap-3 overflow-x-auto">
                  {(["1W", "1M", "3M", "6M", "1Y", "ALL"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setRange(k)}
                      className={cn(
                        "min-h-8 shrink-0 px-1 text-[12px] transition-opacity",
                        range === k
                          ? "font-semibold opacity-100"
                          : "font-medium opacity-60 hover:opacity-90",
                      )}
                    >
                      {k}
                    </button>
                  ))}
                  {allActiveTx.length >= 120 ? (
                    <span className="pastel-sub ml-auto shrink-0 text-[11px]">
                      Recent 120 entries
                    </span>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-black/10 pt-3 dark:border-white/10">
                <p className="pastel-sub text-[13px]">
                  {activeAssets.length === 0
                    ? "Create your first account to track real cash and bank balances."
                    : "Record more dated entries to see your balance trend."}
                </p>
                <Link
                  to={activeAssets.length === 0 ? "/accounts" : "/add"}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-black/10 px-3 text-[12px] font-semibold transition-colors hover:bg-black/15 dark:bg-white/10"
                >
                  {activeAssets.length === 0 ? "Add account" : "Add entry"}
                  <ChevronRight className="size-3.5" />
                </Link>
              </div>
            )}
          </div>
        </section>

        <section className="min-w-0">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-[17px] font-semibold tracking-tight text-foreground">
              Your finances
            </h2>
            <Link
              to="/profile"
              aria-label="Customize modules"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {!resolvedPrefs.onboarding_completed ? (
                <span className="hidden sm:inline">Customize</span>
              ) : null}
              <SlidersHorizontal className="size-4" />
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-2.5 lg:gap-3.5">
            {showInvCard ? (
              <Link
                to="/investments"
                className="pastel-lavender press flex min-h-[126px] min-w-0 flex-col justify-between rounded-[20px] p-3 lg:min-h-[236px] lg:rounded-[22px] lg:p-5"
              >
                <div className="min-w-0">
                  <p className="figure-md truncate text-[16px] font-bold leading-tight lg:text-[22px]">
                    {mask(compactPaise(invMV))}
                  </p>
                  <p className="pastel-sub mt-0.5 truncate text-[12px] lg:text-[13px]">
                    Investments
                  </p>
                </div>
                <div className="mt-3 flex items-center justify-between gap-1.5">
                  <span className="white-icon-tile grid size-8 shrink-0 place-items-center rounded-[10px] lg:size-10 lg:rounded-[13px]">
                    <TrendingUp className="size-4" strokeWidth={2} />
                  </span>
                  {invGainPct !== null ? (
                    <span
                      className={cn(
                        "truncate text-[11px] font-semibold lg:text-[12px]",
                        invGainPct >= 0 ? "text-good" : "text-bad",
                      )}
                    >
                      {invGainPct >= 0 ? "+" : ""}
                      {invGainPct.toFixed(1)}%
                    </span>
                  ) : null}
                </div>
              </Link>
            ) : (
              <Link
                to={primaryUpcoming ? primaryUpcoming.to : "/budgets"}
                className="pastel-cream press flex min-h-[126px] min-w-0 flex-col justify-between rounded-[20px] p-3 lg:min-h-[236px] lg:rounded-[22px] lg:p-5"
              >
                <div className="min-w-0">
                  <p className="figure-md truncate text-[16px] font-bold leading-tight lg:text-[22px]">
                    {mask(compactPaise(totalUpcomingPaise))}
                  </p>
                  <p className="pastel-sub mt-0.5 truncate text-[12px] lg:text-[13px]">Upcoming</p>
                </div>
                <div className="mt-3 flex items-center justify-between gap-1.5">
                  <span className="white-icon-tile grid size-8 shrink-0 place-items-center rounded-[10px] lg:size-10 lg:rounded-[13px]">
                    <Bell className="size-4" strokeWidth={2} />
                  </span>
                  <span className="pastel-sub hidden truncate text-[11px] font-medium min-[360px]:inline lg:text-[12px]">
                    {upcoming.length > 0 ? `${upcoming.length} due` : "Clear"}
                  </span>
                </div>
              </Link>
            )}

            <Link
              to="/reports"
              className="pastel-mint press flex min-h-[126px] min-w-0 flex-col justify-between rounded-[20px] p-3 lg:min-h-[236px] lg:rounded-[22px] lg:p-5"
            >
              <div className="min-w-0">
                <p className="figure-md truncate text-[16px] font-bold leading-tight lg:text-[22px]">
                  {mask(compactPaise(monthIncomePaise))}
                </p>
                <p className="pastel-sub mt-0.5 truncate text-[12px] lg:text-[13px]">Income</p>
              </div>
              <div className="mt-3 flex items-center justify-between gap-1.5">
                <span className="white-icon-tile grid size-8 shrink-0 place-items-center rounded-[10px] lg:size-10 lg:rounded-[13px]">
                  <ArrowDownLeft className="size-4" strokeWidth={2} />
                </span>
                {incomeDeltaPct !== null ? (
                  <span
                    className={cn(
                      "truncate text-[11px] font-semibold lg:text-[12px]",
                      incomeDeltaPct >= 0 ? "text-good" : "text-bad",
                    )}
                  >
                    {incomeDeltaPct >= 0 ? "+" : ""}
                    {incomeDeltaPct.toFixed(0)}%
                  </span>
                ) : (
                  <span className="pastel-sub hidden truncate text-[12px] lg:inline">This mo</span>
                )}
              </div>
            </Link>

            <Link
              to="/reports"
              className="pastel-peach press flex min-h-[126px] min-w-0 flex-col justify-between rounded-[20px] p-3 lg:min-h-[236px] lg:rounded-[22px] lg:p-5"
            >
              <div className="min-w-0">
                <p className="figure-md truncate text-[16px] font-bold leading-tight lg:text-[22px]">
                  {mask(compactPaise(monthNetExpensePaise))}
                </p>
                <p className="pastel-sub mt-0.5 truncate text-[12px] lg:text-[13px]">Expenses</p>
              </div>
              <div className="mt-3 flex items-center justify-between gap-1.5">
                <span className="white-icon-tile grid size-8 shrink-0 place-items-center rounded-[10px] lg:size-10 lg:rounded-[13px]">
                  <ArrowUpRight className="size-4" strokeWidth={2} />
                </span>
                {expenseDeltaPct !== null ? (
                  <span
                    className={cn(
                      "truncate text-[11px] font-semibold lg:text-[12px]",
                      expenseDeltaPct <= 0 ? "text-good" : "text-bad",
                    )}
                  >
                    {expenseDeltaPct >= 0 ? "+" : ""}
                    {expenseDeltaPct.toFixed(0)}%
                  </span>
                ) : (
                  <span className="pastel-sub hidden truncate text-[12px] lg:inline">Net</span>
                )}
              </div>
            </Link>
          </div>
        </section>
      </div>

      {/* Bottom Split Row: Net Surplus + Borderless Activity Table | Sleek Dark Action Card */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(270px,1fr)] lg:items-start">
        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[17px] font-semibold tracking-tight text-foreground">
              Net surplus{" "}
              <span
                className={cn(
                  "tabular-nums",
                  monthSurplusPaise > 0
                    ? "text-good"
                    : monthSurplusPaise < 0
                      ? "text-bad"
                      : "text-muted-foreground",
                )}
              >
                {mask(`${monthSurplusPaise > 0 ? "+" : ""}${formatPaise(monthSurplusPaise)}`)}
              </span>
            </h2>
            <div className="flex items-center gap-2">
              <Link
                to="/transactions"
                className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-muted"
              >
                All activity
                <ChevronRight className="size-3.5 text-muted-foreground" />
              </Link>
            </div>
          </div>

          {expensesLoading || budgetsLoading || recentTxLoading ? (
            <PanelSkeleton rows={3} />
          ) : recentTx.length > 0 ? (
            <>
              {/* Desktop borderless financial table */}
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full border-collapse text-[14px]">
                  <thead>
                    <tr className="text-left text-[12px] font-medium text-faint">
                      <th className="pb-2.5 pr-3 font-medium">Transaction</th>
                      <th className="pb-2.5 pr-3 font-medium">Account</th>
                      <th className="pb-2.5 pr-3 font-medium">Amount</th>
                      <th className="pb-2.5 pr-3 font-medium">Date</th>
                      <th className="pb-2.5 text-right font-medium"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentTx.map((tx) => {
                      const isCredit = tx.tx_type === "income" || tx.tx_type === "refund";
                      const isTransfer = tx.tx_type === "transfer";
                      const acctName = isTransfer
                        ? "Transfer"
                        : (tx.ledger_postings[0]?.financial_accounts?.name ?? "Unassigned");
                      return (
                        <tr
                          key={tx.id}
                          onClick={() => setSelectedTx(tx)}
                          className="cursor-pointer transition-colors hover:bg-muted/70"
                        >
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-3">
                              <span className="dark-icon-tile grid size-10 shrink-0 place-items-center rounded-[12px]">
                                <CategoryIcon
                                  name={
                                    tx.categories?.icon ?? tx.income_sources?.icon ?? "CircleDashed"
                                  }
                                  className="size-[18px]"
                                />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-foreground">{tx.title}</p>
                                <p className="truncate text-[12px] text-muted-foreground">
                                  {tx.categories?.name ??
                                    tx.income_sources?.name ??
                                    TX_TYPE_LABEL[tx.tx_type]}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-muted-foreground">{acctName}</td>
                          <td
                            className={cn(
                              "py-2.5 pr-3 font-semibold tabular-nums",
                              !isTransfer && isCredit && "text-good",
                              !isTransfer && !isCredit && "text-bad",
                            )}
                          >
                            {mask(
                              `${isTransfer ? "" : isCredit ? "+" : "−"}${formatPaise(Number(tx.amount_paise))}`,
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-muted-foreground">{tx.occurred_on}</td>
                          <td className="py-2.5 text-right">
                            <span className="inline-grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted">
                              <MoreVertical className="size-4" />
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile flat compact rows */}
              <ul className="divide-y divide-border lg:hidden">
                {recentTx.map((tx) => {
                  const isCredit = tx.tx_type === "income" || tx.tx_type === "refund";
                  const isTransfer = tx.tx_type === "transfer";
                  const acctName = isTransfer
                    ? "Transfer"
                    : (tx.ledger_postings[0]?.financial_accounts?.name ?? "Unassigned");
                  return (
                    <li key={tx.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedTx(tx)}
                        className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left transition-colors active:bg-muted/60"
                      >
                        <span className="dark-icon-tile grid size-10 shrink-0 place-items-center rounded-[12px]">
                          <CategoryIcon
                            name={tx.categories?.icon ?? tx.income_sources?.icon ?? "CircleDashed"}
                            className="size-[18px]"
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-medium text-foreground">
                            {tx.title}
                          </span>
                          <span className="block truncate text-[13px] text-muted-foreground">
                            {tx.occurred_on} · {acctName}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "shrink-0 text-[15px] font-semibold tabular-nums",
                            !isTransfer && isCredit && "text-good",
                            !isTransfer && !isCredit && "text-bad",
                          )}
                        >
                          {mask(
                            `${isTransfer ? "" : isCredit ? "+" : "−"}${formatPaise(Number(tx.amount_paise))}`,
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : legacyRecent.length > 0 ? (
            <ul className="divide-y divide-border">
              {legacyRecent.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => setEditingExpense(e)}
                    className="flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-muted/50"
                  >
                    <span className="dark-icon-tile grid size-10 shrink-0 place-items-center rounded-[12px]">
                      <CategoryIcon
                        name={e.categories?.icon ?? "CircleDashed"}
                        className="size-[18px]"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-foreground">
                        {e.categories?.name ?? "Other"}
                      </span>
                      <span className="block truncate text-[13px] text-muted-foreground">
                        {e.spent_on}
                        {e.note ? ` · ${e.note}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-[15px] font-semibold tabular-nums text-bad">
                      {mask(`−${formatMoney(Number(e.amount), currency)}`)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-[20px] bg-muted/60 px-5 py-8 text-center">
              <p className="text-[16px] font-semibold text-foreground">No transactions yet</p>
              <p className="mx-auto mt-1 max-w-xs text-[14px] text-muted-foreground">
                {activeAssets.length === 0
                  ? "Create a cash, bank, or wallet account to start tracking accurately."
                  : "Record your first expense, income, or transfer in seconds."}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {activeAssets.length === 0 ? (
                  <Link
                    to="/accounts"
                    className="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground"
                  >
                    <Plus className="size-4" />
                    Create account
                  </Link>
                ) : null}
                <Link
                  to="/add"
                  className="press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-background px-5 text-[14px] font-medium text-foreground hover:bg-muted"
                >
                  Record transaction
                </Link>
              </div>
            </div>
          )}
        </section>

        {/* Right Sleek Dark Feature Card — 100% genuine financial action (never promo/fake payments) */}
        <div className="space-y-4">
          <section className="dark-feature-card relative flex min-h-[212px] flex-col justify-between overflow-hidden rounded-[22px] p-6">
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-7 -right-7 size-36 opacity-20"
              viewBox="0 0 160 160"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
            >
              <rect x="28" y="34" width="106" height="68" rx="12" transform="rotate(-14 80 80)" />
              <rect x="44" y="48" width="106" height="68" rx="12" transform="rotate(-14 96 96)" />
              <rect x="60" y="62" width="106" height="68" rx="12" transform="rotate(-14 112 112)" />
            </svg>

            <div className="relative z-10">
              {primaryUpcoming ? (
                <>
                  <p className="text-[20px] font-bold leading-snug tracking-tight">
                    {primaryUpcoming.label}
                  </p>
                  <p className="dark-feature-sub mt-2 text-[14px] leading-relaxed">
                    {mask(formatPaise(primaryUpcoming.amountPaise))} · Due {primaryUpcoming.date}
                    {primaryUpcoming.minDuePaise > 0
                      ? ` · Min ${mask(formatPaise(primaryUpcoming.minDuePaise))}`
                      : ""}
                    {primaryUpcoming.isOverdue ? " · Overdue" : ""}
                  </p>
                </>
              ) : isGuest && allActiveTx.length >= 2 ? (
                <>
                  <p className="text-[20px] font-bold leading-snug tracking-tight">
                    Keep your records safe
                  </p>
                  <p className="dark-feature-sub mt-2 text-[14px] leading-relaxed">
                    Link your Google account anytime so your guest ledger never clears with browser
                    storage.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[20px] font-bold leading-snug tracking-tight">
                    Record in seconds
                  </p>
                  <p className="dark-feature-sub mt-2 text-[14px] leading-relaxed">
                    Log expenses, income, or transfers — saved offline automatically if you lose
                    signal.
                  </p>
                </>
              )}
            </div>

            <div className="relative z-10 mt-5">
              {primaryUpcoming ? (
                <Link
                  to={primaryUpcoming.to}
                  className="dark-feature-cta press inline-flex min-h-10 items-center rounded-full px-5 text-[13px] font-semibold"
                >
                  {primaryUpcoming.cta}
                </Link>
              ) : isGuest && allActiveTx.length >= 2 ? (
                <button
                  type="button"
                  onClick={() => void upgradeWithGoogle()}
                  className="dark-feature-cta press inline-flex min-h-10 items-center gap-1.5 rounded-full px-5 text-[13px] font-semibold"
                >
                  <Sparkles className="size-3.5" />
                  Save with Google
                </button>
              ) : (
                <Link
                  to="/add"
                  className="dark-feature-cta press inline-flex min-h-10 items-center gap-1.5 rounded-full px-5 text-[13px] font-semibold"
                >
                  <Plus className="size-4" />
                  Add transaction
                </Link>
              )}
            </div>
          </section>

          {/* Compact upcoming list if more than 1 upcoming bill/EMI */}
          {upcoming.length > 1 ? (
            <div className="divide-y divide-border rounded-[16px] bg-muted/50 px-4">
              {upcoming.slice(1, 4).map((u) => (
                <Link
                  key={u.id}
                  to={u.to}
                  className="flex min-h-12 items-center justify-between gap-2 py-2.5 text-[14px]"
                >
                  <span className="truncate font-medium">{u.label}</span>
                  <span className="shrink-0 text-[13px] text-muted-foreground">{u.date}</span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {mask(formatPaise(u.amountPaise))}
                  </span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {/* Clear Financial Position Summary (shown when user has cards, loans, receivables, or investments) */}
      {hasExtended ? (
        <section className="rounded-[20px] bg-muted/50 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-muted-foreground">
                {invMV > 0 ? "Complete net worth" : "Tracked net financial position"}
              </p>
              <p className="figure-xl mt-1 text-[26px] tabular-nums lg:text-[30px]">
                {mask(formatPaise(headlineNet))}
              </p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                Assets + receivables − liabilities across recorded accounts. Excludes credit limits
                and unredeemed reward points.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {modules.cards ? (
                <Link
                  to="/cards"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-background px-3.5 text-[13px] font-medium hover:bg-muted"
                >
                  <CreditCard className="size-4" />
                  Cards
                </Link>
              ) : null}
              {modules.loans ? (
                <Link
                  to="/loans"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-background px-3.5 text-[13px] font-medium hover:bg-muted"
                >
                  <HandCoins className="size-4" />
                  Loans
                </Link>
              ) : null}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl bg-background p-3.5">
              <p className="text-[13px] text-muted-foreground">Card outstanding</p>
              <p className="mt-1 text-[16px] font-semibold tabular-nums">
                {mask(formatPaise(cardOwed))}
              </p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">
                {totalLimit > 0
                  ? `${mask(formatPaise(availableCreditPaise))} available (${formatUtilizationPct(utilBps)} used)`
                  : cardCredit > 0
                    ? `${mask(formatPaise(cardCredit))} overpaid credit`
                    : "No credit limit set"}
              </p>
            </div>
            <div className="rounded-xl bg-background p-3.5">
              <p className="text-[13px] text-muted-foreground">Loan principal</p>
              <p className="mt-1 text-[16px] font-semibold tabular-nums">
                {mask(formatPaise(loanOwed))}
              </p>
            </div>
            <div className="rounded-xl bg-background p-3.5">
              <p className="text-[13px] text-muted-foreground">Other debts</p>
              <p className="mt-1 text-[16px] font-semibold tabular-nums">
                {mask(formatPaise(otherPayable))}
              </p>
            </div>
            <div className="rounded-xl bg-background p-3.5">
              <p className="text-[13px] text-muted-foreground">Receivables</p>
              <p className="mt-1 text-[16px] font-semibold text-good tabular-nums">
                {mask(formatPaise(receivables))}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* Accounts quick strip */}
      {modules.accounts && activeAssets.length > 0 ? (
        <section>
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-[17px] font-semibold tracking-tight">Accounts</h2>
            <Link
              to="/accounts"
              className="inline-flex min-h-8 items-center gap-0.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
            >
              Manage
              <ChevronRight className="size-4" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {activeAssets.slice(0, 6).map((a) => (
              <Link
                key={a.id}
                to="/transactions"
                search={{ account: a.id! }}
                className="flex min-h-[58px] items-center justify-between gap-3 rounded-2xl bg-muted/60 px-4 py-3 transition-colors hover:bg-muted"
              >
                <span className="truncate text-[15px] font-medium text-foreground">{a.name}</span>
                <span className="shrink-0 text-[15px] font-semibold tabular-nums">
                  {mask(formatPaise(Number(a.current_balance_paise ?? 0)))}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Budgets (when enabled & configured) */}
      {modules.budgets && budgetRows.length > 0 ? (
        <section>
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-[17px] font-semibold tracking-tight">Budgets</h2>
            <Link
              to="/budgets"
              className="inline-flex min-h-8 items-center gap-0.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
            >
              Edit limits
              <ChevronRight className="size-4" />
            </Link>
          </div>
          <div className="rounded-2xl bg-muted/40 px-4">
            {budgetRows.slice(0, 5).map((r, i) => (
              <BudgetBar
                key={r.category.id}
                name={r.category.name}
                icon={r.category.icon}
                spent={r.spent}
                limit={r.limit}
                currency={currency}
                delay={i * 40}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Plan to buy */}
      {modules.wishlist ? <WishlistDashboardCard userId={user?.id} currency={currency} /> : null}

      {modules.insights ? <AiChatPanel /> : null}
      <ReceiptScanner />

      {/* Mobile quick-action bar fallback links (keeps /add transfer/reports 1 tap away) */}
      <div className="grid grid-cols-2 gap-2.5 sm:hidden">
        <Link
          to="/add"
          className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-primary text-[14px] font-medium text-primary-foreground"
        >
          <ArrowLeftRight className="size-4" />
          New transfer
        </Link>
        <Link
          to="/reports"
          className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-border bg-background text-[14px] font-medium text-foreground"
        >
          View reports
        </Link>
      </div>

      <EditExpenseDialog
        expense={editingExpense}
        open={Boolean(editingExpense)}
        onOpenChange={(open) => !open && setEditingExpense(null)}
        currency={currency}
      />

      <TransactionDialog
        transaction={selectedTx}
        open={Boolean(selectedTx)}
        onOpenChange={(o) => !o && setSelectedTx(null)}
        userId={user?.id}
      />
    </div>
  );
}

function BalanceSparkline({
  points,
  hidden,
}: {
  points: { date: string; value: number }[];
  hidden: boolean;
}) {
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const W = 400;
  const H = 84;
  const padY = 14;
  const coords = points.map((p, idx) => {
    const x = (idx / Math.max(1, points.length - 1)) * (W - 20) + 10;
    const y = H - 8 - ((p.value - min) / span) * (H - padY - 12);
    return { x, y, ...p };
  });
  const line = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1]!;
  const area = `M ${coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" L ")} L ${last.x.toFixed(1)},${H} L ${coords[0]!.x.toFixed(1)},${H} Z`;

  return (
    <div className="relative">
      <div
        className="absolute right-1 top-0 rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums"
        style={{ background: "var(--dark-card)", color: "var(--dark-card-fg)" }}
      >
        {hidden ? "••••••" : formatPaise(last.value)}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-[76px] w-full lg:h-[88px]"
        role="img"
        aria-label="Actual liquid balance trend from recorded transactions"
      >
        <path d={area} fill="var(--p-blue-line)" fillOpacity="0.16" />
        <polyline
          points={line}
          fill="none"
          stroke="var(--p-blue-line)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1={last.x}
          y1={last.y}
          x2={last.x}
          y2={H}
          stroke="var(--p-blue-line)"
          strokeDasharray="3 3"
          strokeWidth="1"
          opacity="0.6"
        />
        <circle cx={last.x} cy={last.y} r="4.5" fill="var(--p-blue-line)" />
      </svg>
    </div>
  );
}
