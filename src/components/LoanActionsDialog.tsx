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
import { isAssetAccount, useAccounts, useReconcileAccount } from "@/lib/ledger";
import {
  useRecordDebtWriteOff,
  useRecordLoanPayment,
  type LoanInstallmentRow,
  type LoanSummaryRow,
} from "@/lib/loans";
import {
  formatPaise,
  newClientRequestId,
  paiseToInputString,
  parseRupeesToPaise,
  todayIST,
} from "@/lib/money";

export type LoanActionMode = "payment" | "write_off" | "reconcile";

interface LoanActionsDialogProps {
  loan: LoanSummaryRow | null;
  installment?: LoanInstallmentRow | null;
  mode: LoanActionMode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string | undefined;
}

export function LoanActionsDialog({
  loan,
  installment,
  mode,
  open,
  onOpenChange,
  userId,
}: LoanActionsDialogProps) {
  const { data: accounts = [] } = useAccounts(userId);
  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.status === "active" && a.id && isAssetAccount(a)),
    [accounts],
  );
  const recordPayment = useRecordLoanPayment();
  const writeOff = useRecordDebtWriteOff();
  const reconcile = useReconcileAccount();

  const [cashAccountId, setCashAccountId] = useState("");
  const [principal, setPrincipal] = useState("");
  const [interest, setInterest] = useState("0");
  const [fee, setFee] = useState("0");
  const [date, setDate] = useState(() => todayIST());
  const [note, setNote] = useState("");
  const [reqId, setReqId] = useState(() => newClientRequestId());
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !loan) return;
    setErrMsg(null);
    setReqId(newClientRequestId());
    setDate(todayIST());
    setNote("");
    setFee("0");
    setCashAccountId(assetAccounts[0]?.id ?? "");

    const remaining = Number(loan.remaining_principal_paise ?? 0);
    if (mode === "payment") {
      if (installment) {
        const remP = Math.max(
          0,
          Number(installment.estimated_principal_paise) -
            Number(installment.actual_principal_paise),
        );
        const remI = Math.max(
          0,
          Number(installment.estimated_interest_paise) - Number(installment.actual_interest_paise),
        );
        setPrincipal(paiseToInputString(Math.min(remP, remaining)));
        setInterest(paiseToInputString(remI));
      } else {
        setPrincipal(remaining > 0 ? paiseToInputString(remaining) : "");
        setInterest("0");
      }
    } else if (mode === "write_off") {
      setPrincipal(remaining > 0 ? paiseToInputString(remaining) : "");
    } else {
      setPrincipal(paiseToInputString(remaining));
    }
  }, [open, loan, installment, mode, assetAccounts]);

  if (!loan?.account_id) return null;
  const remaining = Number(loan.remaining_principal_paise ?? 0);
  const isLent = loan.direction === "lent";
  const busy = recordPayment.isPending || writeOff.isPending || reconcile.isPending;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !loan?.account_id) return;
    setErrMsg(null);
    try {
      if (mode === "payment") {
        if (!cashAccountId) throw new Error("Select a bank or cash account");
        const pPaise = principal.trim() ? parseRupeesToPaise(principal, { allowZero: true }) : 0;
        const iPaise = interest.trim() ? parseRupeesToPaise(interest, { allowZero: true }) : 0;
        const fPaise = fee.trim() ? parseRupeesToPaise(fee, { allowZero: true }) : 0;
        if (pPaise + iPaise + fPaise <= 0) {
          throw new Error("Enter at least one positive principal, interest, or fee amount");
        }
        await recordPayment.mutateAsync({
          loanAccountId: loan.account_id,
          cashAccountId,
          principalPaise: pPaise,
          interestPaise: iPaise,
          feePaise: fPaise,
          occurredOn: date,
          installmentId: installment?.id ?? null,
          note: note.trim() || null,
          clientRequestId: reqId,
        });
        toast.success(
          pPaise === remaining && remaining > 0
            ? "Loan settled and closed atomically"
            : isLent
              ? "Repayment received atomically"
              : "Loan payment recorded atomically",
        );
      } else if (mode === "write_off") {
        const amt = parseRupeesToPaise(principal);
        await writeOff.mutateAsync({
          loanAccountId: loan.account_id,
          amountPaise: amt,
          occurredOn: date,
          reason: note.trim() || (isLent ? "Receivable write-off" : "Debt forgiven"),
          clientRequestId: reqId,
        });
        toast.success(
          isLent
            ? `Bad debt write-off recorded as expense: ${formatPaise(amt)}`
            : `Debt forgiveness recorded as income: ${formatPaise(amt)}`,
        );
      } else {
        const targetMag = parseRupeesToPaise(principal, { allowZero: true });
        const signed = isLent ? targetMag : -targetMag;
        const txId = await reconcile.mutateAsync({
          accountId: loan.account_id,
          actualBalancePaise: signed,
          occurredOn: date,
          note: note.trim() || "Loan balance reconciliation",
          clientRequestId: reqId,
        });
        toast.success(txId ? "Balance reconciled" : "Already matches lender balance");
      }
      onOpenChange(false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Action failed");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {mode === "payment"
              ? installment
                ? `Record EMI #${installment.installment_no} · ${loan.name}`
                : isLent
                  ? `Receive repayment · ${loan.name}`
                  : `Record payment · ${loan.name}`
              : mode === "write_off"
                ? isLent
                  ? `Write off receivable · ${loan.name}`
                  : `Record debt forgiveness · ${loan.name}`
                : `Reconcile principal · ${loan.name}`}
          </DialogTitle>
          <DialogDescription>
            {mode === "payment"
              ? `Remaining principal: ${formatPaise(remaining)}. Principal posts as a transfer (never expense/income); interest posts separately in the same atomic transaction.`
              : mode === "write_off"
                ? isLent
                  ? "Recognizes unrecoverable lent money under Debt Write-off expense."
                  : "Recognizes waived debt under Debt Forgiveness income."
                : "Posts an explicit balance adjustment to match your actual lender statement."}
          </DialogDescription>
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
          {mode === "payment" ? (
            <div>
              <label htmlFor="la-cash" className="label-meta mb-1 block text-muted-foreground">
                {isLent ? "Deposit to bank / cash account" : "Pay from bank / cash account"}
              </label>
              <select
                id="la-cash"
                value={cashAccountId}
                onChange={(e) => setCashAccountId(e.target.value)}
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="la-prin" className="label-meta text-muted-foreground">
                  {mode === "reconcile" ? "Actual principal (₹)" : "Principal (₹)"}
                </label>
                {mode === "payment" && remaining > 0 ? (
                  <button
                    type="button"
                    onClick={() => setPrincipal(paiseToInputString(remaining))}
                    className="text-[10px] font-medium text-primary hover:underline"
                  >
                    Foreclose full
                  </button>
                ) : null}
              </div>
              <input
                id="la-prin"
                type="text"
                inputMode="decimal"
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
                required={mode !== "payment"}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label htmlFor="la-date" className="label-meta mb-1 block text-muted-foreground">
                Date (IST)
              </label>
              <input
                id="la-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          {mode === "payment" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="la-int" className="label-meta mb-1 block text-muted-foreground">
                  {isLent ? "Interest received (₹)" : "Interest (₹, expense)"}
                </label>
                <input
                  id="la-int"
                  type="text"
                  inputMode="decimal"
                  value={interest}
                  onChange={(e) => setInterest(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
              <div>
                <label htmlFor="la-fee" className="label-meta mb-1 block text-muted-foreground">
                  Fee / penalty (₹, exp.)
                </label>
                <input
                  id="la-fee"
                  type="text"
                  inputMode="decimal"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            </div>
          ) : null}

          <div>
            <label htmlFor="la-note" className="label-meta mb-1 block text-muted-foreground">
              {mode === "write_off" ? "Reason" : "Note (optional)"}
            </label>
            <input
              id="la-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={280}
              placeholder={mode === "write_off" ? "e.g. Waived after settlement" : ""}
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
              {busy ? "Saving..." : "Confirm"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
