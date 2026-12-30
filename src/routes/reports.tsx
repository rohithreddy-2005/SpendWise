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
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];

type Period = "weekly" | "monthly";

function Reports() {
  const { user } = useSession();
  const { data: profile } = useProfile(user?.id);
  const del = useDeleteExpense();
  const currency = "INR";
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
    <div className="space-y-5 pb-8">
      <PageTitle
        title="Reports"
        subtitle={`${range.label} · ${view.rows.length} expense${view.rows.length === 1 ? "" : "s"}`}
      />

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <div className="flex rounded-full bg-muted p-1">
          {(["weekly", "monthly"] as Period[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={cn(
                "press min-h-10 rounded-full px-4 text-[13px] font-medium capitalize",
                period === p ? "bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {p}
            </button>
          ))}
        </div>

        {period === "monthly" ? (
          <div className="flex min-h-11 items-center gap-1 rounded-full border border-border bg-surface px-2">
            <button
              type="button"
              onClick={() => setSelectedDate((d) => addMonths(d, -1))}
              aria-label="Previous month"
              className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="size-4" />
            </button>
            <label className="relative flex min-h-9 cursor-pointer items-center px-2.5 text-[13px] font-medium text-foreground">
              <span>
                {selectedDate.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
              </span>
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
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
            <button
              type="button"
              disabled={isCurrentMonth}
              onClick={() => setSelectedDate((d) => addMonths(d, 1))}
              aria-label="Next month"
              className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        ) : (
          <div className="flex min-h-11 items-center gap-1 rounded-full border border-border bg-surface px-2">
            <button
              type="button"
              onClick={() => setSelectedDate((d) => addDays(d, -7))}
              aria-label="Previous week"
              className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="px-2 text-[13px] font-medium text-foreground">{range.label}</span>
            <button
              type="button"
              disabled={addDays(weekStart(selectedDate), 7) > new Date()}
              onClick={() => setSelectedDate((d) => addDays(d, 7))}
              aria-label="Next week"
              className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <button
            type="button"
            onClick={exportCsv}
            disabled={view.rows.length === 0}
            className="press inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-[13px] font-medium hover:bg-muted disabled:opacity-40"
          >
            <Download className="size-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={exportLedgerCsv}
            disabled={ledgerRows.length === 0}
            className="press inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-[13px] font-medium hover:bg-muted disabled:opacity-40"
          >
            <Download className="size-3.5" />
            Ledger CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="press inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-[13px] font-medium hover:bg-muted"
          >
            <Printer className="size-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* Search and Category filter */}
      <div className="flex flex-wrap items-center gap-2.5 print:hidden">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes or categories…"
            className="min-h-11 w-full rounded-full border border-input bg-surface pl-10 pr-4 text-[13px] outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by category"
          className="min-h-11 rounded-full border border-input bg-surface px-4 text-[13px] outline-none focus:ring-2 focus:ring-ring/40"
        >
          <option value="all">All categories</option>
          {allCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Pastel summary cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="pastel-peach flex min-h-[118px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Total spent (net)</p>
          <div>
            <p className="figure-xl text-[clamp(22px,4vw,28px)] leading-tight tabular">
              {formatMoney(view.total, currency)}
            </p>
            {view.refunds > 0 ? (
              <p className="pastel-sub mt-1 text-[12px]">
                Gross {formatMoney(view.grossTotal, currency)} − Refunds{" "}
                {formatMoney(view.refunds, currency)}
              </p>
            ) : null}
          </div>
        </div>
        <div className="pastel-blue flex min-h-[118px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Daily average</p>
          <p className="figure-xl text-[clamp(22px,4vw,28px)] leading-tight tabular">
            {formatMoney(view.average, currency)}
          </p>
        </div>
        <div className="pastel-lavender flex min-h-[118px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Top category</p>
          <div>
            <p className="truncate text-[22px] font-bold leading-tight">
              {view.categories[0]?.name ?? "—"}
            </p>
            <p className="pastel-sub mt-1 text-[12px] tabular">
              {view.categories[0]
                ? formatMoney(view.categories[0].value, currency)
                : "Nothing logged"}
            </p>
          </div>
        </div>
      </div>

      <section className="panel rise-in p-5">
        <h2 className="mb-4 text-[16px] font-bold">Daily spending trend</h2>
        {view.rows.length === 0 ? (
          <div className="grid h-44 place-items-center rounded-2xl bg-muted/50 px-4 text-center text-[13px] text-muted-foreground">
            No spending logged in {range.label} yet.
          </div>
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={view.trend} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" />
                <XAxis
                  dataKey="day"
                  tickLine={false}
                  axisLine={false}
                  tick={{
                    fontSize: 12,
                    fill: "var(--color-muted-foreground)",
                    fontFamily: "var(--font-family-sans)",
                  }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tick={{
                    fontSize: 12,
                    fill: "var(--color-muted-foreground)",
                    fontFamily: "var(--font-family-sans)",
                  }}
                  tickFormatter={(v: number) => formatMoney(v, currency, true)}
                />
                <Tooltip
                  cursor={{ fill: "var(--color-muted)" }}
                  contentStyle={{
                    background: "var(--color-popover)",
                    border: "1px solid var(--color-border)",
                    borderRadius: 14,
                    fontSize: 13,
                    fontFamily: "var(--font-family-sans)",
                  }}
                  formatter={(v: number) => formatMoney(v, currency)}
                />
                <Bar
                  dataKey="amount"
                  fill="var(--chart-1)"
                  radius={[6, 6, 0, 0]}
                  isAnimationActive={!reduced}
                  animationDuration={320}
                />
              </BarChart>
            </ResponsiveContainer>
            <table className="sr-only">
              <caption>Spending by category summary</caption>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {view.categories.map((c) => (
                  <tr key={c.name}>
                    <td>{c.name}</td>
                    <td>{formatMoney(c.value, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="panel p-5">
          <h2 className="mb-3 text-[16px] font-bold">Where it went</h2>
          {view.categories.length === 0 ? (
            <div className="grid h-44 place-items-center rounded-2xl bg-muted/50 px-4 text-center text-[13px] text-muted-foreground">
              Add expenses to see your category mix.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={view.categories}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={54}
                    outerRadius={84}
                    paddingAngle={2}
                    stroke="none"
                    isAnimationActive={!reduced}
                    animationDuration={320}
                  >
                    {view.categories.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: "var(--color-popover)",
                      border: "1px solid var(--color-border)",
                      borderRadius: 14,
                      fontSize: 13,
                      fontFamily: "var(--font-family-sans)",
                    }}
                    formatter={(v: number) => formatMoney(v, currency)}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="panel p-5">
          <h2 className="mb-3 text-[16px] font-bold">By category</h2>
          {view.categories.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-muted-foreground">
              Nothing logged in this period yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {view.categories.map((c, i) => (
                <li key={c.name} className="flex items-center gap-3">
                  <span
                    className="size-3 shrink-0 rounded-full"
                    style={{ background: PIE_COLORS[i % PIE_COLORS.length] }}
                  />
                  <CategoryIcon name={c.icon} className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{c.name}</span>
                  <span className="text-[12px] text-muted-foreground tabular">
                    {Math.round((c.value / (view.total || 1)) * 100)}%
                  </span>
                  <span className="text-[14px] font-semibold tabular">
                    {formatMoney(c.value, currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="px-0.5 text-[16px] font-bold">All expenses in this period</h2>
        {expensesError ? (
          <QueryErrorBanner
            message="Couldn't load expenses for this period. Check your connection and retry."
            onRetry={() => void refetchExpenses()}
          />
        ) : expensesLoading ? (
          <PanelSkeleton rows={4} />
        ) : (
          <ul className="panel divide-y divide-border/70 overflow-hidden">
            {view.rows.length === 0 ? (
              <li className="px-4 py-8 text-center text-[13px] text-muted-foreground">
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
                  className="group flex min-h-[60px] cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus:bg-muted/50 focus:outline-none"
                >
                  <div className="dark-icon-tile grid size-10 shrink-0 place-items-center rounded-xl">
                    <CategoryIcon name={e.categories?.icon ?? "CircleDashed"} className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[14px] font-medium">
                        {e.categories?.name ?? "Other"}
                      </p>
                      {e.is_demo ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          Demo
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-[12px] text-muted-foreground tabular">
                      {e.spent_on}
                      {e.note ? ` · ${e.note}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-[14px] font-semibold tabular">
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
                    className="grid size-10 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-muted hover:text-bad print:hidden"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
      </section>

      <EditExpenseDialog
        expense={editingExpense}
        open={!!editingExpense}
        onOpenChange={(open) => !open && setEditingExpense(null)}
        currency={currency}
      />
    </div>
  );
}
