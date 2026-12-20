import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Plus,
  RotateCcw,
  Scale,
  Search,
} from "lucide-react";
import { AppShell, PageTitle } from "@/components/AppShell";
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
import { formatPaise } from "@/lib/money";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/transactions")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { account?: string | undefined } =>
    typeof search["account"] === "string" ? { account: search["account"] } : {},
  head: () => ({
    meta: [
      { title: "Transactions — SpendItWise" },
      {
        name: "description",
        content:
          "View, filter, search, edit, refund, and void all income, expenses, transfers, and adjustments.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Transactions">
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
  if (tx.ledger_postings.length === 0) return "Unassigned account";
  if (tx.tx_type === "transfer") {
    const from = tx.ledger_postings.find((p) => p.posting_role === "transfer_out");
    const to = tx.ledger_postings.find((p) => p.posting_role === "transfer_in");
    return `${from?.financial_accounts?.name ?? "Account"} → ${to?.financial_accounts?.name ?? "Account"}`;
  }
  return tx.ledger_postings[0]?.financial_accounts?.name ?? "Unassigned account";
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

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PageTitle
          title="Transactions"
          subtitle="One unified history for income, expenses, transfers, refunds, and adjustments."
        />
        <Link
          to="/add"
          className="press inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
        >
          <Plus className="size-4" />
          Add transaction
        </Link>
      </div>

      {/* Filters */}
      <div className="panel space-y-3 p-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search description, category, source, account…"
              aria-label="Search transactions"
              className="w-full rounded-xl border border-input bg-surface py-2 pl-9 pr-3 text-xs outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as LedgerTxType | "all")}
            aria-label="Filter by type"
            className="rounded-xl border border-input bg-surface px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
          >
            <option value="all">All types</option>
            <option value="income">Income</option>
            <option value="expense">Expense</option>
            <option value="transfer">Transfer</option>
            <option value="refund">Refund</option>
            <option value="adjustment">Adjustment</option>
          </select>
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            aria-label="Filter by account"
            className="rounded-xl border border-input bg-surface px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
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
            className="rounded-xl border border-input bg-surface px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            className="rounded-xl border border-input bg-surface px-3 py-1.5 outline-none focus:ring-2 focus:ring-ring/40"
          />
          <span className="text-muted-foreground">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            className="rounded-xl border border-input bg-surface px-3 py-1.5 outline-none focus:ring-2 focus:ring-ring/40"
          />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            aria-label="Sort transactions"
            className="rounded-xl border border-input bg-surface px-3 py-1.5 outline-none focus:ring-2 focus:ring-ring/40"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="highest">Highest amount</option>
            <option value="lowest">Lowest amount</option>
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as "active" | "all")}
            aria-label="Filter by status"
            className="rounded-xl border border-input bg-surface px-3 py-1.5 outline-none focus:ring-2 focus:ring-ring/40"
          >
            <option value="active">Active only</option>
            <option value="all">Include voided</option>
          </select>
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
              className="ml-auto text-xs font-medium text-primary hover:underline"
            >
              Reset filters
            </button>
          ) : null}
        </div>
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
        <div className="panel p-10 text-center">
          <p className="text-sm font-medium">
            {hasFilters ? "No transactions match these filters." : "No transactions recorded yet."}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Record income, expenses, or transfers to build your unified ledger.
          </p>
          {!hasFilters ? (
            <Link
              to="/add"
              className="press mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-medium text-primary-foreground"
            >
              <Plus className="size-3.5" />
              Add transaction
            </Link>
          ) : null}
        </div>
      ) : (
        <>
          <ul className="panel divide-y divide-border/60 overflow-hidden">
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
                <li
                  key={tx.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelected(tx)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter" || ev.key === " ") {
                      ev.preventDefault();
                      setSelected(tx);
                    }
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-3.5 px-4 py-3 transition-colors hover:bg-muted/40 focus:bg-muted/40 focus:outline-none",
                    isVoided && "opacity-55",
                  )}
                >
                  <div
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-xl",
                      isTransfer
                        ? "bg-muted text-foreground"
                        : isCredit
                          ? "bg-good/15 text-good"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    <Icon className="size-4" strokeWidth={1.75} aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className={cn("truncate text-sm font-medium", isVoided && "line-through")}>
                        {tx.title}
                      </p>
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        {TX_TYPE_LABEL[tx.tx_type]}
                      </span>
                      {tx.metadata?.["kind"] === "card_cashback" ? (
                        <span className="rounded bg-good/15 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-good">
                          Cashback
                        </span>
                      ) : null}
                      {tx.payment_group_id ? (
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-primary">
                          Linked payment
                        </span>
                      ) : null}
                      {isVoided ? (
                        <span className="rounded bg-bad/15 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-bad">
                          Voided
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate font-mono text-[11px] text-faint">
                      {tx.occurred_on} · {accountSummary(tx)} · {label}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 font-mono text-sm font-medium tabular-nums",
                      isVoided && "line-through",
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

          {transactions.length >= limit ? (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setLimit((l) => l + 25)}
                className="press rounded-xl border border-border bg-surface px-5 py-2 text-xs font-medium hover:bg-muted"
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
