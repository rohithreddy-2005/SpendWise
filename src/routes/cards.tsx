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
    <div className="space-y-6 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle
          title="Credit cards"
          subtitle="Limits, statements, repayments, cashback, and overpayments — kept strictly separate from cash."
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
          className="press inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground"
        >
          <Plus className="size-4" />
          Add card
        </button>
      </div>

      {/* Totals strip — NEVER adds credit limit into cash */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="panel px-4 py-4">
          <p className="label-meta text-muted-foreground">Total card owed</p>
          <p className="figure-md mt-1.5 text-2xl tabular-nums">{formatPaise(totals.owed)}</p>
          {totals.credit > 0 ? (
            <p className="mt-1 text-[11px] font-medium text-good">
              +{formatPaise(totals.credit)} credit balance
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-muted-foreground">
              {activeCards.length} active card{activeCards.length === 1 ? "" : "s"}
            </p>
          )}
        </div>
        <div className="panel px-4 py-4">
          <p className="label-meta text-muted-foreground">Available credit</p>
          <p className="figure-md mt-1.5 text-2xl tabular-nums">{formatPaise(totals.available)}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Not spendable bank cash</p>
        </div>
        <div className="panel px-4 py-4">
          <p className="label-meta text-muted-foreground">Total credit limit</p>
          <p className="figure-md mt-1.5 text-2xl tabular-nums">{formatPaise(totals.limit)}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Combined active limits</p>
        </div>
        <div className="panel px-4 py-4">
          <p className="label-meta text-muted-foreground">Overall utilization</p>
          <p
            className={cn(
              "figure-md mt-1.5 text-2xl tabular-nums",
              totals.utilBps > 5000
                ? "text-bad"
                : totals.utilBps > 3000
                  ? "text-warn"
                  : "text-good",
            )}
          >
            {formatUtilizationPct(totals.utilBps)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Under 30% is healthy</p>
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
            className="press mt-4 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            Sign in
          </button>
        </div>
      ) : activeCards.length === 0 ? (
        <div className="panel flex flex-col items-center p-10 text-center">
          <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
            <CreditCard className="size-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold">Add your first credit card</h2>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
            Enter only a nickname, limit, and billing cycle. No card number, CVV, or bank login is
            ever asked.
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingCard(null);
              setCardDialogOpen(true);
            }}
            className="press mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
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
                  className={cn(
                    "panel cursor-pointer space-y-4 p-5 transition-shadow",
                    isSelected && "ring-2 ring-primary/50",
                  )}
                  onClick={() => setSelectedId(c.account_id ?? null)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-base font-semibold">{c.name}</h3>
                      <p className="text-xs text-muted-foreground">
                        {c.issuer_name ?? "Credit card"}
                        {c.network ? ` · ${CARD_NETWORK_LABEL[c.network] ?? c.network}` : ""}
                        {c.last4 ? ` · •••• ${c.last4}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      {overpaid > 0 ? (
                        <>
                          <p className="font-mono text-lg font-semibold text-good tabular-nums">
                            +{formatPaise(overpaid)}
                          </p>
                          <p className="text-[10px] font-medium text-good">Credit balance</p>
                        </>
                      ) : (
                        <>
                          <p className="font-mono text-lg font-semibold tabular-nums">
                            {formatPaise(owed)}
                          </p>
                          <p className="text-[10px] text-muted-foreground">Current owed</p>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Utilization bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Utilization: {formatUtilizationPct(utilBps)}</span>
                      <span>
                        Avail credit:{" "}
                        <strong className="font-mono text-foreground">{formatPaise(avail)}</strong>{" "}
                        / {formatPaise(limit)}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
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
                      <p className="text-[11px] font-medium text-bad">Over credit limit</p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/40 p-3 text-[11px]">
                    <div>
                      <span className="text-muted-foreground block">Statement due</span>
                      <span className="font-mono font-semibold text-foreground tabular-nums">
                        {formatPaise(Number(c.remaining_statement_due_paise ?? 0))}
                      </span>
                      <span className="ml-1 text-[10px] text-muted-foreground">
                        ({c.statement_source})
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Next due date</span>
                      <span className="font-mono font-semibold text-foreground">
                        {c.next_due_date ?? "—"}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => openAction(c, "purchase")}
                      className="press inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
                    >
                      <ShoppingBag className="size-3" />
                      Purchase / fee
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction(c, "repayment")}
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                      <Wallet className="size-3" />
                      Pay bill
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction(c, "cashback")}
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                      <Gift className="size-3" />
                      Cashback
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction(c, "statement")}
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                      <FileText className="size-3" />
                      Statement
                    </button>
                    <button
                      type="button"
                      onClick={() => openAction(c, "reconcile")}
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                      <Scale className="size-3" />
                      Reconcile
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCard(c);
                        setCardDialogOpen(true);
                      }}
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="size-3" />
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
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Archive className="size-3" />
                      Archive
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Card Detail Panel: billing cycle, statements, transactions */}
          {selectedCard ? (
            <section className="panel space-y-5 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold">
                    {selectedCard.name} details
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Last cycle: {selectedCard.latest_stmt_start} to {selectedCard.latest_stmt_end} ·
                    Current unbilled cycle: {selectedCard.current_cycle_start} to{" "}
                    {selectedCard.current_cycle_end}
                  </p>
                </div>
                <div className="text-xs text-muted-foreground">
                  Due rule:{" "}
                  <strong className="text-foreground">
                    {selectedCard.due_mode === "fixed_day"
                      ? `Day ${selectedCard.due_day} of month`
                      : `${selectedCard.due_offset_days} days after statement`}
                  </strong>
                </div>
              </div>

              {selectedCard.statement_snapshot_differs ? (
                <div className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />
                  <span>
                    Backdated edits changed the live calculated cycle balance (
                    {formatPaise(Number(selectedCard.live_stmt_recomputed_paise ?? 0))}) versus the
                    saved snapshot (
                    {formatPaise(Number(selectedCard.snapshot_calculated_balance_paise ?? 0))}).
                    Historical snapshot stays frozen unless you explicitly refresh it in Statement.
                  </span>
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                  <p className="text-[11px] text-muted-foreground">Statement balance</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatPaise(Number(selectedCard.statement_balance_paise ?? 0))}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    Source: {selectedCard.statement_source}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                  <p className="text-[11px] text-muted-foreground">Payments since statement</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold text-good tabular-nums">
                    {formatPaise(Number(selectedCard.payments_after_stmt_paise ?? 0))}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    Refunds: {formatPaise(Number(selectedCard.refunds_after_stmt_paise ?? 0))} · CB:{" "}
                    {formatPaise(Number(selectedCard.cashback_credits_after_stmt_paise ?? 0))}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                  <p className="text-[11px] text-muted-foreground">Unbilled spend</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatPaise(Number(selectedCard.unbilled_spend_paise ?? 0))}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    Net: {formatPaise(Number(selectedCard.unbilled_net_paise ?? 0))}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/40 px-3 py-2.5">
                  <p className="text-[11px] text-muted-foreground">Minimum due</p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {selectedCard.min_due_paise !== null && selectedCard.min_due_paise !== undefined
                      ? formatPaise(Number(selectedCard.min_due_paise))
                      : "Not entered"}
                  </p>
                  <p className="text-[10px] text-muted-foreground">User-entered lender figure</p>
                </div>
              </div>

              {/* Historical statements */}
              <div>
                <h3 className="label-meta mb-2 text-muted-foreground">Statement history</h3>
                {statements.length === 0 ? (
                  <p className="rounded-xl bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
                    No saved statements yet. Click <strong>Statement</strong> to log your actual
                    lender statement balance and freeze a snapshot.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px] text-left text-xs">
                      <thead className="border-b border-border text-muted-foreground">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Statement date</th>
                          <th className="py-2 pr-3 font-medium">Due date</th>
                          <th className="py-2 pr-3 text-right font-medium">Snapshot calc</th>
                          <th className="py-2 pr-3 text-right font-medium">Lender statement</th>
                          <th className="py-2 text-right font-medium">Min due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {statements.map((s) => (
                          <tr key={s.id}>
                            <td className="py-2 pr-3 font-mono">{s.period_end}</td>
                            <td className="py-2 pr-3 font-mono">{s.due_date}</td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums">
                              {formatPaise(Number(s.calculated_balance_paise))}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">
                              {s.user_statement_balance_paise !== null
                                ? formatPaise(Number(s.user_statement_balance_paise))
                                : "—"}
                            </td>
                            <td className="py-2 text-right font-mono tabular-nums">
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

              {/* Card ledger activity */}
              <div>
                <h3 className="label-meta mb-2 text-muted-foreground">Card activity</h3>
                {cardTxs.length === 0 ? (
                  <p className="rounded-xl bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
                    No transactions posted on this card yet.
                  </p>
                ) : (
                  <div className="divide-y divide-border/60">
                    {cardTxs.map((tx) => {
                      const isBilled =
                        selectedCard.latest_stmt_end &&
                        tx.occurred_on <= selectedCard.latest_stmt_end;
                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => setSelectedTx(tx)}
                          className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-xs transition-colors hover:bg-muted/40 rounded-lg px-2"
                        >
                          <div className="min-w-0">
                            <p
                              className={cn(
                                "truncate font-medium",
                                tx.status === "voided" && "line-through text-muted-foreground",
                              )}
                            >
                              {tx.title}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {tx.occurred_on} · {TX_TYPE_LABEL[tx.tx_type]} ·{" "}
                              {tx.metadata?.["kind"] === "card_cashback"
                                ? "Cashback/Reward"
                                : isBilled
                                  ? "Billed"
                                  : "Unbilled"}
                              {tx.status === "voided" ? " · Voided" : ""}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 font-mono font-semibold tabular-nums",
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
          ) : null}
        </>
      )}

      {/* Archived cards */}
      {archivedCards.length > 0 ? (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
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
                    <p className="text-sm font-medium">{c.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Owed: {formatPaise(Number(c.owed_paise ?? 0))} (still counted in tracked net
                      position)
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
                    className="press inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    <RotateCcw className="size-3" />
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
