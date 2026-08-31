import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { ArrowRight, Flame, Sparkles } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BudgetBar } from "@/components/BudgetBar";
import { CategoryIcon } from "@/components/CategoryIcon";
import { useSession } from "@/hooks/useSession";
import {
  useBudgets,
  useCategories,
  usePoints,
  useProfile,
  useRecentExpenses,
} from "@/lib/data";
import {
  addMonths,
  formatMoney,
  loggingStreak,
  monthKey,
  monthLabel,
  monthStart,
  pct,
  TIER_CLASS,
  tierFor,
  toISODate,
} from "@/lib/spendwise";
import { useCountUp } from "@/lib/motion";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Your month — SpendWise" },
      {
        name: "description",
        content:
          "Month-to-date spending, category budget progress, your logging streak and the expenses you just logged.",
      },
      { property: "og:title", content: "Your month — SpendWise" },
      {
        property: "og:description",
        content: "Month-to-date spending and category budget progress at a glance.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Home">
      <Dashboard />
    </AppShell>
  ),
});

function Dashboard() {
  const { user } = useSession();
  const { data: profile } = useProfile(user?.id);
  const { data: categories = [] } = useCategories();
  const { data: expenses = [] } = useRecentExpenses(user?.id);
  const { data: budgets = [] } = useBudgets(user?.id);
  const { data: points = [] } = usePoints(user?.id);

  const currency = profile?.currency ?? "USD";
  const thisMonth = monthKey();
  const lastMonth = toISODate(addMonths(monthStart(), -1));

  const stats = useMemo(() => {
    const inMonth = expenses.filter((e) => e.spent_on >= thisMonth);
    const prev = expenses.filter((e) => e.spent_on >= lastMonth && e.spent_on < thisMonth);
    const total = inMonth.reduce((s, e) => s + Number(e.amount), 0);
    const prevTotal = prev.reduce((s, e) => s + Number(e.amount), 0);

    const byCategory = new Map<string, number>();
    for (const e of inMonth) {
      byCategory.set(e.category_id, (byCategory.get(e.category_id) ?? 0) + Number(e.amount));
    }

    const limitTotal = budgets.reduce((s, b) => s + Number(b.limit_amount), 0);
    const streak = loggingStreak(expenses.map((e) => e.spent_on));
    const totalPoints = points.reduce((s, p) => s + p.points, 0);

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

    return { inMonth, total, prevTotal, limitTotal, streak, totalPoints, rows, change };
  }, [expenses, budgets, categories, points, thisMonth, lastMonth]);

  const tier = tierFor(stats.totalPoints);
  const animatedTotal = useCountUp(stats.total, 1000);
  const recent = stats.inMonth.slice(0, 6);

  return (
    <div className="space-y-8">
      {/* Month to date */}
      <section className="rise-in">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="label-meta text-muted-foreground">
              {monthLabel(monthStart())} · spent to date
            </p>
            <p className="figure-xl mt-2 text-[46px] leading-none lg:text-[60px]">
              {formatMoney(animatedTotal, currency)}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {stats.change === null ? (
                <span>First month of tracking — no comparison yet.</span>
              ) : stats.change <= 0 ? (
                <span className="text-good">
                  Down {Math.abs(Math.round(stats.change))}% vs the same point last month
                </span>
              ) : (
                <span className="text-warn">
                  Up {Math.round(stats.change)}% vs the same point last month
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <span
              className={cn(
                "glow-pulse inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[11px] font-medium ring-1 ring-gold/35",
                TIER_CLASS[tier.name],
              )}
            >
              <Sparkles className="size-3.5" strokeWidth={2} />
              {stats.totalPoints} pts · {tier.name}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 font-mono text-[11px] text-muted-foreground shadow-jar">
              <Flame className="size-3.5" strokeWidth={2} />
              {stats.streak}-day streak
            </span>
          </div>
        </div>

        {stats.limitTotal > 0 ? (
          <div className="mt-5 flex items-center gap-3">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className="liquid-fill h-full rounded-full bg-primary"
                style={{ width: `${Math.min(100, pct(stats.total, stats.limitTotal))}%` }}
              />
            </div>
            <span className="font-mono text-[11px] text-faint">
              {formatMoney(stats.limitTotal, currency)}
            </span>
          </div>
        ) : null}
      </section>

      {/* Budget jars */}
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

      {/* Recent */}
      <section>
        <SectionHead title="Recently logged" href="/reports" action="All reports" />
        {recent.length === 0 ? (
          <EmptyCard
            title="Nothing logged this month"
            body="Two taps: pick a category, punch in the amount."
            href="/add"
            cta="Add an expense"
          />
        ) : (
          <ul className="panel divide-y divide-border/60 overflow-hidden">
            {recent.map((e) => (
              <li key={e.id} className="flex items-center gap-3.5 px-4 py-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                  <CategoryIcon name={e.categories?.icon ?? "CircleDashed"} className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{e.categories?.name ?? "Other"}</p>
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
    </div>
  );
}

function SectionHead({ title, href, action }: { title: string; href: string; action: string }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="font-display text-[17px] font-semibold">{title}</h2>
      <Link
        to={href}
        className="press inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.14em] text-primary"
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
