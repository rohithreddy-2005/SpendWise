import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CreditCard,
  Flame,
  HandCoins,
  Landmark,
  PiggyBank,
  Scale,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { AiChatPanel } from "@/components/AiChatPanel";
import { AppShell } from "@/components/AppShell";
import { BadgeShelf } from "@/components/BadgeShelf";
import { BudgetBar } from "@/components/BudgetBar";
import { CategoryIcon } from "@/components/CategoryIcon";
import { EditExpenseDialog } from "@/components/EditExpenseDialog";
import { OnboardingDialog } from "@/components/OnboardingDialog";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import { ReceiptScanner } from "@/components/ReceiptScanner";
import { TransactionDialog } from "@/components/TransactionDialog";
import { WishlistDashboardCard } from "@/components/WishlistDashboardCard";
import { useSession } from "@/hooks/useSession";
import {
  DEFAULT_USER_PREFERENCES,
  useSaveUserPreferences,
  useUserPreferences,
} from "@/lib/preferences";
import {
  useBudgets,
  useCategories,
  useGamification,
  useProfile,
  useRecentExpenses,
  type ExpenseWithCategory,
} from "@/lib/data";
import { useCreditCards } from "@/lib/cards";
import { useCompleteNetWorth } from "@/lib/investments";
import { formatUtilizationPct, computeUtilizationBps } from "@/lib/finance-math";
import {
  TX_TYPE_LABEL,
  useAccounts,
  useLedgerSummary,
  useLedgerTransactions,
  useNetWorthSummary,
  useRefundsRange,
  type LedgerTransactionDetail,
} from "@/lib/ledger";
import { useLoans } from "@/lib/loans";
import { formatPaise, monthStartISO, sumPaise } from "@/lib/money";
import {
  addMonths,
  budgetTone,
  daysInMonth,
  formatMoney,
  loggingStreak,
  monthKey,
  monthLabel,
  monthStart,
  pct,
  TIER_CLASS,
  TIERS,
  tierProgress,
  TONE_TEXT,
  tierFor,
  toISODate,
} from "@/lib/spendwise";
import { useCountUp } from "@/lib/motion";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Your month — SpendItWise" },
      {
        name: "description",
        content:
          "Available balances, monthly income, net expenses, surplus, budgets, and quick transaction logging in one calm view.",
      },
      { property: "og:title", content: "Your month — SpendItWise" },
      {
        property: "og:description",
        content: "Month-to-date spending, budget status and savings at a glance.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <AppShell title="Home">
      <Dashboard />
    </AppShell>
  ),
});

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
  const { data: game } = useGamification(user?.id);
  const {
    data: accounts = [],
    isError: accountsError,
    refetch: refetchAccounts,
  } = useAccounts(user?.id);
  const { data: ledgerSummary } = useLedgerSummary(user?.id, monthStartISO());
  const { data: netWorth } = useNetWorthSummary(user?.id);
  const { data: completeNetWorth } = useCompleteNetWorth(user?.id);
  const { data: creditCards = [] } = useCreditCards(user?.id);
  const { data: loans = [] } = useLoans(user?.id);
  const { data: recentTx = [], isLoading: recentTxLoading } = useLedgerTransactions(user?.id, {
    limit: 6,
    status: "active",
  });
  const { data: monthRefunds = [] } = useRefundsRange(user?.id, monthStartISO());
  const { data: prefs, isFetched: prefsFetched } = useUserPreferences(user?.id);
  const savePrefs = useSaveUserPreferences(user?.id);
  const resolvedPrefs = prefs ?? DEFAULT_USER_PREFERENCES;
  const modules = resolvedPrefs.enabled_modules;

  const [selectedTx, setSelectedTx] = useState<LedgerTransactionDetail | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);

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
  const monthIncomePaise = Number(ledgerSummary?.income_paise ?? 0);
  const monthNetExpensePaise = Number(ledgerSummary?.net_expense_paise ?? 0);
  const monthSurplusPaise = Number(ledgerSummary?.surplus_paise ?? 0);

  const [bannerDismissed, setBannerDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    const dismissedAt = localStorage.getItem("spendwise_guest_banner_dismissed");
    if (!dismissedAt) return false;
    const elapsed = Date.now() - Number(dismissedAt);
    return elapsed < 3 * 24 * 60 * 60 * 1000; // 3 days in ms
  });

  function dismissBanner() {
    if (typeof window !== "undefined") {
      localStorage.setItem("spendwise_guest_banner_dismissed", Date.now().toString());
    }
    setBannerDismissed(true);
  }

  const showGuestBanner = Boolean(isGuest && expenses.length >= 3 && !bannerDismissed);
  const showOnboardingPrompt = Boolean(
    user &&
    prefsFetched &&
    !resolvedPrefs.onboarding_completed &&
    !resolvedPrefs.onboarding_dismissed,
  );
  const [editingExpense, setEditingExpense] = useState<ExpenseWithCategory | null>(null);

  const currency = profile?.currency ?? "INR";
  const thisMonth = monthKey();
  const nextMonth = toISODate(addMonths(monthStart(), 1));
  const lastMonth = toISODate(addMonths(monthStart(), -1));

  const stats = useMemo(() => {
    const inMonth = expenses.filter((e) => e.spent_on >= thisMonth && e.spent_on < nextMonth);
    const prev = expenses.filter((e) => e.spent_on >= lastMonth && e.spent_on < thisMonth);
    const total = inMonth.reduce((s, e) => s + Number(e.amount), 0);
    const prevTotal = prev.reduce((s, e) => s + Number(e.amount), 0);

    const byCategory = new Map<string, number>();
    for (const e of inMonth) {
      byCategory.set(e.category_id, (byCategory.get(e.category_id) ?? 0) + Number(e.amount));
    }
    const refundedPaise = monthRefunds.reduce((s, r) => s + Number(r.amount_paise), 0);
    for (const r of monthRefunds) {
      if (r.expense_category_id) {
        byCategory.set(
          r.expense_category_id,
          Math.max(0, (byCategory.get(r.expense_category_id) ?? 0) - Number(r.amount_paise) / 100),
        );
      }
    }
    const netTotal = Math.max(0, total - refundedPaise / 100);

    const limitTotal = budgets.reduce((s, b) => s + Number(b.limit_amount), 0);
    const streak = loggingStreak(expenses.map((e) => e.spent_on));
    const totalPoints = 0;

    const rows = categories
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

    const change = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null;

    const today = new Date();
    const dayOfMonth = today.getDate();
    const days = daysInMonth(today);
    const dailyAverage = netTotal / dayOfMonth;
    const projected = dailyAverage * days;
    const saved = Math.max(0, limitTotal - netTotal);
    const pace = limitTotal > 0 ? (limitTotal / days) * dayOfMonth : 0;
    const onPace = limitTotal > 0 ? netTotal <= pace : null;
    const overCount = rows.filter((r) => r.limit > 0 && r.spent >= r.limit).length;
    const warnCount = rows.filter(
      (r) => r.limit > 0 && r.spent < r.limit && pct(r.spent, r.limit) >= 80,
    ).length;

    return {
      inMonth,
      total: netTotal,
      prevTotal,
      limitTotal,
      streak,
      totalPoints,
      rows,
      change: prevTotal > 0 ? ((netTotal - prevTotal) / prevTotal) * 100 : null,
      dailyAverage,
      projected,
      saved,
      onPace,
      overCount,
      warnCount,
      daysLeft: days - dayOfMonth,
    };
  }, [expenses, budgets, categories, monthRefunds, thisMonth, nextMonth, lastMonth]);

  const totalPoints = game?.points ?? stats.totalPoints;
  const streak = game?.streak ?? stats.streak;
  const tier = tierFor(totalPoints);
  const tierPct = tierProgress(totalPoints);
  const animatedPoints = useCountUp(totalPoints, 900);
  const animatedTotal = useCountUp(stats.total, 1000);
  const animatedSaved = useCountUp(stats.saved, 1000);
  const recent = stats.inMonth.slice(0, 6);
  const budgetUsed = stats.limitTotal > 0 ? Math.min(100, pct(stats.total, stats.limitTotal)) : 0;
  const overallTone = budgetTone(stats.total, stats.limitTotal);

  return (
    <div className="space-y-7 pb-4">
      {expensesError || budgetsError || accountsError ? (
        <QueryErrorBanner
          message="Couldn't refresh your latest spending data. Check your connection and retry."
          onRetry={() => {
            if (expensesError) void refetchExpenses();
            if (budgetsError) void refetchBudgets();
            if (accountsError) void refetchAccounts();
          }}
        />
      ) : null}
      {/* Guest save data banner */}
      {showGuestBanner ? (
        <div className="rise-in flex items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-4 shadow-sm">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-primary">
              <Sparkles className="size-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">Save your data permanently</p>
              <p className="truncate text-xs text-muted-foreground">
                You've logged {expenses.length} expenses as a guest. Create an account so your data
                isn't lost.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => upgradeWithGoogle()}
              className="press rounded-xl bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
            >
              Save with Google
            </button>
            <button
              type="button"
              onClick={dismissBanner}
              aria-label="Dismiss banner for 3 days"
              className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Non-blocking personalization prompt for new users */}
      {showOnboardingPrompt ? (
        <div className="rise-in flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3.5 shadow-jar">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Personalize SpendItWise</p>
            <p className="text-xs text-muted-foreground">
              Pick your goals and visible modules in 2 quick steps — nothing is locked or paid.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="press rounded-xl bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground"
            >
              Personalize
            </button>
            <button
              type="button"
              aria-label="Dismiss personalization prompt"
              onClick={() => void savePrefs.mutateAsync({ onboarding_dismissed: true })}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Hero: monthly spending */}
      <section className="rise-in panel relative overflow-hidden px-5 py-6 sm:px-7 sm:py-7">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-gold/12 blur-3xl"
        />
        <div className="relative grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
          <div className="min-w-0">
            <p className="label-meta text-muted-foreground">
              {monthLabel(monthStart())} · spent to date
            </p>
            <p className="figure-xl mt-2.5 text-[clamp(2.75rem,13vw,4rem)] leading-none">
              {formatMoney(animatedTotal, currency)}
            </p>
            <p className="mt-2.5 flex items-center gap-1.5 text-sm text-muted-foreground">
              {stats.change === null ? (
                <span>First month of tracking — no comparison yet.</span>
              ) : stats.change <= 0 ? (
                <>
                  <TrendingDown className="size-4 shrink-0 text-good" strokeWidth={2} />
                  <span className="text-good">
                    Down {Math.abs(Math.round(stats.change))}% vs last month
                  </span>
                </>
              ) : (
                <>
                  <TrendingUp className="size-4 shrink-0 text-warn" strokeWidth={2} />
                  <span className="text-warn">Up {Math.round(stats.change)}% vs last month</span>
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            {modules.rewards ? (
              <>
                <span
                  className={cn(
                    "glow-pulse inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[11px] font-medium ring-1 ring-gold/35",
                    TIER_CLASS[tier.name],
                  )}
                >
                  <Sparkles className="size-3.5" strokeWidth={2} />
                  {Math.round(animatedPoints)} · {tier.name}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 font-mono text-[11px] text-muted-foreground shadow-jar">
                  <Flame
                    className={cn("size-3.5", streak > 0 && "flame-flicker text-warn")}
                    strokeWidth={2}
                  />
                  {streak}d
                </span>
              </>
            ) : null}
          </div>
        </div>

        {/* Budget status */}
        {stats.limitTotal > 0 ? (
          <div className="relative mt-6">
            <div className="flex items-baseline justify-between gap-3">
              <span className="label-meta text-muted-foreground">Budget used</span>
              <span className={cn("font-mono text-xs tabular-nums", TONE_TEXT[overallTone])}>
                {Math.round(budgetUsed)}% of {formatMoney(stats.limitTotal, currency)}
              </span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted inset-shadow-sm">
              <div
                className={cn(
                  "liquid-fill h-full rounded-full",
                  overallTone === "bad"
                    ? "bg-bad"
                    : overallTone === "warn"
                      ? "bg-warn"
                      : "bg-primary",
                )}
                style={{ width: `${budgetUsed}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {stats.onPace
                ? `On pace with ${stats.daysLeft} day${stats.daysLeft === 1 ? "" : "s"} left · projected ${formatMoney(stats.projected, currency, true)}`
                : `Running ahead of pace · projected ${formatMoney(stats.projected, currency, true)} by month end`}
              {stats.overCount > 0
                ? ` · ${stats.overCount} jar${stats.overCount === 1 ? "" : "s"} over`
                : stats.warnCount > 0
                  ? ` · ${stats.warnCount} nearing the limit`
                  : ""}
            </p>
          </div>
        ) : (
          <Link
            to="/budgets"
            className="press relative mt-6 flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-dashed border-border px-4 py-3 text-sm"
          >
            <span className="text-muted-foreground">Set monthly limits to track budget status</span>
            <ArrowRight className="size-4 shrink-0 text-primary" />
          </Link>
        )}
      </section>

      {/* Unified Ledger Financial Snapshot (above the fold) */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link to="/accounts" className="panel press px-4 py-4">
          <p className="label-meta flex items-center gap-1.5 text-muted-foreground">
            <Landmark className="size-3.5 text-primary" />
            Available money
          </p>
          <p className="figure-md mt-2 text-2xl tabular-nums">{formatPaise(availablePaise)}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {activeAssets.length} active account{activeAssets.length === 1 ? "" : "s"}
            {archivedAssetPaise !== 0 ? " · +archived" : ""}
          </p>
        </Link>

        <div className="panel px-4 py-4">
          <p className="label-meta flex items-center gap-1.5 text-muted-foreground">
            <ArrowDownLeft className="size-3.5 text-good" />
            Monthly income
          </p>
          <p className="figure-md mt-2 text-2xl text-good tabular-nums">
            {formatPaise(monthIncomePaise)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Excl. opening &amp; transfers</p>
        </div>

        <div className="panel px-4 py-4">
          <p className="label-meta flex items-center gap-1.5 text-muted-foreground">
            <ArrowUpRight className="size-3.5 text-muted-foreground" />
            Monthly expenses
          </p>
          <p className="figure-md mt-2 text-2xl tabular-nums">
            {formatPaise(monthNetExpensePaise)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Net after refunds</p>
        </div>

        <div className="panel px-4 py-4">
          <p className="label-meta flex items-center gap-1.5 text-muted-foreground">
            <ArrowLeftRight className="size-3.5 text-primary" />
            Monthly surplus
          </p>
          <p
            className={cn(
              "figure-md mt-2 text-2xl tabular-nums",
              monthSurplusPaise < 0 ? "text-bad" : monthSurplusPaise > 0 ? "text-good" : "",
            )}
          >
            {formatPaise(monthSurplusPaise)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Income − Expenses</p>
        </div>
      </section>

      {/* Tracked Financial Position (always reflects ALL recorded balances even when modules are hidden) */}
      {(() => {
        const cardOwed =
          Number(netWorth?.card_owed_paise ?? 0) + Number(netWorth?.archived_card_owed_paise ?? 0);
        const cardCredit = Number(netWorth?.card_credit_paise ?? 0);
        const loanOwed = Number(netWorth?.loan_owed_paise ?? 0);
        const otherPayable = Number(netWorth?.other_payable_paise ?? 0);
        const receivables = Number(netWorth?.receivables_paise ?? 0);
        const totalLimit = Number(netWorth?.total_credit_limit_paise ?? 0);
        const utilBps = computeUtilizationBps(Number(netWorth?.card_owed_paise ?? 0), totalLimit);
        const invMV = Number(completeNetWorth?.investment_market_value_paise ?? 0);
        const hasInv = invMV > 0 || modules.investments;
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
          hasInv;
        const upcoming = [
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
              to: "/cards" as const,
            })),
          ...loans
            .filter((l) => l.loan_status === "active" && l.next_due_date)
            .map((l) => ({
              id: `loan-${l.account_id}`,
              label: `${l.name} (${l.direction === "lent" ? "receivable" : "due"})`,
              date: l.next_due_date!,
              amountPaise: Number(l.next_installment_paise ?? l.remaining_principal_paise ?? 0),
              to: "/loans" as const,
            })),
        ]
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(0, 4);

        if (!hasExtended && !modules.cards && !modules.loans) return null;

        return (
          <section className="panel space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="label-meta flex items-center gap-1.5 text-muted-foreground">
                  <Scale className="size-3.5 text-primary" />
                  {invMV > 0 ? "Complete net worth" : "Tracked net financial position"}
                </p>
                <p className="figure-xl mt-1.5 text-3xl tabular-nums">{formatPaise(headlineNet)}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {invMV > 0
                    ? `Includes ${formatPaise(invMV)} manual investment value. Excludes unredeemed reward points.`
                    : "Assets + receivables − liabilities across all recorded accounts. Excludes investments and unredeemed reward points (not complete net worth)."}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {modules.cards ? (
                  <Link
                    to="/cards"
                    className="press inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    <CreditCard className="size-3.5 text-primary" />
                    Cards
                  </Link>
                ) : null}
                {modules.loans ? (
                  <Link
                    to="/loans"
                    className="press inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    <HandCoins className="size-3.5 text-primary" />
                    Loans &amp; debts
                  </Link>
                ) : null}
              </div>
            </div>

            {hasExtended ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                  <p className="text-[11px] text-muted-foreground">Card outstanding</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatPaise(cardOwed)}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {totalLimit > 0
                      ? `${formatUtilizationPct(utilBps)} of ${formatPaise(totalLimit)} limit`
                      : cardCredit > 0
                        ? `${formatPaise(cardCredit)} credit balance`
                        : "No card limit set"}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                  <p className="text-[11px] text-muted-foreground">Loan principal owed</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatPaise(loanOwed)}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                  <p className="text-[11px] text-muted-foreground">Other debts payable</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatPaise(otherPayable)}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                  <p className="text-[11px] text-muted-foreground">Owed to you</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-good tabular-nums">
                    {formatPaise(receivables)}
                  </p>
                </div>
              </div>
            ) : null}

            {(modules.cards || modules.loans) && upcoming.length > 0 ? (
              <div className="border-t border-border pt-3">
                <p className="label-meta mb-2 text-muted-foreground">Upcoming payments</p>
                <div className="space-y-1.5">
                  {upcoming.map((u) => (
                    <Link
                      key={u.id}
                      to={u.to}
                      className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs transition-colors hover:bg-muted/60"
                    >
                      <span className="truncate font-medium">{u.label}</span>
                      <span className="shrink-0 font-mono text-muted-foreground">{u.date}</span>
                      <span className="shrink-0 font-mono font-semibold tabular-nums">
                        {formatPaise(u.amountPaise)}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        );
      })()}

      {/* Accounts strip */}
      {modules.accounts && activeAssets.length > 0 ? (
        <section>
          <SectionHead title="Accounts" href="/accounts" action="Manage" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeAssets.slice(0, 6).map((a) => (
              <Link
                key={a.id}
                to="/transactions"
                search={{ account: a.id! }}
                className="panel press flex items-center justify-between gap-3 px-4 py-3"
              >
                <span className="truncate text-sm font-medium">{a.name}</span>
                <span className="font-mono text-sm font-semibold tabular-nums">
                  {formatPaise(Number(a.current_balance_paise ?? 0))}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Savings + daily average */}
      <section className="grid grid-cols-2 gap-3">
        <div className="panel rise-in flex flex-col justify-between px-4 py-4">
          <div className="flex items-center gap-2 text-muted-foreground">
            <PiggyBank className="size-4 shrink-0 text-good" strokeWidth={2} />
            <span className="label-meta truncate">Saved so far</span>
          </div>
          <p className="figure-md mt-3 text-[26px] leading-none text-good sm:text-[30px]">
            {formatMoney(animatedSaved, currency)}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="liquid-fill h-full rounded-full bg-good"
              style={{
                width: `${stats.limitTotal > 0 ? Math.min(100, pct(stats.saved, stats.limitTotal)) : 0}%`,
                animationDelay: "120ms",
              }}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {stats.limitTotal > 0 ? "Left inside your limits" : "Set budgets to track savings"}
          </p>
        </div>

        <div className="panel rise-in flex flex-col justify-between px-4 py-4">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Sparkles className="size-4 shrink-0 text-gold" strokeWidth={2} />
            <span className="label-meta truncate">Daily average</span>
          </div>
          <p className="figure-md mt-3 text-[26px] leading-none sm:text-[30px]">
            {formatMoney(stats.dailyAverage, currency)}
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="liquid-fill h-full rounded-full bg-gold"
              style={{
                width: `${stats.limitTotal > 0 ? Math.min(100, pct(stats.projected, stats.limitTotal)) : 0}%`,
                animationDelay: "200ms",
              }}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {stats.inMonth.length} entr{stats.inMonth.length === 1 ? "y" : "ies"} this month
          </p>
        </div>
      </section>

      {/* Recent activity */}
      <section>
        <SectionHead title="Recent activity" href="/transactions" action="All transactions" />
        {expensesLoading || budgetsLoading || recentTxLoading ? (
          <PanelSkeleton rows={3} />
        ) : recentTx.length > 0 ? (
          <ul className="panel divide-y divide-border/60 overflow-hidden">
            {recentTx.map((tx) => {
              const isCredit = tx.tx_type === "income" || tx.tx_type === "refund";
              const isTransfer = tx.tx_type === "transfer";
              const acctName = isTransfer
                ? "Transfer"
                : (tx.ledger_postings[0]?.financial_accounts?.name ?? "Unassigned");
              return (
                <li
                  key={tx.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedTx(tx)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter" || ev.key === " ") {
                      ev.preventDefault();
                      setSelectedTx(tx);
                    }
                  }}
                  className="flex cursor-pointer items-center gap-3.5 px-4 py-3 transition-colors hover:bg-muted/40 focus:bg-muted/40 focus:outline-none"
                >
                  <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                    <CategoryIcon
                      name={tx.categories?.icon ?? tx.income_sources?.icon ?? "CircleDashed"}
                      className="size-4"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{tx.title}</p>
                    <p className="truncate font-mono text-[11px] text-faint">
                      {tx.occurred_on} · {TX_TYPE_LABEL[tx.tx_type]} · {acctName}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "font-mono text-sm tabular-nums",
                      !isTransfer && isCredit && "text-good",
                    )}
                  >
                    {isTransfer ? "" : isCredit ? "+" : "-"}
                    {formatPaise(Number(tx.amount_paise))}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : recent.length === 0 ? (
          <EmptyCard
            title="Nothing logged this month"
            body="Two taps: pick a category, punch in the amount."
            href="/add"
            cta="Add an expense"
          />
        ) : (
          <ul className="panel divide-y divide-border/60 overflow-hidden">
            {recent.map((e) => (
              <li
                key={e.id}
                role="button"
                tabIndex={0}
                onClick={() => setEditingExpense(e)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    setEditingExpense(e);
                  }
                }}
                className="flex cursor-pointer items-center gap-3.5 px-4 py-3 transition-colors hover:bg-muted/40 focus:bg-muted/40 focus:outline-none"
              >
                <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                  <CategoryIcon name={e.categories?.icon ?? "CircleDashed"} className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-medium">{e.categories?.name ?? "Other"}</p>
                    {e.is_demo ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                        demo
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate font-mono text-[11px] text-faint">
                    {e.spent_on}
                    {e.note ? ` · ${e.note}` : ""}
                  </p>
                </div>
                <span className="font-mono text-sm tabular-nums">
                  {formatMoney(Number(e.amount), currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Budget jars */}
      {modules.budgets ? (
        <section>
          <SectionHead title="Budget jars" href="/budgets" action="Set limits" />
          {stats.rows.length === 0 ? (
            <EmptyCard
              title="No budgets yet"
              body="Set a monthly limit per category and the jars will start filling as you log."
              href="/budgets"
              cta="Set your first budget"
            />
          ) : (
            <div className="panel rise-in px-4">
              {stats.rows.slice(0, 6).map((r, i) => (
                <BudgetBar
                  key={r.category.id}
                  name={r.category.name}
                  icon={r.category.icon}
                  spent={r.spent}
                  limit={r.limit}
                  currency={currency}
                  delay={i * 60}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* Plan to buy */}
      {modules.wishlist ? <WishlistDashboardCard userId={user?.id} currency={currency} /> : null}

      {modules.insights ? <AiChatPanel /> : null}
      <ReceiptScanner />

      {/* Rewards: tier progress + achievements */}
      {modules.rewards ? (
        <section className="space-y-3">
          <SectionHead title="Rewards" href="/profile" action="Profile" />
          <div className="panel rise-in px-4 py-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="label-meta text-muted-foreground">{tier.name} tier</span>
              <span className="font-mono text-[11px] tabular-nums text-faint">
                {tier.next === null
                  ? "Top tier reached"
                  : `${tier.next - totalPoints} pts to ${TIERS[TIERS.findIndex((t) => t.name === tier.name) + 1]?.name}`}
              </span>
            </div>
            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-muted inset-shadow-sm">
              <div
                className="liquid-fill h-full rounded-full bg-gold"
                style={{ width: `${tierPct}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Points are awarded automatically: 10 for logging a day, 50 at a 7-day streak, 200 at
              30 days, 150 for finishing a month inside your limits.
            </p>
          </div>
          <BadgeShelf earned={game?.badges ?? []} />
        </section>
      ) : null}

      {/* Edit Expense Dialog */}
      <EditExpenseDialog
        expense={editingExpense}
        open={!!editingExpense}
        onOpenChange={(open) => !open && setEditingExpense(null)}
        currency={currency}
      />

      <TransactionDialog
        transaction={selectedTx}
        open={Boolean(selectedTx)}
        onOpenChange={(o) => !o && setSelectedTx(null)}
        userId={user?.id}
      />

      <OnboardingDialog
        open={onboardingOpen}
        onOpenChange={setOnboardingOpen}
        userId={user?.id}
        initialPreferences={resolvedPrefs}
      />
    </div>
  );
}

function SectionHead({ title, href, action }: { title: string; href: string; action: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="font-display text-[17px] font-semibold">{title}</h2>
      <Link
        to={href}
        className="press inline-flex shrink-0 items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-primary"
      >
        {action}
        <ArrowRight className="size-3" />
      </Link>
    </div>
  );
}

function EmptyCard({
  title,
  body,
  href,
  cta,
}: {
  title: string;
  body: string;
  href: string;
  cta: string;
}) {
  return (
    <div className="rounded-3xl border border-dashed border-border bg-surface px-5 py-8 text-center shadow-jar">
      <p className="font-display text-base font-semibold">{title}</p>
      <p className="mx-auto mt-1.5 max-w-xs text-sm text-muted-foreground">{body}</p>
      <Link
        to={href}
        className="press mt-4 inline-flex min-h-11 items-center rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-jar"
      >
        {cta}
      </Link>
    </div>
  );
}
