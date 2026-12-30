import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Plus,
  RotateCcw,
  Scale,
  Search,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import { TransactionDialog } from "@/components/TransactionDialog";
import { useSession } from "@/hooks/useSession";
import { useCategories } from "@/lib/data";
import {
  TX_TYPE_LABEL,
  useAccounts,
  useLedgerTransactions,
  type LedgerTransactionDetail,
  type LedgerTxType,
} from "@/lib/ledger";
import { formatPaise, todayIST } from "@/lib/money";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/transactions")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { account?: string | undefined } =>
    typeof search["account"] === "string" ? { account: search["account"] } : {},
  head: () => ({
    meta: [
      { title: "Activity — SpendItWise" },
      {
        name: "description",
        content:
          "View, filter, search, edit, refund, and void all income, expenses, transfers, and adjustments.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Activity">
      <TransactionsPage />
    </AppShell>
  ),
});

function txIcon(type: LedgerTxType) {
  switch (type) {
    case "income":
      return ArrowDownLeft;
    case "transfer":
      return ArrowLeftRight;
    case "refund":
      return RotateCcw;
    case "adjustment":
      return Scale;
    default:
      return ArrowUpRight;
  }
}

function accountSummary(tx: LedgerTransactionDetail): string {
  if (tx.ledger_postings.length === 0) return "Unassigned";
  if (tx.tx_type === "transfer") {
    const from = tx.ledger_postings.find((p) => p.posting_role === "transfer_out");
    const to = tx.ledger_postings.find((p) => p.posting_role === "transfer_in");
    return `${from?.financial_accounts?.name ?? "Account"} → ${to?.financial_accounts?.name ?? "Account"}`;
  }
  return tx.ledger_postings[0]?.financial_accounts?.name ?? "Unassigned";
}

function dateGroupLabel(date: string): string {
  const today = todayIST();
  if (date === today) return `Today · ${date}`;
  return date;
}

function TransactionsPage() {
  const { account: initialAccount } = Route.useSearch();
  const { user } = useSession();
  const { data: accounts = [] } = useAccounts(user?.id);
  const { data: categories = [] } = useCategories();

  const [type, setType] = useState<LedgerTxType | "all">("all");
  const [status, setStatus] = useState<"active" | "all">("active");
  const [accountId, setAccountId] = useState<string>(initialAccount || "all");
  const [categoryId, setCategoryId] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest" | "highest" | "lowest">("newest");
  const [limit, setLimit] = useState(25);
  const [showFilters, setShowFilters] = useState(false);
  const [selected, setSelected] = useState<LedgerTransactionDetail | null>(null);

  const {
    data: transactions = [],
    isLoading,
    isError,
    refetch,
  } = useLedgerTransactions(user?.id, {
    type,
    status,
    accountId,
    categoryId,
    dateFrom,
    dateTo,
    search,
    sort,
    limit,
  });

  const hasFilters =
    type !== "all" ||
    status !== "active" ||
    accountId !== "all" ||
    categoryId !== "all" ||
    Boolean(dateFrom || dateTo || search.trim());

  const groupedByDate = useMemo(() => {
    const groups: { date: string; items: LedgerTransactionDetail[]; netPaise: number }[] = [];
    const map = new Map<
      string,
      { date: string; items: LedgerTransactionDetail[]; netPaise: number }
    >();
    for (const tx of transactions) {
      let g = map.get(tx.occurred_on);
      if (!g) {
        g = { date: tx.occurred_on, items: [], netPaise: 0 };
        map.set(tx.occurred_on, g);
        groups.push(g);
      }
      g.items.push(tx);
      if (tx.status === "posted") {
        if (tx.tx_type === "income" || tx.tx_type === "refund") {
          g.netPaise += Number(tx.amount_paise);
        } else if (tx.tx_type === "expense") {
          g.netPaise -= Number(tx.amount_paise);
        }
      }
    }
    return groups;
  }, [transactions]);

  return (
    <div className="space-y-5">
      {/* Search + quick type chips */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search merchant, account or category…"
              aria-label="Search transactions"
              className="min-h-12 w-full rounded-full border border-border bg-muted/60 pl-10 pr-4 text-[15px] outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
          <Link
            to="/add"
            className="press hidden min-h-12 shrink-0 items-center gap-1.5 rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground lg:inline-flex"
          >
            <Plus className="size-4" />
            Add
          </Link>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              ["all", "All"],
              ["expense", "Expenses"],
              ["income", "Income"],
              ["transfer", "Transfers"],
              ["refund", "Refunds"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setType(val)}
              className={cn(
                "min-h-10 shrink-0 rounded-full px-4 text-[13px] font-medium transition-colors",
                type === val
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            className={cn(
              "min-h-10 shrink-0 rounded-full border px-4 text-[13px] font-medium transition-colors",
              showFilters
                ? "border-foreground bg-muted text-foreground"
                : "border-border bg-background text-muted-foreground hover:text-foreground",
            )}
          >
            {showFilters ? "Hide filters" : "More filters"}
          </button>
          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setType("all");
                setStatus("active");
                setAccountId("all");
                setCategoryId("all");
                setDateFrom("");
                setDateTo("");
                setSearch("");
              }}
              className="min-h-10 shrink-0 px-2 text-[13px] font-medium text-foreground underline underline-offset-4"
            >
              Reset
            </button>
          ) : null}
        </div>

        {showFilters ? (
          <div className="grid grid-cols-1 gap-2.5 rounded-2xl bg-muted/50 p-4 sm:grid-cols-2 lg:grid-cols-5">
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              aria-label="Filter by account"
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-[14px]"
            >
              <option value="all">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id!}>
                  {a.name}
                  {a.status === "archived" ? " (archived)" : ""}
                </option>
              ))}
              <option value="unassigned">Unassigned legacy</option>
            </select>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              aria-label="Filter by category"
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-[14px]"
            >
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="From date"
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-[14px]"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="To date"
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-[14px]"
            />
            <div className="flex gap-2">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
                aria-label="Sort transactions"
                className="min-h-11 flex-1 rounded-xl border border-input bg-background px-3 text-[14px]"
              >
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="highest">Highest</option>
                <option value="lowest">Lowest</option>
              </select>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as "active" | "all")}
                aria-label="Filter by status"
                className="min-h-11 flex-1 rounded-xl border border-input bg-background px-3 text-[14px]"
              >
                <option value="active">Active</option>
                <option value="all">All</option>
              </select>
            </div>
          </div>
        ) : null}
      </div>

      {isError ? (
        <QueryErrorBanner
          message="Couldn't load transactions. Check your connection and retry."
          onRetry={() => void refetch()}
        />
      ) : null}

      {isLoading ? (
        <PanelSkeleton rows={5} />
      ) : transactions.length === 0 ? (
        <div className="rounded-2xl bg-muted/50 p-10 text-center">
          <p className="text-[16px] font-semibold">
            {hasFilters ? "No transactions match these filters." : "No transactions recorded yet."}
          </p>
          <p className="mt-1 text-[14px] text-muted-foreground">
            Record income, expenses, or transfers to build your unified ledger.
          </p>
          {!hasFilters ? (
            <Link
              to="/add"
              className="press mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground"
            >
              <Plus className="size-4" />
              Add transaction
            </Link>
          ) : null}
        </div>
      ) : (
        <>
          {/* Desktop clean borderless table */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-border text-left text-[12px] font-medium text-faint">
                  <th className="pb-2.5 pr-4 font-medium">Transaction</th>
                  <th className="pb-2.5 pr-4 font-medium">Account</th>
                  <th className="pb-2.5 pr-4 font-medium">Category / Source</th>
                  <th className="pb-2.5 pr-4 font-medium">Date</th>
                  <th className="pb-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => {
                  const Icon = txIcon(tx.tx_type);
                  const isVoided = tx.status === "voided";
                  const isCredit =
                    tx.tx_type === "income" ||
                    tx.tx_type === "refund" ||
                    (tx.tx_type === "adjustment" &&
                      Number(tx.ledger_postings[0]?.signed_amount_paise ?? 0) > 0);
                  const isTransfer = tx.tx_type === "transfer";
                  const label =
                    tx.categories?.name ?? tx.income_sources?.name ?? TX_TYPE_LABEL[tx.tx_type];

                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setSelected(tx)}
                      className={cn(
                        "cursor-pointer border-b border-border/60 transition-colors hover:bg-muted/60",
                        isVoided && "opacity-55",
                      )}
                    >
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-3">
                          <span
                            className={cn(
                              "grid size-10 shrink-0 place-items-center rounded-[12px]",
                              isTransfer
                                ? "pastel-blue"
                                : isCredit
                                  ? "pastel-mint"
                                  : "dark-icon-tile",
                            )}
                          >
                            <Icon className="size-[18px]" strokeWidth={1.85} />
                          </span>
                          <div className="min-w-0">
                            <p className={cn("truncate font-semibold", isVoided && "line-through")}>
                              {tx.title}
                            </p>
                            {isVoided ? (
                              <span className="text-[12px] text-bad">Voided</span>
                            ) : tx.metadata?.["kind"] === "card_cashback" ? (
                              <span className="text-[12px] text-good">Cashback</span>
                            ) : tx.payment_group_id ? (
                              <span className="text-[12px] text-muted-foreground">
                                Linked payment
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-muted-foreground">{accountSummary(tx)}</td>
                      <td className="py-3 pr-4">
                        <span className="rounded-full bg-muted px-2.5 py-1 text-[12px] font-medium text-muted-foreground">
                          {label}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-muted-foreground">{tx.occurred_on}</td>
                      <td
                        className={cn(
                          "py-3 text-right font-semibold tabular-nums",
                          isVoided && "line-through",
                          !isTransfer && isCredit && "text-good",
                          !isTransfer && !isCredit && "text-bad",
                        )}
                      >
                        {isTransfer ? "" : isCredit ? "+" : "−"}
                        {formatPaise(Number(tx.amount_paise))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile date-grouped compact native activity list */}
          <div className="space-y-5 lg:hidden">
            {groupedByDate.map((g) => (
              <section key={g.date}>
                <div className="mb-1.5 flex items-center justify-between text-[13px] font-medium text-muted-foreground">
                  <span>{dateGroupLabel(g.date)}</span>
                  {g.netPaise !== 0 ? (
                    <span className={cn("tabular-nums", g.netPaise > 0 ? "text-good" : "text-bad")}>
                      {g.netPaise > 0 ? "+" : "−"}
                      {formatPaise(Math.abs(g.netPaise))}
                    </span>
                  ) : null}
                </div>
                <ul className="divide-y divide-border">
                  {g.items.map((tx) => {
                    const Icon = txIcon(tx.tx_type);
                    const isVoided = tx.status === "voided";
                    const isCredit =
                      tx.tx_type === "income" ||
                      tx.tx_type === "refund" ||
                      (tx.tx_type === "adjustment" &&
                        Number(tx.ledger_postings[0]?.signed_amount_paise ?? 0) > 0);
                    const isTransfer = tx.tx_type === "transfer";
                    const label =
                      tx.categories?.name ?? tx.income_sources?.name ?? TX_TYPE_LABEL[tx.tx_type];

                    return (
                      <li key={tx.id}>
                        <button
                          type="button"
                          onClick={() => setSelected(tx)}
                          className={cn(
                            "flex min-h-[60px] w-full items-center gap-3 py-2.5 text-left transition-colors active:bg-muted/60",
                            isVoided && "opacity-55",
                          )}
                        >
                          <span
                            className={cn(
                              "grid size-10 shrink-0 place-items-center rounded-[12px]",
                              isTransfer
                                ? "pastel-blue"
                                : isCredit
                                  ? "pastel-mint"
                                  : "dark-icon-tile",
                            )}
                          >
                            <Icon className="size-[18px]" strokeWidth={1.85} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className={cn(
                                "block truncate text-[15px] font-medium text-foreground",
                                isVoided && "line-through",
                              )}
                            >
                              {tx.title}
                            </span>
                            <span className="block truncate text-[13px] text-muted-foreground">
                              {accountSummary(tx)} · {label}
                              {isVoided ? " · Voided" : ""}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "shrink-0 text-[15px] font-semibold tabular-nums",
                              isVoided && "line-through",
                              !isTransfer && isCredit && "text-good",
                              !isTransfer && !isCredit && "text-bad",
                            )}
                          >
                            {isTransfer ? "" : isCredit ? "+" : "−"}
                            {formatPaise(Number(tx.amount_paise))}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          {transactions.length >= limit ? (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setLimit((l) => l + 25)}
                className="press min-h-11 rounded-full border border-border bg-background px-6 text-[14px] font-medium hover:bg-muted"
              >
                Load more
              </button>
            </div>
          ) : null}
        </>
      )}

      <TransactionDialog
        transaction={selected}
        open={Boolean(selected)}
        onOpenChange={(o) => !o && setSelected(null)}
        userId={user?.id}
      />
    </div>
  );
}
