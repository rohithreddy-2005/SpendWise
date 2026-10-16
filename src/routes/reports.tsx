import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Download, Printer, Trash2 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { CategoryIcon } from "@/components/CategoryIcon";
import { useSession } from "@/hooks/useSession";
import { useDeleteExpense, useProfile, useRecentExpenses } from "@/lib/data";
import {
  addDays,
  addMonths,
  formatMoney,
  monthEnd,
  monthLabel,
  monthStart,
  toISODate,
  weekStart,
} from "@/lib/spendwise";
import { usePrefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/reports")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Reports — SpendWise" },
      {
        name: "description",
        content:
          "Weekly and monthly spending reports: daily trend chart, category breakdown, full expense list, CSV export and printable summaries.",
      },
      { property: "og:title", content: "Reports — SpendWise" },
      {
        property: "og:description",
        content: "Weekly and monthly breakdowns with charts, CSV export and printable summaries.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Reports">
      <Reports />
    </AppShell>
  ),
});

const PIE_COLORS = [
  "var(--color-primary)",
  "var(--color-good)",
  "var(--color-warn)",
  "var(--color-bad)",
  "var(--color-chart-4)",
  "var(--color-muted-foreground)",
];

type Period = "weekly" | "monthly";

function Reports() {
  const { user } = useSession();
  const { data: profile } = useProfile(user?.id);
  const { data: expenses = [] } = useRecentExpenses(user?.id);
  const del = useDeleteExpense();
  const currency = profile?.currency ?? "USD";
  const [period, setPeriod] = useState<Period>("monthly");
  const reduced = usePrefersReducedMotion();

  const range = useMemo(() => {
    if (period === "weekly") {
      const start = weekStart();
      return { start: toISODate(start), end: toISODate(addDays(start, 6)), label: "This week" };
    }
    const start = monthStart();
    return {
      start: toISODate(start),
      end: toISODate(monthEnd(start)),
      label: monthLabel(start),
    };
  }, [period]);

  const view = useMemo(() => {
    const rows = expenses.filter((e) => e.spent_on >= range.start && e.spent_on <= range.end);
    const total = rows.reduce((s, e) => s + Number(e.amount), 0);

    const byDay = new Map<string, number>();
    let cursor = new Date(`${range.start}T12:00:00`);
    const end = new Date(`${range.end}T12:00:00`);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    while (cursor <= end && cursor <= today) {
      byDay.set(toISODate(cursor), 0);
      cursor = addDays(cursor, 1);
    }
    for (const e of rows) byDay.set(e.spent_on, (byDay.get(e.spent_on) ?? 0) + Number(e.amount));
    const trend = [...byDay.entries()].map(([d, v]) => ({
      day: period === "weekly" ? d.slice(5) : d.slice(8),
      amount: Number(v.toFixed(2)),
    }));

    const byCat = new Map<string, { name: string; icon: string; value: number; count: number }>();
    for (const e of rows) {
      const key = e.category_id;
      const prev = byCat.get(key) ?? {
        name: e.categories?.name ?? "Other",
        icon: e.categories?.icon ?? "CircleDashed",
        value: 0,
        count: 0,
      };
      prev.value += Number(e.amount);
      prev.count += 1;
      byCat.set(key, prev);
    }
    const categories = [...byCat.values()].sort((a, b) => b.value - a.value);
    const days = Math.max(1, trend.length);

    return { rows, total, trend, categories, average: total / days };
  }, [expenses, range, period]);

  function exportCsv() {
    const header = "date,category,amount,currency,note\n";
    const body = view.rows
      .map((e) =>
        [
          e.spent_on,
          `"${(e.categories?.name ?? "Other").replace(/"/g, '""')}"`,
          Number(e.amount).toFixed(2),
          currency,
          `"${(e.note ?? "").replace(/"/g, '""')}"`,
        ].join(","),
      )
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `spendwise-${period}-${range.start}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV downloaded");
  }

  return (
    <div>
      <PageTitle title="Reports" subtitle={`${range.label} · ${view.rows.length} expenses logged`} />

      <div className="mb-5 flex flex-wrap items-center gap-2 print:hidden">
        <div className="flex rounded-full border border-border bg-surface p-1">
          {(["weekly", "monthly"] as Period[]).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={cn(
                "press rounded-full px-4 py-1.5 text-xs font-medium capitalize",
                period === p
                  ? "bg-primary text-primary-foreground shadow-jar"
                  : "text-muted-foreground",
              )}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <button
            onClick={exportCsv}
            className="press inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-surface px-3.5 py-2 text-xs font-medium shadow-jar"
          >
            <Download className="size-3.5" />
            CSV
          </button>
          <button
            onClick={() => window.print()}
            className="press inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-surface px-3.5 py-2 text-xs font-medium shadow-jar"
          >
            <Printer className="size-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Stat label="Total spent" value={formatMoney(view.total, currency)} />
        <Stat label="Daily average" value={formatMoney(view.average, currency)} />
        <Stat
          label="Top category"
          value={view.categories[0]?.name ?? "—"}
          hint={
            view.categories[0] ? formatMoney(view.categories[0].value, currency) : "Nothing logged"
          }
        />
      </div>

      <section className="panel rise-in mt-5 p-4">
        <h2 className="label-meta mb-4 text-muted-foreground">Daily trend</h2>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={view.trend} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" />
              <XAxis
                dataKey="day"
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={52}
                tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
              />
              <Tooltip
                cursor={{ fill: "var(--color-muted)" }}
                contentStyle={{
                  background: "var(--color-elevated)",
                  border: "1px solid var(--color-border)",
                  borderRadius: 12,
                  fontSize: 12,
                }}
                formatter={(v: number) => formatMoney(v, currency)}
              />
              <Bar
                dataKey="amount"
                fill="var(--color-primary)"
                radius={[6, 6, 0, 0]}
                isAnimationActive={!reduced}
                animationBegin={120}
                animationDuration={900}
                animationEasing="ease-out"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="panel p-4">
          <h2 className="label-meta mb-2 text-muted-foreground">Where it went</h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={view.categories}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={52}
                  outerRadius={82}
                  paddingAngle={2}
                  stroke="none"
                  isAnimationActive={!reduced}
                  animationBegin={200}
                  animationDuration={900}
                  animationEasing="ease-out"
                >
                  {view.categories.map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    background: "var(--color-elevated)",
                    border: "1px solid var(--color-border)",
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                  formatter={(v: number) => formatMoney(v, currency)}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel p-4">
          <h2 className="label-meta mb-3 text-muted-foreground">By category</h2>
          {view.categories.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Nothing logged in this period yet.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {view.categories.map((c, i) => (
                <li key={c.name} className="flex items-center gap-3">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: PIE_COLORS[i % PIE_COLORS.length] }}
                  />
                  <CategoryIcon name={c.icon} className="size-4 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
                  <span className="font-mono text-[11px] text-faint">
                    {Math.round((c.value / (view.total || 1)) * 100)}%
                  </span>
                  <span className="font-mono text-sm tabular-nums">
                    {formatMoney(c.value, currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="mt-4">
        <h2 className="label-meta mb-3 text-muted-foreground">All expenses in this period</h2>
        <ul className="panel divide-y divide-border/60 overflow-hidden">
          {view.rows.length === 0 ? (
            <li className="px-4 py-8 text-center text-sm text-muted-foreground">
              No expenses yet — log one and it will show up here.
            </li>
          ) : (
            view.rows.map((e) => (
              <li key={e.id} className="group flex items-center gap-3.5 px-4 py-3">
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
                <button
                  onClick={() => {
                    del.mutate(e.id);
                    toast.success("Expense deleted");
                  }}
                  aria-label="Delete expense"
                  className="rounded-lg p-1.5 text-faint transition-colors hover:text-bad print:hidden"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="panel p-4">
      <p className="label-meta text-muted-foreground">{label}</p>
      <p className="figure-xl mt-1.5 text-2xl">{value}</p>
      {hint ? <p className="mt-0.5 font-mono text-[11px] text-faint">{hint}</p> : null}
    </div>
  );
}
