import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { Lightbulb, ShieldCheck, TrendingUp } from "lucide-react";
import { AppShell, PageTitle } from "@/components/AppShell";
import { AiCoachPanel } from "@/components/AiCoachPanel";
import { useSession } from "@/hooks/useSession";
import { useBudgets, useCategories, useProfile, useRecentExpenses } from "@/lib/data";
import {
  addMonths,
  buildInsights,
  formatMoney,
  monthKey,
  monthStart,
  pct,
  toISODate,
  type Insight,
} from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/insights")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Insights — SpendWise" },
      {
        name: "description",
        content:
          "Gentle, rule-based nudges about your spending: category spikes, health-risk purchases and the habits that are quietly working.",
      },
      { property: "og:title", content: "Insights — SpendWise" },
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
  const { data: profile } = useProfile(user?.id);
  const { data: categories = [] } = useCategories();
  const { data: expenses = [] } = useRecentExpenses(user?.id);
  const { data: budgets = [] } = useBudgets(user?.id);
  const currency = profile?.currency ?? "INR";

  const { insights, atRisk } = useMemo(() => {
    const thisMonth = monthKey();
    const lastMonth = toISODate(addMonths(monthStart(), -1));

    const rows = categories.map((c) => {
      const now = expenses
        .filter((e) => e.category_id === c.id && e.spent_on >= thisMonth)
        .reduce((s, e) => s + Number(e.amount), 0);
      const before = expenses
        .filter(
          (e) => e.category_id === c.id && e.spent_on >= lastMonth && e.spent_on < thisMonth,
        )
        .reduce((s, e) => s + Number(e.amount), 0);
      const count = expenses.filter(
        (e) => e.category_id === c.id && e.spent_on >= thisMonth,
      ).length;
      return { name: c.name, kind: c.kind, now, before, count };
    });

    const risk = budgets
      .map((b) => {
        const category = categories.find((c) => c.id === b.category_id);
        const spent = expenses
          .filter((e) => e.category_id === b.category_id && e.spent_on >= thisMonth)
          .reduce((s, e) => s + Number(e.amount), 0);
        return {
          name: category?.name ?? "Category",
          spent,
          limit: Number(b.limit_amount),
          percent: pct(spent, Number(b.limit_amount)),
        };
      })
      .filter((r) => r.limit > 0 && r.percent >= 80)
      .sort((a, b) => b.percent - a.percent);

    return {
      insights: buildInsights(
        rows.filter((r) => r.now > 0 || r.before > 0),
        currency,
      ),
      atRisk: risk,
    };
  }, [categories, expenses, budgets, currency]);

  return (
    <div>
      <PageTitle
        title="Insights"
        subtitle="Quiet observations from your own numbers — no judgement, just patterns worth seeing."
      />

      <AiCoachPanel />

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
                  <p className="font-mono text-[11px] text-muted-foreground">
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
                  <h3 className="font-display text-[15px] font-semibold leading-snug">{i.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{i.body}</p>
                </div>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
