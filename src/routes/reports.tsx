import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Printer, Search, Trash2 } from "lucide-react";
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
import { EditExpenseDialog } from "@/components/EditExpenseDialog";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import { useSession } from "@/hooks/useSession";
import { useLedgerTransactions, useRefundsRange } from "@/lib/ledger";
import {
  useCategories,
  useDeleteExpense,
  useExpensesRange,
  useProfile,
  type ExpenseWithCategory,
} from "@/lib/data";
import {
  addDays,
  addMonths,
  escapeCsvCell,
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
      { title: "Reports — SpendItWise" },
      {
        name: "description",
        content:
          "Weekly and monthly spending reports: refund-adjusted daily trend chart, category breakdown, expense list, CSV exports and printable summaries.",
      },
      { property: "og:title", content: "Reports — SpendItWise" },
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
  const del = useDeleteExpense();
  const currency = profile?.currency ?? "INR";
  const [period, setPeriod] = useState<Period>("monthly");
  const [selectedDate, setSelectedDate] = useState(() => monthStart(new Date()));
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [editingExpense, setEditingExpense] = useState<ExpenseWithCategory | null>(null);
  const reduced = usePrefersReducedMotion();

  const range = useMemo(() => {
    if (period === "weekly") {
      const start = weekStart(selectedDate);
      const end = addDays(start, 6);
      return {
        start: toISODate(start),
        end: toISODate(end),
        label: `${start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${end.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`,
      };
    }
    const start = monthStart(selectedDate);
    const end = monthEnd(selectedDate);
    return {
      start: toISODate(start),
      end: toISODate(end),
      label: monthLabel(start),
    };
  }, [period, selectedDate]);

  const {
    data: expenses = [],
    isLoading: expensesLoading,
    isError: expensesError,
    refetch: refetchExpenses,
  } = useExpensesRange(user?.id, range.start, range.end);
  const { data: refunds = [] } = useRefundsRange(user?.id, range.start, range.end);
  const { data: ledgerRows = [] } = useLedgerTransactions(user?.id, {
    dateFrom: range.start,
    dateTo: range.end,
    status: "active",
    sort: "newest",
    limit: 400,
  });
  const { data: allCategories = [] } = useCategories();

  const view = useMemo(() => {
    const q = search.trim().toLowerCase();
    const catNameById = new Map(allCategories.map((c) => [c.id, c.name]));
    const txById = new Map(ledgerRows.map((t) => [t.id, t]));

    const rows = expenses.filter((e) => {
      if (categoryFilter !== "all" && e.category_id !== categoryFilter) return false;
      if (q) {
        const matchNote = (e.note ?? "").toLowerCase().includes(q);
        const matchCat = (e.categories?.name ?? "").toLowerCase().includes(q);
        if (!matchNote && !matchCat) return false;
      }
      return true;
    });

    const filteredRefunds = refunds.filter((r) => {
      if (categoryFilter !== "all" && r.expense_category_id !== categoryFilter) return false;
      if (q) {
        const parent = r.related_tx_id ? txById.get(r.related_tx_id) : undefined;
        const matchSelf =
          (r.title ?? "").toLowerCase().includes(q) || (r.note ?? "").toLowerCase().includes(q);
        const matchParent =
          (parent?.title ?? "").toLowerCase().includes(q) ||
          (parent?.note ?? "").toLowerCase().includes(q);
        const matchCat = (
          catNameById.get(r.expense_category_id ?? "") ??
          parent?.categories?.name ??
          ""
        )
          .toLowerCase()
          .includes(q);
        if (!matchSelf && !matchParent && !matchCat) return false;
      }
      return true;
    });

    const filteredRefundsPaise = filteredRefunds.reduce((s, r) => s + Number(r.amount_paise), 0);
    const grossTotal = rows.reduce((s, e) => s + Number(e.amount), 0);
    const total = Math.max(0, grossTotal - filteredRefundsPaise / 100);

    const byDay = new Map<string, number>();
    let cursor = new Date(`${range.start}T12:00:00`);
    const end = new Date(`${range.end}T12:00:00`);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    while (cursor <= end && cursor <= today) {
      byDay.set(toISODate(cursor), 0);
      cursor = addDays(cursor, 1);
    }
    for (const e of rows) {
      if (byDay.has(e.spent_on)) {
        byDay.set(e.spent_on, (byDay.get(e.spent_on) ?? 0) + Number(e.amount));
      }
    }
    // Deduct refunds from the refund date (or original expense date when in range)
    for (const r of filteredRefunds) {
      const targetDay = byDay.has(r.occurred_on)
        ? r.occurred_on
        : r.related_tx_id && byDay.has(txById.get(r.related_tx_id)?.occurred_on ?? "")
          ? txById.get(r.related_tx_id)!.occurred_on
          : null;
      if (targetDay) {
        byDay.set(
          targetDay,
          Math.max(0, (byDay.get(targetDay) ?? 0) - Number(r.amount_paise) / 100),
        );
      }
    }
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
    for (const r of filteredRefunds) {
      const key = r.expense_category_id;
      if (!key) continue;
      const existing = byCat.get(key);
      if (existing) {
        existing.value = Math.max(0, existing.value - Number(r.amount_paise) / 100);
      }
    }
    const categories = [...byCat.values()]
      .filter((c) => c.value > 0 || c.count > 0)
      .sort((a, b) => b.value - a.value);
    const days = Math.max(1, trend.length);

    return {
      rows,
      total,
      grossTotal,
      refunds: filteredRefundsPaise / 100,
      trend,
      categories,
      average: total / days,
    };
  }, [expenses, refunds, ledgerRows, allCategories, range, period, search, categoryFilter]);

  function exportCsv() {
    if (view.rows.length === 0) {
      toast.info("No expenses in this period to export.");
      return;
    }
    const header = "date,category,amount,currency,note\n";
    const body = view.rows
      .map((e) =>
        [
          escapeCsvCell(e.spent_on),
          escapeCsvCell(e.categories?.name ?? "Other"),
          Number(e.amount).toFixed(2),
          escapeCsvCell(currency),
          escapeCsvCell(e.note ?? ""),
        ].join(","),
      )
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `spenditwise-expenses-${period}-${range.start}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Expenses CSV downloaded");
  }

  function exportLedgerCsv() {
    if (ledgerRows.length === 0) {
      toast.info("No transactions in this period to export.");
      return;
    }
    const header = "date,type,title,account,category_or_source,amount_inr,status,note\n";
    const body = ledgerRows
      .map((t) => {
        const accountLabel =
          t.ledger_postings.length === 0
            ? "Unassigned"
            : t.tx_type === "transfer"
              ? t.ledger_postings.map((p) => p.financial_accounts?.name ?? "Account").join(" -> ")
              : (t.ledger_postings[0]?.financial_accounts?.name ?? "Unassigned");
        const catOrSrc = t.categories?.name ?? t.income_sources?.name ?? "";
        return [
          escapeCsvCell(t.occurred_on),
          escapeCsvCell(t.tx_type),
          escapeCsvCell(t.title),
          escapeCsvCell(accountLabel),
          escapeCsvCell(catOrSrc),
          (Number(t.amount_paise) / 100).toFixed(2),
          escapeCsvCell(t.status),
          escapeCsvCell(t.note ?? ""),
        ].join(",");
      })
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `spenditwise-ledger-${period}-${range.start}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Ledger CSV downloaded");
  }

  const isCurrentMonth =
    selectedDate.getFullYear() === new Date().getFullYear() &&
    selectedDate.getMonth() === new Date().getMonth();

  return (
    <div>
      <PageTitle
        title="Reports"
        subtitle={`${range.label} · ${view.rows.length} expenses logged`}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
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

        {period === "monthly" ? (
          <div className="flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-1">
            <button
              type="button"
              onClick={() => setSelectedDate((d) => addMonths(d, -1))}
              aria-label="Previous month"
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <ChevronLeft className="size-4" />
            </button>
            <input
              type="month"
              aria-label="Select month"
              value={`${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, "0")}`}
              onChange={(e) => {
                if (e.target.value) {
                  const parts = e.target.value.split("-").map(Number);
                  const y = parts[0];
                  const m = parts[1];
                  if (typeof y === "number" && !isNaN(y) && typeof m === "number" && !isNaN(m)) {
                    setSelectedDate(new Date(y, m - 1, 1));
                  }
                }
              }}
              max={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`}
              className="bg-transparent px-1 text-xs font-medium cursor-pointer outline-none"
            />
            <button
              type="button"
              disabled={isCurrentMonth}
              onClick={() => setSelectedDate((d) => addMonths(d, 1))}
              aria-label="Next month"
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 transition-colors"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-1">
            <button
              type="button"
              onClick={() => setSelectedDate((d) => addDays(d, -7))}
              aria-label="Previous week"
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="px-2 text-xs font-medium text-foreground">{range.label}</span>
            <button
              type="button"
              disabled={addDays(weekStart(selectedDate), 7) > new Date()}
              onClick={() => setSelectedDate((d) => addDays(d, 7))}
              aria-label="Next week"
              className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 transition-colors"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}

        <div className="ml-auto flex flex-wrap gap-2">
          <button
            onClick={exportCsv}
            disabled={view.rows.length === 0}
            className="press inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-surface px-3.5 py-2 text-xs font-medium shadow-jar disabled:opacity-40"
          >
            <Download className="size-3.5" />
            CSV
          </button>
          <button
            onClick={exportLedgerCsv}
            disabled={ledgerRows.length === 0}
            className="press inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-surface px-3.5 py-2 text-xs font-medium shadow-jar disabled:opacity-40"
          >
            <Download className="size-3.5" />
            Ledger CSV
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

      {/* Search and Category filter */}
      <div className="mb-5 flex flex-wrap items-center gap-2.5 print:hidden">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes or categories…"
            className="w-full rounded-xl border border-input bg-surface py-2 pl-9 pr-3 text-xs outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by category"
          className="rounded-xl border border-input bg-surface px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
        >
          <option value="all">All categories</option>
          {allCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Stat
          label="Total spent (net)"
          value={formatMoney(view.total, currency)}
          {...(view.refunds > 0
            ? {
                hint: `Gross ${formatMoney(view.grossTotal, currency)} − Refunds ${formatMoney(view.refunds, currency)}`,
              }
            : {})}
        />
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
                width={56}
                tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                tickFormatter={(v: number) => formatMoney(v, currency, true)}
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
        {expensesError ? (
          <QueryErrorBanner
            message="Couldn't load expenses for this period. Check your connection and retry."
            onRetry={() => void refetchExpenses()}
          />
        ) : expensesLoading ? (
          <PanelSkeleton rows={4} />
        ) : (
          <ul className="panel divide-y divide-border/60 overflow-hidden">
            {view.rows.length === 0 ? (
              <li className="px-4 py-8 text-center text-sm text-muted-foreground">
                {search || categoryFilter !== "all"
                  ? "No expenses matching your filters."
                  : "No expenses yet — log one and it will show up here."}
              </li>
            ) : (
              view.rows.map((e) => (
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
                  className="group flex cursor-pointer items-center gap-3.5 px-4 py-3 transition-colors hover:bg-muted/40 focus:bg-muted/40 focus:outline-none"
                >
                  <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                    <CategoryIcon name={e.categories?.icon ?? "CircleDashed"} className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-sm font-medium">
                        {e.categories?.name ?? "Other"}
                      </p>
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
                  <button
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      del.mutate(e.id, {
                        onSuccess: () => toast.success("Expense deleted"),
                        onError: (err) =>
                          toast.error(
                            err instanceof Error ? err.message : "Could not delete expense",
                          ),
                      });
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
        )}
      </section>

      {/* Edit Expense Dialog */}
      <EditExpenseDialog
        expense={editingExpense}
        open={!!editingExpense}
        onOpenChange={(open) => !open && setEditingExpense(null)}
        currency={currency}
      />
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
