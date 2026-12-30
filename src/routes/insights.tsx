import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { Lightbulb, ShieldCheck, TrendingUp } from "lucide-react";
import { AppShell, PageTitle } from "@/components/AppShell";
import { AiCoachPanel } from "@/components/AiCoachPanel";
import { QueryErrorBanner } from "@/components/QueryState";
import { useSession } from "@/hooks/useSession";
import { useRefundsRange } from "@/lib/ledger";
import { useBudgets, useCategories, useRecentExpenses, useWishlistItems } from "@/lib/data";
import {
  addMonths,
  buildInsights,
  formatMoney,
  monthKey,
  monthStart,
  netSpentByCategory,
  pct,
  sortWishlistItems,
  toISODate,
  type Insight,
} from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/insights")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Insights — SpendItWise" },
      {
        name: "description",
        content:
          "Gentle, rule-based nudges about your spending: category spikes, health-risk purchases and the habits that are quietly working.",
      },
      { property: "og:title", content: "Insights — SpendItWise" },
      {
        property: "og:description",
        content: "Personalised nudges based on how this month compares with last.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Insights">
      <Insights />
    </AppShell>
  ),
});

const TONE_STYLE: Record<Insight["tone"], string> = {
  positive: "border-good/30 bg-good/8",
  watch: "border-warn/35 bg-warn/10",
  info: "border-border bg-surface",
};

const TONE_ICON: Record<Insight["tone"], typeof Lightbulb> = {
  positive: ShieldCheck,
  watch: TrendingUp,
  info: Lightbulb,
};

function Insights() {
  const { user } = useSession();
  const { data: categories = [] } = useCategories();
  const {
    data: expenses = [],
    isError: expensesError,
    refetch: refetchExpenses,
  } = useRecentExpenses(user?.id);
  const lastMonthStart = toISODate(addMonths(monthStart(), -1));
  const { data: refunds = [] } = useRefundsRange(user?.id, lastMonthStart);
  const {
    data: budgets = [],
    isError: budgetsError,
    refetch: refetchBudgets,
  } = useBudgets(user?.id);
  const {
    data: wishlist = [],
    isError: wishlistError,
    refetch: refetchWishlist,
  } = useWishlistItems(user?.id, "planned");
  const currency = "INR";

  const { insights, atRisk } = useMemo(() => {
    const thisMonth = monthKey();
    const lastMonth = toISODate(addMonths(monthStart(), -1));

    const thisMonthSpent = netSpentByCategory(
      expenses.filter((e) => e.spent_on >= thisMonth),
      refunds.filter((r) => r.occurred_on >= thisMonth),
    );
    const lastMonthSpent = netSpentByCategory(
      expenses.filter((e) => e.spent_on >= lastMonth && e.spent_on < thisMonth),
      refunds.filter((r) => r.occurred_on >= lastMonth && r.occurred_on < thisMonth),
    );

    const rows = categories.map((c) => {
      const now = thisMonthSpent.get(c.id) ?? 0;
      const before = lastMonthSpent.get(c.id) ?? 0;
      const count = expenses.filter(
        (e) => e.category_id === c.id && e.spent_on >= thisMonth,
      ).length;
      return { name: c.name, kind: c.kind, now, before, count };
    });

    const risk = budgets
      .map((b) => {
        const category = categories.find((c) => c.id === b.category_id);
        const spent = thisMonthSpent.get(b.category_id) ?? 0;
        return {
          name: category?.name ?? "Category",
          spent,
          limit: Number(b.limit_amount),
          percent: pct(spent, Number(b.limit_amount)),
        };
      })
      .filter((r) => r.limit > 0 && r.percent >= 80)
      .sort((a, b) => b.percent - a.percent);

    const baseInsights = buildInsights(
      rows.filter((r) => r.now > 0 || r.before > 0),
      currency,
    );

    // Check budget headroom across active budgets (refund-adjusted)
    const totalBudgeted = budgets.reduce((sum, b) => sum + Number(b.limit_amount), 0);
    const totalBudgetSpent = budgets.reduce(
      (sum, b) => sum + (thisMonthSpent.get(b.category_id) ?? 0),
      0,
    );
    const headroom = totalBudgeted - totalBudgetSpent;

    const topWish = sortWishlistItems(wishlist)[0];
    const topWishNeeded = topWish
      ? Math.max(0, Number(topWish.price) - Number(topWish.saved_amount))
      : 0;

    if (headroom >= 200 && topWish && topWishNeeded > 0) {
      const suggestedSlice = Math.min(Math.round(headroom * 0.25), topWishNeeded);
      if (suggestedSlice > 0) {
        baseInsights.unshift({
          id: `wishlist-headroom-${topWish.id}`,
          tone: "positive",
          title: `Room in your budget for ${topWish.name}`,
          body: `You're ${formatMoney(Math.round(headroom), currency)} under your category limits this month. If you'd like to reach your "${topWish.name}" goal sooner, setting aside a small slice (like ${formatMoney(suggestedSlice, currency)}) keeps your momentum going without feeling pinched.`,
          category: "Plan to buy",
        });
      }
    }

    return {
      insights: baseInsights,
      atRisk: risk,
    };
  }, [categories, expenses, refunds, budgets, wishlist, currency]);

  return (
    <div>
      <PageTitle
        title="Insights"
        subtitle="Quiet observations from your own numbers — no judgement, just patterns worth seeing."
      />

      {expensesError || budgetsError || wishlistError ? (
        <div className="mb-4">
          <QueryErrorBanner
            message="Couldn't load all insights data. Check your connection and retry."
            onRetry={() => {
              if (expensesError) void refetchExpenses();
              if (budgetsError) void refetchBudgets();
              if (wishlistError) void refetchWishlist();
            }}
          />
        </div>
      ) : null}

      {atRisk.length > 0 ? (
        <section className="mb-6">
          <h2 className="label-meta mb-3 text-muted-foreground">Budgets needing attention</h2>
          <ul className="space-y-2">
            {atRisk.map((r) => (
              <li
                key={r.name}
                className={cn(
                  "flex items-center justify-between rounded-2xl border px-4 py-3",
                  r.percent >= 100 ? "border-bad/30 bg-bad/8" : "border-warn/35 bg-warn/10",
                )}
              >
                <div>
                  <p className="text-sm font-medium">{r.name}</p>
                  <p className="tabular text-[11px] text-muted-foreground">
                    {formatMoney(r.spent, currency)} of {formatMoney(r.limit, currency)}
                  </p>
                </div>
                <span className="figure-xl text-lg">{Math.round(r.percent)}%</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-3">
        {insights.map((i, idx) => {
          const Icon = TONE_ICON[i.tone];
          return (
            <article
              key={i.id}
              className={cn("rise-in rounded-2xl border p-4", TONE_STYLE[i.tone])}
              style={{ animationDelay: `${idx * 70}ms` }}
            >
              <div className="flex gap-3">
                <Icon
                  className={cn(
                    "mt-0.5 size-[18px] shrink-0",
                    i.tone === "positive" && "text-good",
                    i.tone === "watch" && "text-warn",
                    i.tone === "info" && "text-primary",
                  )}
                  strokeWidth={1.9}
                />
                <div>
                  <h3 className="text-[15px] font-semibold leading-snug">{i.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{i.body}</p>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      <div className="mt-6">
        <AiCoachPanel />
      </div>
    </div>
  );
}
