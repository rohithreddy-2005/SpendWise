import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useRecordCardRepayment,
  useUpsertCardStatement,
  type CreditCardSummaryRow,
} from "@/lib/cards";
import { useCategories } from "@/lib/data";
import {
  CASHBACK_KIND_LABEL,
  isAssetAccount,
  useAccounts,
  useIncomeSources,
  useLedgerTransactions,
  useReconcileAccount,
  useRecordCardCashback,
  useRecordTransaction,
  type CashbackKind,
} from "@/lib/ledger";
import {
  formatPaise,
  newClientRequestId,
  paiseToInputString,
  parseRupeesToPaise,
  todayIST,
} from "@/lib/money";

export type CardActionMode = "purchase" | "repayment" | "cashback" | "statement" | "reconcile";

interface CardActionsDialogProps {
  card: CreditCardSummaryRow | null;
  mode: CardActionMode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string | undefined;
}

export function CardActionsDialog({
  card,
  mode,
  open,
  onOpenChange,
  userId,
}: CardActionsDialogProps) {
  const { data: accounts = [] } = useAccounts(userId);
  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.status === "active" && a.id && isAssetAccount(a)),
    [accounts],
  );
  const { data: categories = [] } = useCategories();
  const { data: incomeSources = [] } = useIncomeSources(userId);
  const { data: cardExpenses = [] } = useLedgerTransactions(userId, {
    type: "expense",
    status: "active",
    accountId: card?.account_id ?? "all",
    limit: 50,
  });

  const recordTx = useRecordTransaction();
  const repay = useRecordCardRepayment();
  const cashback = useRecordCardCashback();
  const upsertStmt = useUpsertCardStatement();
  const reconcile = useReconcileAccount();

  const [amount, setAmount] = useState("");
  const [minDue, setMinDue] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => todayIST());
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [recalcSnapshot, setRecalcSnapshot] = useState(false);
  const [fromAccountId, setFromAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [cashbackKind, setCashbackKind] = useState<CashbackKind>("card_cashback");
  const [incomeSourceId, setIncomeSourceId] = useState("");
  const [relatedTxId, setRelatedTxId] = useState("");
  const [rewardProgram, setRewardProgram] = useState("");
  const [isCreditBal, setIsCreditBal] = useState(false);
  const [reqId, setReqId] = useState(() => newClientRequestId());
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !card) return;
    setErrMsg(null);
    setReqId(newClientRequestId());
    setDate(todayIST());
    setNote("");
    setTitle("");
    setMinDue("");
    setRewardProgram("");
    setRelatedTxId("");
    setRecalcSnapshot(false);
    setCashbackKind("card_cashback");
    setFromAccountId(assetAccounts[0]?.id ?? "");

    const interestCat = categories.find((c) => c.name.toLowerCase() === "interest & fees");
    setCategoryId(interestCat?.id ?? categories[0]?.id ?? "");
    const rewardsSrc = incomeSources.find((s) => s.name.toLowerCase() === "rewards & cashback");
    setIncomeSourceId(rewardsSrc?.id ?? incomeSources[0]?.id ?? "");

    if (mode === "repayment") {
      const suggested = Number(card.remaining_statement_due_paise ?? card.owed_paise ?? 0);
      setAmount(suggested > 0 ? paiseToInputString(suggested) : "");
    } else if (mode === "statement") {
      setPeriodStart(card.latest_stmt_start ?? "");
      setPeriodEnd(card.latest_stmt_end ?? todayIST());
      setDueDate(card.next_due_date ?? "");
      setAmount(
        card.user_statement_balance_paise !== null &&
          card.user_statement_balance_paise !== undefined
          ? paiseToInputString(Number(card.user_statement_balance_paise))
          : paiseToInputString(Number(card.statement_balance_paise ?? 0)),
      );
      setMinDue(
        card.min_due_paise !== null && card.min_due_paise !== undefined
          ? paiseToInputString(Number(card.min_due_paise))
          : "",
      );
    } else if (mode === "reconcile") {
      const raw = Number(card.raw_balance_paise ?? 0);
      setIsCreditBal(raw > 0);
      setAmount(paiseToInputString(Math.abs(raw)));
    } else {
      setAmount("");
    }
  }, [open, card, mode, assetAccounts, categories, incomeSources]);

  if (!card?.account_id) return null;
  const busy =
    recordTx.isPending ||
    repay.isPending ||
    cashback.isPending ||
    upsertStmt.isPending ||
    reconcile.isPending;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !card?.account_id) return;
    setErrMsg(null);

    try {
      if (mode === "purchase") {
        const paise = parseRupeesToPaise(amount);
        if (!categoryId) throw new Error("Choose a category");
        await recordTx.mutateAsync({
          txType: "expense",
          amountPaise: paise,
          occurredOn: date,
          title: title.trim() || "Card purchase / fee",
          accountId: card.account_id,
          expenseCategoryId: categoryId,
          note: note.trim() || null,
          clientRequestId: reqId,
        });
        toast.success(`Card expense logged: ${formatPaise(paise)}`);
      } else if (mode === "repayment") {
        const paise = parseRupeesToPaise(amount);
        if (!fromAccountId) throw new Error("Select the bank or cash account paying this card");
        await repay.mutateAsync({
          cardAccountId: card.account_id,
          fromAccountId,
          amountPaise: paise,
          occurredOn: date,
          title: title.trim() || `Credit card repayment · ${card.name}`,
          note: note.trim() || null,
          clientRequestId: reqId,
        });
        toast.success(`Card repayment recorded: ${formatPaise(paise)}`);
      } else if (mode === "cashback") {
        const paise = parseRupeesToPaise(amount);
        const targetId = cashbackKind === "bank_cashback" ? fromAccountId : card.account_id;
        if (!targetId) throw new Error("Select a destination account");
        if (cashbackKind === "purchase_rebate" && !relatedTxId) {
          throw new Error("Select the original purchase receiving this rebate");
        }
        await cashback.mutateAsync({
          cashbackKind,
          accountId: targetId,
          amountPaise: paise,
          occurredOn: date,
          title: title.trim() || CASHBACK_KIND_LABEL[cashbackKind],
          incomeSourceId: cashbackKind === "purchase_rebate" ? null : incomeSourceId || null,
          relatedTxId: cashbackKind === "purchase_rebate" ? relatedTxId : null,
          rewardProgram: rewardProgram.trim() || null,
          note: note.trim() || null,
          clientRequestId: reqId,
        });
        toast.success(`${CASHBACK_KIND_LABEL[cashbackKind]} recorded: ${formatPaise(paise)}`);
      } else if (mode === "statement") {
        if (!periodEnd) throw new Error("Enter statement closing date");
        const stmtPaise = amount.trim() ? parseRupeesToPaise(amount, { allowZero: true }) : null;
        const minDuePaise = minDue.trim() ? parseRupeesToPaise(minDue, { allowZero: true }) : null;
        await upsertStmt.mutateAsync({
          accountId: card.account_id,
          periodStart: periodStart || null,
          periodEnd,
          dueDate: dueDate || null,
          userStatementBalancePaise: stmtPaise,
          minDuePaise,
          notes: note.trim() || null,
          recalculateSnapshot: recalcSnapshot,
        });
        toast.success("Statement saved — lender figure takes precedence over estimates");
      } else if (mode === "reconcile") {
        const mag = parseRupeesToPaise(amount, { allowZero: true });
        const targetSigned = isCreditBal ? mag : -mag;
        const txId = await reconcile.mutateAsync({
          accountId: card.account_id,
          actualBalancePaise: targetSigned,
          occurredOn: date,
          note: note.trim() || "Credit card balance reconciliation",
          clientRequestId: reqId,
        });
        toast.success(
          txId ? "Card balance reconciled" : "Card balance already matches — no adjustment needed",
        );
      }
      onOpenChange(false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Action failed");
    }
  }

  const TITLES: Record<CardActionMode, { title: string; desc: string }> = {
    purchase: {
      title: `Purchase / fee · ${card.name}`,
      desc: "Records an expense on this card once (works for purchases, annual fees, interest, and late charges).",
    },
    repayment: {
      title: `Record card payment · ${card.name}`,
      desc: "Logs a transfer from a bank or cash account to this card after you pay in your bank app. Never counts as a duplicate expense. Overpayments stay as a credit balance.",
    },
    cashback: {
      title: `Cashback & rewards · ${card.name}`,
      desc: "Unredeemed points never enter balances. General cashback logs under Rewards & Cashback income; purchase rebates reduce the original expense.",
    },
    statement: {
      title: `Statement · ${card.name}`,
      desc: "Enter your actual lender statement balance and minimum due. Saved historical snapshots are never silently overwritten.",
    },
    reconcile: {
      title: `Reconcile · ${card.name}`,
      desc: "Post an explicit adjustment transaction so the card matches your real statement.",
    },
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{TITLES[mode].title}</DialogTitle>
          <DialogDescription>{TITLES[mode].desc}</DialogDescription>
        </DialogHeader>

        {errMsg ? (
          <div
            role="alert"
            className="rounded-xl border border-bad/40 bg-bad/5 px-3 py-2 text-xs text-bad"
          >
            {errMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "cashback" ? (
            <div>
              <label htmlFor="ca-cb-kind" className="label-meta mb-1 block text-muted-foreground">
                Reward / credit type
              </label>
              <select
                id="ca-cb-kind"
                value={cashbackKind}
                onChange={(e) => setCashbackKind(e.target.value as CashbackKind)}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              >
                <option value="card_cashback">General cashback credited to card (Income)</option>
                <option value="bank_cashback">Cashback credited to bank/wallet (Income)</option>
                <option value="statement_credit">Statement credit on card (Income)</option>
                <option value="reward_redemption">Redeemed monetary rewards (Income)</option>
                <option value="purchase_rebate">Purchase-specific rebate (Reduces expense)</option>
              </select>
            </div>
          ) : null}

          {mode === "statement" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="ca-pstart" className="label-meta mb-1 block text-muted-foreground">
                  Cycle start (optional)
                </label>
                <input
                  id="ca-pstart"
                  type="date"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
              <div>
                <label htmlFor="ca-pend" className="label-meta mb-1 block text-muted-foreground">
                  Statement date
                </label>
                <input
                  id="ca-pend"
                  type="date"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ca-amount" className="label-meta mb-1 block text-muted-foreground">
                {mode === "statement"
                  ? "Actual statement total (₹)"
                  : mode === "reconcile"
                    ? "Actual balance (₹)"
                    : "Amount (₹)"}
              </label>
              <input
                id="ca-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required={mode !== "statement"}
                placeholder="e.g. 4000"
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>

            {mode === "statement" ? (
              <div>
                <label htmlFor="ca-mindue" className="label-meta mb-1 block text-muted-foreground">
                  Minimum due (₹, optional)
                </label>
                <input
                  id="ca-mindue"
                  type="text"
                  inputMode="decimal"
                  value={minDue}
                  onChange={(e) => setMinDue(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="ca-date" className="label-meta mb-1 block text-muted-foreground">
                  Date (IST)
                </label>
                <input
                  id="ca-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            )}
          </div>

          {mode === "statement" ? (
            <>
              <div>
                <label htmlFor="ca-due" className="label-meta mb-1 block text-muted-foreground">
                  Payment due date
                </label>
                <input
                  id="ca-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={recalcSnapshot}
                  onChange={(e) => setRecalcSnapshot(e.target.checked)}
                  className="size-3.5 rounded border-border text-primary"
                />
                Explicitly refresh saved calculated snapshot from ledger
              </label>
            </>
          ) : null}

          {mode === "reconcile" ? (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={isCreditBal}
                onChange={(e) => setIsCreditBal(e.target.checked)}
                className="size-3.5 rounded border-border text-primary"
              />
              Overpayment / credit balance in my favor (otherwise amount owed)
            </label>
          ) : null}

          {mode === "repayment" || (mode === "cashback" && cashbackKind === "bank_cashback") ? (
            <div>
              <label htmlFor="ca-from" className="label-meta mb-1 block text-muted-foreground">
                {mode === "repayment" ? "Pay from bank / cash account" : "Deposit to bank / wallet"}
              </label>
              <select
                id="ca-from"
                value={fromAccountId}
                onChange={(e) => setFromAccountId(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              >
                {assetAccounts.length === 0 ? (
                  <option value="">Create a bank/cash account first</option>
                ) : (
                  assetAccounts.map((a) => (
                    <option key={a.id} value={a.id!}>
                      {a.name} ({formatPaise(Number(a.current_balance_paise ?? 0))})
                    </option>
                  ))
                )}
              </select>
            </div>
          ) : null}

          {mode === "purchase" ? (
            <div>
              <label htmlFor="ca-cat" className="label-meta mb-1 block text-muted-foreground">
                Category (use Interest &amp; Fees for charges)
              </label>
              <select
                id="ca-cat"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {mode === "cashback" && cashbackKind === "purchase_rebate" ? (
            <div>
              <label htmlFor="ca-rel" className="label-meta mb-1 block text-muted-foreground">
                Original purchase
              </label>
              <select
                id="ca-rel"
                value={relatedTxId}
                onChange={(e) => setRelatedTxId(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              >
                <option value="">Select card purchase…</option>
                {cardExpenses.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} · {formatPaise(Number(t.amount_paise))} ({t.occurred_on})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {mode === "cashback" && cashbackKind !== "purchase_rebate" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="ca-src" className="label-meta mb-1 block text-muted-foreground">
                  Income source
                </label>
                <select
                  id="ca-src"
                  value={incomeSourceId}
                  onChange={(e) => setIncomeSourceId(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                >
                  {incomeSources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ca-prog" className="label-meta mb-1 block text-muted-foreground">
                  Reward program (opt.)
                </label>
                <input
                  id="ca-prog"
                  type="text"
                  value={rewardProgram}
                  onChange={(e) => setRewardProgram(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. Amazon Pay 5%"
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            </div>
          ) : null}

          {mode !== "statement" && mode !== "reconcile" ? (
            <div>
              <label htmlFor="ca-title" className="label-meta mb-1 block text-muted-foreground">
                Description (optional)
              </label>
              <input
                id="ca-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder={
                  mode === "purchase"
                    ? "e.g. Groceries, annual fee, late charge"
                    : mode === "repayment"
                      ? "e.g. Monthly bill payment"
                      : "e.g. Cashback credit"
                }
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          ) : null}

          <div>
            <label htmlFor="ca-note" className="label-meta mb-1 block text-muted-foreground">
              Note (optional)
            </label>
            <input
              id="ca-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={280}
              className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>

          <DialogFooter className="pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="press rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="press rounded-xl bg-primary px-5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {busy ? "Saving..." : "Save"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
