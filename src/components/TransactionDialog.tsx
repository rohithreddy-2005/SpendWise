import { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCategories } from "@/lib/data";
import {
  TX_TYPE_LABEL,
  isAssetAccount,
  isCreditCardAccount,
  isSpendAccount,
  useAccounts,
  useIncomeSources,
  useLinkedRefundTotal,
  useRecordTransaction,
  useUpdateCardCashback,
  useUpdateTransaction,
  useVoidPaymentGroup,
  useVoidTransaction,
  type LedgerTransactionDetail,
} from "@/lib/ledger";
import {
  formatPaise,
  newClientRequestId,
  paiseToInputString,
  parseRupeesToPaise,
  todayIST,
} from "@/lib/money";

interface TransactionDialogProps {
  transaction: LedgerTransactionDetail | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string | undefined;
}

export function TransactionDialog({
  transaction,
  open,
  onOpenChange,
  userId,
}: TransactionDialogProps) {
  const { data: accounts = [] } = useAccounts(userId);
  const allActiveAccounts = useMemo(
    () => accounts.filter((a) => a.status === "active" && a.id),
    [accounts],
  );
  const isCardCashback = transaction?.metadata?.["kind"] === "card_cashback";
  const cbKind =
    typeof transaction?.metadata?.["cashback_kind"] === "string"
      ? (transaction.metadata["cashback_kind"] as string)
      : "";
  const activeAccounts = useMemo(() => {
    if (!transaction) return allActiveAccounts;
    if (transaction.tx_type === "transfer") return allActiveAccounts;
    if (transaction.tx_type === "income") {
      if (isCardCashback) {
        if (cbKind === "card_cashback" || cbKind === "statement_credit") {
          return allActiveAccounts.filter((a) => isCreditCardAccount(a));
        }
        if (cbKind === "bank_cashback") {
          return allActiveAccounts.filter((a) => isAssetAccount(a));
        }
        return allActiveAccounts.filter((a) => isSpendAccount(a));
      }
      return allActiveAccounts.filter((a) => isAssetAccount(a));
    }
    return allActiveAccounts.filter((a) => isSpendAccount(a));
  }, [allActiveAccounts, transaction, isCardCashback, cbKind]);
  const { data: categories = [] } = useCategories();
  const { data: incomeSources = [] } = useIncomeSources(userId);
  const { data: alreadyRefundedPaise = 0 } = useLinkedRefundTotal(
    transaction?.tx_type === "expense" && transaction.status === "posted"
      ? transaction.id
      : undefined,
  );

  const updateTx = useUpdateTransaction();
  const updateCashback = useUpdateCardCashback();
  const voidTx = useVoidTransaction();
  const voidGroup = useVoidPaymentGroup();
  const recordTx = useRecordTransaction();

  const [mode, setMode] = useState<"edit" | "refund">("edit");
  const [amount, setAmount] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [occurredOn, setOccurredOn] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [incomeSourceId, setIncomeSourceId] = useState("");
  const [reason, setReason] = useState("");
  const [rewardProgram, setRewardProgram] = useState("");
  const [refundReqId, setRefundReqId] = useState("");
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const initKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !transaction) {
      initKeyRef.current = null;
      return;
    }
    if (initKeyRef.current === transaction.id) return;
    initKeyRef.current = transaction.id;
    setMode("edit");
    setConfirmVoid(false);
    setErrorMsg(null);
    setReason("");
    setAmount(paiseToInputString(Number(transaction.amount_paise)));
    setTitle(transaction.title);
    setNote(transaction.note ?? "");
    setRewardProgram(
      typeof transaction.metadata?.["reward_program"] === "string"
        ? (transaction.metadata["reward_program"] as string)
        : "",
    );
    setOccurredOn(transaction.occurred_on);
    setCategoryId(transaction.expense_category_id ?? "");
    setIncomeSourceId(transaction.income_source_id ?? "");
    setRefundReqId(newClientRequestId());

    if (transaction.tx_type === "transfer") {
      const outP = transaction.ledger_postings.find((p) => p.posting_role === "transfer_out");
      const inP = transaction.ledger_postings.find((p) => p.posting_role === "transfer_in");
      setAccountId(outP?.account_id ?? "");
      setToAccountId(inP?.account_id ?? "");
    } else {
      setAccountId(transaction.ledger_postings[0]?.account_id ?? activeAccounts[0]?.id ?? "");
      setToAccountId("");
    }
  }, [open, transaction, activeAccounts]);

  if (!transaction) return null;

  const isPosted = transaction.status === "posted";
  const isAdjustment = transaction.tx_type === "adjustment";
  const isGrouped = Boolean(transaction.payment_group_id);
  const refundablePaise = Math.max(0, Number(transaction.amount_paise) - alreadyRefundedPaise);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!transaction || busy) return;
    setErrorMsg(null);

    let paise: number;
    try {
      paise = parseRupeesToPaise(amount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Invalid amount");
      return;
    }

    if (!accountId) {
      setErrorMsg("Select an account.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "refund") {
        await recordTx.mutateAsync({
          txType: "refund",
          amountPaise: paise,
          occurredOn: occurredOn || todayIST(),
          title: title.trim() || `Refund: ${transaction.title}`,
          accountId,
          relatedTxId: transaction.id,
          note: note || null,
          clientRequestId: refundReqId,
        });
        toast.success(`Refund of ${formatPaise(paise)} recorded`);
        onOpenChange(false);
      } else if (isCardCashback) {
        await updateCashback.mutateAsync({
          txId: transaction.id,
          accountId,
          amountPaise: paise,
          occurredOn,
          title: title.trim() || transaction.title,
          incomeSourceId: transaction.tx_type === "income" ? incomeSourceId : null,
          rewardProgram,
          note: note || null,
          reason: reason || null,
        });
        toast.success("Cashback updated");
        onOpenChange(false);
      } else {
        await updateTx.mutateAsync({
          txId: transaction.id,
          amountPaise: paise,
          occurredOn,
          title: title.trim() || transaction.title,
          accountId,
          toAccountId: transaction.tx_type === "transfer" ? toAccountId : null,
          expenseCategoryId: transaction.tx_type === "expense" ? categoryId : null,
          incomeSourceId: transaction.tx_type === "income" ? incomeSourceId : null,
          note: note || null,
          reason: reason || null,
        });
        toast.success("Transaction updated");
        onOpenChange(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save transaction");
    } finally {
      setBusy(false);
    }
  }

  async function handleVoid() {
    if (!transaction || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await voidTx.mutateAsync({
        txId: transaction.id,
        reason: reason || "Voided by user",
      });
      toast.success("Transaction voided — balances and reports updated");
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not void transaction");
      setConfirmVoid(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {TX_TYPE_LABEL[transaction.tx_type]} details
            {!isPosted ? " (Voided)" : ""}
          </DialogTitle>
          <DialogDescription>
            {isPosted
              ? "Changes update account balances, budgets, and reports atomically."
              : "This entry has been voided and no longer affects balances or reports."}
          </DialogDescription>
        </DialogHeader>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-xl border border-bad/40 bg-bad/5 px-3 py-2 text-xs text-bad"
          >
            {errorMsg}
          </div>
        ) : null}

        {isPosted && transaction.tx_type === "expense" && refundablePaise > 0 ? (
          <div className="flex gap-1 rounded-xl border border-border bg-surface p-1">
            <button
              type="button"
              onClick={() => {
                setMode("edit");
                setAmount(paiseToInputString(Number(transaction.amount_paise)));
                setTitle(transaction.title);
                setOccurredOn(transaction.occurred_on);
                setErrorMsg(null);
              }}
              className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                mode === "edit" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              Edit expense
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("refund");
                setAmount(paiseToInputString(refundablePaise));
                setTitle(`Refund: ${transaction.title}`.slice(0, 120));
                setOccurredOn(
                  todayIST() >= transaction.occurred_on ? todayIST() : transaction.occurred_on,
                );
                setErrorMsg(null);
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                mode === "refund" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              <RotateCcw className="size-3" />
              Record refund
            </button>
          </div>
        ) : null}

        {!isPosted || isAdjustment || isGrouped ? (
          <div className="space-y-3 py-1 text-sm">
            {isGrouped && isPosted ? (
              <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-foreground">
                This entry belongs to a linked payment group (such as an EMI split, loan disbursal,
                card repayment, or write-off). Individual legs cannot be edited separately — voiding
                reverses every linked leg atomically.
              </p>
            ) : null}
            <div className="rounded-xl bg-muted/40 p-3 space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Amount</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatPaise(Number(transaction.amount_paise))}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Date</span>
                <span className="font-mono text-xs">{transaction.occurred_on}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Title</span>
                <span>{transaction.title}</span>
              </div>
              {transaction.note ? (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Note</span>
                  <span className="text-right text-xs">{transaction.note}</span>
                </div>
              ) : null}
              {transaction.void_reason ? (
                <div className="pt-1 text-xs text-bad">Void reason: {transaction.void_reason}</div>
              ) : null}
            </div>
            <DialogFooter>
              {isPosted && isGrouped ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (!transaction.payment_group_id || busy) return;
                    setBusy(true);
                    setErrorMsg(null);
                    try {
                      await voidGroup.mutateAsync({
                        groupId: transaction.payment_group_id,
                        reason: reason.trim() || "Voided linked payment group",
                      });
                      toast.success("Linked payment group voided");
                      onOpenChange(false);
                    } catch (err) {
                      setErrorMsg(
                        err instanceof Error ? err.message : "Could not void payment group",
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="press rounded-xl border border-bad/40 px-4 py-2 text-xs font-medium text-bad hover:bg-bad/10 disabled:opacity-50"
                >
                  {busy ? "Voiding..." : "Void linked payment"}
                </button>
              ) : isPosted && isAdjustment ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleVoid}
                  className="press rounded-xl border border-bad/40 px-4 py-2 text-xs font-medium text-bad hover:bg-bad/10"
                >
                  Void adjustment
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="press rounded-xl bg-primary px-5 py-2 text-sm font-medium text-primary-foreground"
              >
                Close
              </button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-3 pt-1">
            {mode === "refund" ? (
              <p className="rounded-xl bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
                Remaining refundable amount:{" "}
                <strong className="font-mono text-foreground">
                  {formatPaise(refundablePaise)}
                </strong>
                . Refunds increase your account balance and reduce net expenses.
              </p>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="tx-amount" className="label-meta mb-1 block text-muted-foreground">
                  Amount (₹)
                </label>
                <input
                  id="tx-amount"
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
              <div>
                <label htmlFor="tx-date" className="label-meta mb-1 block text-muted-foreground">
                  Date (IST)
                </label>
                <input
                  id="tx-date"
                  type="date"
                  value={occurredOn}
                  onChange={(e) => setOccurredOn(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            </div>

            <div>
              <label htmlFor="tx-title" className="label-meta mb-1 block text-muted-foreground">
                Description
              </label>
              <input
                id="tx-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>

            <div>
              <label htmlFor="tx-account" className="label-meta mb-1 block text-muted-foreground">
                {transaction.tx_type === "transfer"
                  ? "From account"
                  : transaction.tx_type === "income" || mode === "refund"
                    ? "To account"
                    : "Account"}
              </label>
              <select
                id="tx-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              >
                <option value="">Select account…</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id!}>
                    {a.name} ({formatPaise(Number(a.current_balance_paise ?? 0))})
                  </option>
                ))}
              </select>
            </div>

            {mode === "edit" && transaction.tx_type === "transfer" ? (
              <div>
                <label htmlFor="tx-to-acct" className="label-meta mb-1 block text-muted-foreground">
                  To account
                </label>
                <select
                  id="tx-to-acct"
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                >
                  <option value="">Select destination…</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id!}>
                      {a.name} ({formatPaise(Number(a.current_balance_paise ?? 0))})
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {mode === "edit" && transaction.tx_type === "expense" ? (
              <div>
                <label htmlFor="tx-cat" className="label-meta mb-1 block text-muted-foreground">
                  Category
                </label>
                <select
                  id="tx-cat"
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

            {mode === "edit" && transaction.tx_type === "income" ? (
              <div>
                <label htmlFor="tx-src" className="label-meta mb-1 block text-muted-foreground">
                  Income source
                </label>
                <select
                  id="tx-src"
                  value={incomeSourceId}
                  onChange={(e) => setIncomeSourceId(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                >
                  {incomeSources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {mode === "edit" && isCardCashback ? (
              <div>
                <label
                  htmlFor="tx-reward-prog"
                  className="label-meta mb-1 block text-muted-foreground"
                >
                  Reward program (optional)
                </label>
                <input
                  id="tx-reward-prog"
                  type="text"
                  value={rewardProgram}
                  onChange={(e) => setRewardProgram(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. HDFC CashBack"
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            ) : null}

            <div>
              <label htmlFor="tx-note" className="label-meta mb-1 block text-muted-foreground">
                Note (optional)
              </label>
              <input
                id="tx-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>

            {mode === "edit" ? (
              <div>
                <label htmlFor="tx-reason" className="label-meta mb-1 block text-muted-foreground">
                  Audit note / reason (optional)
                </label>
                <input
                  id="tx-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={240}
                  placeholder="Why are you editing or voiding this?"
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            ) : null}

            {confirmVoid ? (
              <div className="rounded-xl border border-bad/40 bg-bad/5 p-3 text-xs">
                <p className="font-medium text-bad">
                  Void this transaction? Its effect on balances, budgets, and reports will be
                  reversed while keeping an audit record.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleVoid}
                    className="rounded-lg bg-bad px-3 py-1.5 font-medium text-white disabled:opacity-50"
                  >
                    Confirm void
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmVoid(false)}
                    className="rounded-lg border border-border px-3 py-1.5 text-muted-foreground"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}

            <DialogFooter className="flex-row items-center justify-between gap-2 pt-2">
              {mode === "edit" && !confirmVoid ? (
                <button
                  type="button"
                  onClick={() => setConfirmVoid(true)}
                  className="press inline-flex items-center gap-1 rounded-xl border border-bad/30 px-3 py-2 text-xs font-medium text-bad hover:bg-bad/10"
                >
                  <Trash2 className="size-3.5" />
                  Void
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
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
                  {busy ? "Saving..." : mode === "refund" ? "Save refund" : "Save changes"}
                </button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
