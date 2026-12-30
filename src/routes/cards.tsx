import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CreditCard,
  FileText,
  Gift,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { CardActionsDialog, type CardActionMode } from "@/components/CardActionsDialog";
import { CreditCardDialog } from "@/components/CreditCardDialog";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import { TransactionDialog } from "@/components/TransactionDialog";
import { useSession } from "@/hooks/useSession";
import {
  CARD_NETWORK_LABEL,
  useCardStatements,
  useCreditCards,
  type CreditCardSummaryRow,
} from "@/lib/cards";
import { computeUtilizationBps, formatUtilizationPct } from "@/lib/finance-math";
import {
  TX_TYPE_LABEL,
  useLedgerTransactions,
  useSetAccountStatus,
  type LedgerTransactionDetail,
} from "@/lib/ledger";
import { formatPaise, sumPaise } from "@/lib/money";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/cards")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Credit cards — SpendItWise" },
      {
        name: "description",
        content:
          "Track credit limits, utilization, billing cycles, statements, repayments, cashback, and overpayments safely.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Credit cards">
      <CardsPage />
    </AppShell>
  ),
});

function CardsPage() {
  const { user, openAuthModal } = useSession();
  const { data: cards = [], isLoading, isError, refetch } = useCreditCards(user?.id);
  const setStatus = useSetAccountStatus();

  const [cardDialogOpen, setCardDialogOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardSummaryRow | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionMode, setActionMode] = useState<CardActionMode>("purchase");
  const [actionOpen, setActionOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<LedgerTransactionDetail | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const activeCards = useMemo(() => cards.filter((c) => c.status === "active"), [cards]);
  const archivedCards = useMemo(() => cards.filter((c) => c.status === "archived"), [cards]);
  const selectedCard = useMemo(
    () => cards.find((c) => c.account_id === selectedId) ?? activeCards[0] ?? null,
    [cards, activeCards, selectedId],
  );

  const { data: statements = [] } = useCardStatements(
    user?.id,
    selectedCard?.account_id ?? undefined,
  );
  const { data: cardTxs = [] } = useLedgerTransactions(user?.id, {
    accountId: selectedCard?.account_id ?? "unassigned",
    status: "all",
    limit: 40,
  });

  const totals = useMemo(() => {
    const owed = sumPaise(activeCards.map((c) => Number(c.owed_paise ?? 0)));
    const credit = sumPaise(activeCards.map((c) => Number(c.overpaid_paise ?? 0)));
    const limit = sumPaise(activeCards.map((c) => Number(c.credit_limit_paise ?? 0)));
    const available = limit - owed;
    const utilBps = computeUtilizationBps(owed, limit);
    return { owed, credit, limit, available, utilBps };
  }, [activeCards]);

  function openAction(card: CreditCardSummaryRow, mode: CardActionMode) {
    if (!user) {
      openAuthModal("Sign in to manage credit cards.");
      return;
    }
    setSelectedId(card.account_id ?? null);
    setActionMode(mode);
    setActionOpen(true);
  }

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle
          title="Credit cards"
          subtitle="Limits, statements, repayments, and cashback — kept separate from liquid cash."
        />
        <button
          type="button"
          onClick={() => {
            if (!user) {
              openAuthModal("Sign in to add a credit card.");
              return;
            }
            setEditingCard(null);
            setCardDialogOpen(true);
          }}
          className="press inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground"
        >
          <Plus className="size-4" />
          Add card
        </button>
      </div>

      {/* Pastel summary strip — NEVER adds credit limit into cash */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="pastel-peach flex min-h-[126px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Total card owed</p>
          <div>
            <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular">
              {formatPaise(totals.owed)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">
              {totals.credit > 0
                ? `+${formatPaise(totals.credit)} credit balance`
                : `${activeCards.length} active card${activeCards.length === 1 ? "" : "s"}`}
            </p>
          </div>
        </div>
        <div className="pastel-blue flex min-h-[126px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Available credit</p>
          <div>
            <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular">
              {formatPaise(totals.available)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">Not spendable cash</p>
          </div>
        </div>
        <div className="pastel-lavender flex min-h-[126px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Total credit limit</p>
          <div>
            <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular">
              {formatPaise(totals.limit)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">Combined active limits</p>
          </div>
        </div>
        <div
          className={cn(
            "flex min-h-[126px] flex-col justify-between rounded-[20px] p-4",
            totals.utilBps > 5000
              ? "pastel-peach"
              : totals.utilBps > 3000
                ? "pastel-cream"
                : "pastel-mint",
          )}
        >
          <p className="pastel-sub text-[13px] font-medium">Overall utilization</p>
          <div>
            <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular">
              {formatUtilizationPct(totals.utilBps)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">Under 30% is healthy</p>
          </div>
        </div>
      </section>

      {isError ? (
        <QueryErrorBanner
          message="Couldn't load your credit cards."
          onRetry={() => void refetch()}
        />
      ) : null}

      {isLoading ? (
        <PanelSkeleton rows={3} />
      ) : !user ? (
        <div className="panel p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Sign in to add credit cards and track statements, limits, and cashback.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Sign in to manage credit cards.")}
            className="press mt-4 min-h-11 rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground"
          >
            Sign in
          </button>
        </div>
      ) : activeCards.length === 0 ? (
        <div className="panel flex flex-col items-center p-10 text-center">
          <span className="pastel-cream grid size-14 place-items-center rounded-2xl">
            <CreditCard className="size-6" />
          </span>
          <h2 className="mt-4 text-lg font-bold">Add your first credit card</h2>
          <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
            Enter only a nickname, limit, and billing cycle. No full card number, CVV, PIN, or bank
            login is ever asked.
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingCard(null);
              setCardDialogOpen(true);
            }}
            className="press mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground"
          >
            <Plus className="size-4" />
            Add credit card
          </button>
        </div>
      ) : (
        <>
          {/* Cards grid */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {activeCards.map((c) => {
              const isSelected = selectedCard?.account_id === c.account_id;
              const owed = Number(c.owed_paise ?? 0);
              const overpaid = Number(c.overpaid_paise ?? 0);
              const limit = Number(c.credit_limit_paise ?? 0);
              const avail = Number(c.available_credit_paise ?? 0);
              const utilBps = Number(c.utilization_bps ?? 0);
              const utilPctBar = Math.min(100, utilBps / 100);

              return (
                <div
                  key={c.account_id}
                  onClick={() => setSelectedId(c.account_id ?? null)}
                  className={cn(
                    "cursor-pointer space-y-4 rounded-[22px] p-5 transition-shadow",
                    isSelected ? "pastel-cream ring-1 ring-black/15 dark:ring-white/20" : "panel",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "grid size-11 shrink-0 place-items-center rounded-2xl",
                          isSelected ? "white-icon-tile" : "dark-icon-tile",
                        )}
                      >
                        <CreditCard className="size-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-[16px] font-bold">{c.name}</h3>
                        <p
                          className={cn(
                            "truncate text-[13px]",
                            isSelected ? "pastel-sub" : "text-muted-foreground",
                          )}
                        >
                          {c.issuer_name ?? "Credit card"}
                          {c.network ? ` · ${CARD_NETWORK_LABEL[c.network] ?? c.network}` : ""}
                          {c.last4 ? ` · •••• ${c.last4}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      {overpaid > 0 ? (
                        <>
                          <p className="figure-md text-[20px] text-good tabular">
                            +{formatPaise(overpaid)}
                          </p>
                          <p className="text-[12px] font-medium text-good">Credit balance</p>
                        </>
                      ) : (
                        <>
                          <p className="figure-md text-[20px] tabular">{formatPaise(owed)}</p>
                          <p
                            className={cn(
                              "text-[12px]",
                              isSelected ? "pastel-sub" : "text-muted-foreground",
                            )}
                          >
                            Current owed
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Utilization bar */}
                  <div className="space-y-1.5">
                    <div
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-1 text-[12px]",
                        isSelected ? "pastel-sub" : "text-muted-foreground",
                      )}
                    >
                      <span>Utilization {formatUtilizationPct(utilBps)}</span>
                      <span className="tabular">
                        Available: <strong>{formatPaise(avail)}</strong> / {formatPaise(limit)}
                      </span>
                    </div>
                    <div
                      className={cn(
                        "h-2 overflow-hidden rounded-full",
                        isSelected ? "bg-surface/80" : "bg-muted",
                      )}
                    >
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          c.over_limit || utilBps > 5000
                            ? "bg-bad"
                            : utilBps > 3000
                              ? "bg-warn"
                              : "bg-primary",
                        )}
                        style={{ width: `${utilPctBar}%` }}
                      />
                    </div>
                    {c.over_limit ? (
                      <p className="text-[12px] font-semibold text-bad">Over credit limit</p>
                    ) : null}
                  </div>

                  <div
                    className={cn(
                      "grid grid-cols-2 gap-3 rounded-2xl p-3.5 text-[13px]",
                      isSelected ? "bg-surface/75" : "bg-muted/60",
                    )}
                  >
                    <div>
                      <span className="block text-[12px] text-muted-foreground">Statement due</span>
                      <span className="mt-0.5 block font-semibold text-foreground tabular">
                        {formatPaise(Number(c.remaining_statement_due_paise ?? 0))}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {c.statement_source}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[12px] text-muted-foreground">Next due date</span>
                      <span className="mt-0.5 block font-semibold text-foreground tabular">
                        {c.next_due_date ?? "—"}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => openAction(c, "purchase")}
                      className="press inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground"
                    >
                      <ShoppingBag className="size-3.5" />
                      Purchase
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction(c, "repayment")}
                      className="press inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-medium text-foreground hover:bg-muted"
                    >
                      <Wallet className="size-3.5" />
                      Record payment
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction(c, "cashback")}
                      className="press inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-medium text-foreground hover:bg-muted"
                    >
                      <Gift className="size-3.5" />
                      Cashback
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction(c, "statement")}
                      className="press inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-medium text-foreground hover:bg-muted"
                    >
                      <FileText className="size-3.5" />
                      Statement
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction(c, "reconcile")}
                      className="press inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[13px] font-medium text-foreground hover:bg-muted"
                    >
                      <Scale className="size-3.5" />
                      Reconcile
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCard(c);
                        setCardDialogOpen(true);
                      }}
                      aria-label={`Edit ${c.name}`}
                      className="press inline-flex min-h-10 items-center gap-1 rounded-full border border-border bg-surface px-3 text-[13px] text-muted-foreground hover:text-foreground"
                    >
                      <Pencil className="size-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!c.account_id) return;
                        try {
                          await setStatus.mutateAsync({ id: c.account_id, status: "archived" });
                          toast.success(
                            `${c.name} archived — balances remain in tracked net position`,
                          );
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : "Could not archive");
                        }
                      }}
                      aria-label={`Archive ${c.name}`}
                      className="press inline-flex min-h-10 items-center gap-1 rounded-full border border-border bg-surface px-3 text-[13px] text-muted-foreground hover:text-foreground"
                    >
                      <Archive className="size-3.5" />
                      Archive
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Card Detail + Dark Repayment Action Card */}
          {selectedCard ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
              <section className="panel space-y-5 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[18px] font-bold">{selectedCard.name} details</h2>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">
                      Last cycle: {selectedCard.latest_stmt_start} to {selectedCard.latest_stmt_end}{" "}
                      · Unbilled: {selectedCard.current_cycle_start} to{" "}
                      {selectedCard.current_cycle_end}
                    </p>
                  </div>
                  <span className="rounded-full bg-muted px-3 py-1.5 text-[12px] font-medium text-foreground">
                    {selectedCard.due_mode === "fixed_day"
                      ? `Due day ${selectedCard.due_day}`
                      : `Due +${selectedCard.due_offset_days}d`}
                  </span>
                </div>

                {selectedCard.statement_snapshot_differs ? (
                  <div className="pastel-cream flex items-start gap-2.5 rounded-2xl p-3.5 text-[13px]">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>
                      Backdated edits changed the live calculated balance (
                      {formatPaise(Number(selectedCard.live_stmt_recomputed_paise ?? 0))}) versus
                      the saved snapshot (
                      {formatPaise(Number(selectedCard.snapshot_calculated_balance_paise ?? 0))}).
                      Open Statement to refresh explicitly.
                    </span>
                  </div>
                ) : null}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="pastel-peach rounded-2xl p-3.5">
                    <p className="pastel-sub text-[12px]">Statement balance</p>
                    <p className="figure-md mt-1 text-[16px] tabular">
                      {formatPaise(Number(selectedCard.statement_balance_paise ?? 0))}
                    </p>
                    <p className="pastel-sub text-[11px]">{selectedCard.statement_source}</p>
                  </div>
                  <div className="pastel-mint rounded-2xl p-3.5">
                    <p className="pastel-sub text-[12px]">Payments after stmt</p>
                    <p className="figure-md mt-1 text-[16px] tabular">
                      {formatPaise(Number(selectedCard.payments_after_stmt_paise ?? 0))}
                    </p>
                    <p className="pastel-sub text-[11px]">
                      Ref {formatPaise(Number(selectedCard.refunds_after_stmt_paise ?? 0))} · CB{" "}
                      {formatPaise(Number(selectedCard.cashback_credits_after_stmt_paise ?? 0))}
                    </p>
                  </div>
                  <div className="pastel-blue rounded-2xl p-3.5">
                    <p className="pastel-sub text-[12px]">Unbilled spend</p>
                    <p className="figure-md mt-1 text-[16px] tabular">
                      {formatPaise(Number(selectedCard.unbilled_spend_paise ?? 0))}
                    </p>
                    <p className="pastel-sub text-[11px]">
                      Net {formatPaise(Number(selectedCard.unbilled_net_paise ?? 0))}
                    </p>
                  </div>
                  <div className="pastel-lavender rounded-2xl p-3.5">
                    <p className="pastel-sub text-[12px]">Minimum due</p>
                    <p className="figure-md mt-1 text-[16px] tabular">
                      {selectedCard.min_due_paise !== null &&
                      selectedCard.min_due_paise !== undefined
                        ? formatPaise(Number(selectedCard.min_due_paise))
                        : "Not set"}
                    </p>
                    <p className="pastel-sub text-[11px]">Lender figure</p>
                  </div>
                </div>

                {/* Historical statements */}
                <div>
                  <h3 className="mb-2 text-[14px] font-semibold">Statement history</h3>
                  {statements.length === 0 ? (
                    <p className="rounded-2xl bg-muted/60 px-4 py-3 text-[13px] text-muted-foreground">
                      No saved statements yet. Tap <strong>Statement</strong> to log your actual
                      lender statement balance and freeze a snapshot.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[480px] text-left text-[13px]">
                        <thead className="border-b border-border text-[12px] text-muted-foreground">
                          <tr>
                            <th className="py-2 pr-3 font-medium">Statement date</th>
                            <th className="py-2 pr-3 font-medium">Due date</th>
                            <th className="py-2 pr-3 text-right font-medium">Snapshot</th>
                            <th className="py-2 pr-3 text-right font-medium">Lender stmt</th>
                            <th className="py-2 text-right font-medium">Min due</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/70">
                          {statements.map((s) => (
                            <tr key={s.id}>
                              <td className="py-2.5 pr-3 tabular">{s.period_end}</td>
                              <td className="py-2.5 pr-3 tabular">{s.due_date}</td>
                              <td className="py-2.5 pr-3 text-right tabular">
                                {formatPaise(Number(s.calculated_balance_paise))}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-semibold tabular">
                                {s.user_statement_balance_paise !== null
                                  ? formatPaise(Number(s.user_statement_balance_paise))
                                  : "—"}
                              </td>
                              <td className="py-2.5 text-right tabular">
                                {s.min_due_paise !== null
                                  ? formatPaise(Number(s.min_due_paise))
                                  : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Card activity */}
                <div>
                  <h3 className="mb-2 text-[14px] font-semibold">Card activity</h3>
                  {cardTxs.length === 0 ? (
                    <p className="rounded-2xl bg-muted/60 px-4 py-3 text-[13px] text-muted-foreground">
                      No transactions posted on this card yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-border/70">
                      {cardTxs.map((tx) => {
                        const isBilled =
                          selectedCard.latest_stmt_end &&
                          tx.occurred_on <= selectedCard.latest_stmt_end;
                        return (
                          <button
                            key={tx.id}
                            type="button"
                            onClick={() => setSelectedTx(tx)}
                            className="flex min-h-[58px] w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-muted/60"
                          >
                            <span className="dark-icon-tile grid size-10 shrink-0 place-items-center rounded-xl">
                              <CreditCard className="size-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p
                                className={cn(
                                  "truncate text-[14px] font-medium",
                                  tx.status === "voided" && "text-muted-foreground line-through",
                                )}
                              >
                                {tx.title}
                              </p>
                              <p className="truncate text-[12px] text-muted-foreground">
                                {tx.occurred_on} · {TX_TYPE_LABEL[tx.tx_type]} ·{" "}
                                {tx.metadata?.["kind"] === "card_cashback"
                                  ? "Cashback"
                                  : isBilled
                                    ? "Billed"
                                    : "Unbilled"}
                                {tx.status === "voided" ? " · Voided" : ""}
                              </p>
                            </div>
                            <span
                              className={cn(
                                "shrink-0 text-[14px] font-semibold tabular",
                                tx.tx_type === "expense" ? "text-foreground" : "text-good",
                                tx.status === "voided" && "text-muted-foreground line-through",
                              )}
                            >
                              {tx.tx_type === "expense" ? "+" : "−"}
                              {formatPaise(Number(tx.amount_paise))}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              {/* Dark feature action card (manual ledger repayment only — never claims bank payment!) */}
              <aside className="dark-feature-card relative flex flex-col justify-between overflow-hidden rounded-[22px] p-5 lg:self-start">
                <div
                  aria-hidden
                  className="pointer-events-none absolute -bottom-10 -right-10 size-44 rounded-full border border-white/10"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute -bottom-4 -right-4 size-32 rounded-full border border-white/10"
                />
                <div className="relative space-y-2">
                  <span className="dark-feature-sub text-[12px] font-medium">
                    Next statement due
                  </span>
                  <p className="text-[20px] font-bold leading-snug">{selectedCard.name}</p>
                  <p className="figure-xl text-[30px] leading-tight tabular">
                    {formatPaise(Number(selectedCard.remaining_statement_due_paise ?? 0))}
                  </p>
                  <p className="dark-feature-sub text-[13px] leading-relaxed">
                    Due {selectedCard.next_due_date ?? "date not set"}. After paying in your bank
                    app, log it here to keep your balance exact.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openAction(selectedCard, "repayment")}
                  className="dark-feature-cta press relative mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-full px-4 text-sm font-semibold"
                >
                  Review &amp; record payment
                </button>
              </aside>
            </div>
          ) : null}
        </>
      )}

      {/* Archived cards */}
      {archivedCards.length > 0 ? (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="min-h-10 text-[13px] font-medium text-muted-foreground hover:text-foreground"
          >
            {showArchived ? "Hide" : "Show"} archived cards ({archivedCards.length})
          </button>
          {showArchived ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {archivedCards.map((c) => (
                <div
                  key={c.account_id}
                  className="panel flex items-center justify-between gap-3 p-4 opacity-80"
                >
                  <div>
                    <p className="text-sm font-semibold">{c.name}</p>
                    <p className="text-[12px] text-muted-foreground">
                      Owed: {formatPaise(Number(c.owed_paise ?? 0))} (still counted in net position)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!c.account_id) return;
                      try {
                        await setStatus.mutateAsync({ id: c.account_id, status: "active" });
                        toast.success(`${c.name} restored`);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Could not restore");
                      }
                    }}
                    className="press inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border px-4 text-xs font-medium hover:bg-muted"
                  >
                    <RotateCcw className="size-3.5" />
                    Restore
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <CreditCardDialog
        open={cardDialogOpen}
        onOpenChange={setCardDialogOpen}
        editing={editingCard}
      />
      <CardActionsDialog
        card={selectedCard}
        mode={actionMode}
        open={actionOpen}
        onOpenChange={setActionOpen}
        userId={user?.id}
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
