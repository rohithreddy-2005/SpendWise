import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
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
  computeEmiPaise,
  parseInterestPctToBps,
  type InterestType,
  type PaymentFrequency,
} from "@/lib/finance-math";
import { isAssetAccount, useAccounts } from "@/lib/ledger";
import {
  LOAN_CATEGORY_LABEL,
  useCreateLoan,
  useUpdateLoanSettings,
  type LoanCategory,
  type LoanDirection,
  type LoanKind,
  type LoanSummaryRow,
} from "@/lib/loans";
import { formatPaise, newClientRequestId, parseRupeesToPaise, todayIST } from "@/lib/money";

interface LoanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string | undefined;
  defaultDirection?: LoanDirection;
  defaultKind?: LoanKind;
  editing?: LoanSummaryRow | null;
}

export function LoanDialog({
  open,
  onOpenChange,
  userId,
  defaultDirection = "borrowed",
  defaultKind = "emi_loan",
  editing,
}: LoanDialogProps) {
  const { data: accounts = [] } = useAccounts(userId);
  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.status === "active" && a.id && isAssetAccount(a)),
    [accounts],
  );
  const createLoan = useCreateLoan();
  const updateLoan = useUpdateLoanSettings();

  const [direction, setDirection] = useState<LoanDirection>(defaultDirection);
  const [loanKind, setLoanKind] = useState<LoanKind>(defaultKind);
  const [category, setCategory] = useState<LoanCategory>("personal");
  const [name, setName] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [principal, setPrincipal] = useState("");
  const [entryMode, setEntryMode] = useState<"disbursal" | "existing">("disbursal");
  const [openingOutstanding, setOpeningOutstanding] = useState("");
  const [disbursalAccountId, setDisbursalAccountId] = useState("");
  const [processingFee, setProcessingFee] = useState("0");
  const [interestType, setInterestType] = useState<InterestType>("reducing_balance");
  const [annualRate, setAnnualRate] = useState("0");
  const [tenureMonths, setTenureMonths] = useState("12");
  const [frequency, setFrequency] = useState<PaymentFrequency>("monthly");
  const [startDate, setStartDate] = useState(() => todayIST());
  const [emiDay, setEmiDay] = useState("5");
  const [nextDueDate, setNextDueDate] = useState("");
  const [note, setNote] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [reqId, setReqId] = useState(() => newClientRequestId());
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrMsg(null);
    setReqId(newClientRequestId());
    if (editing) {
      setName(editing.name ?? "");
      setCounterparty(editing.counterparty_name ?? "");
      setNextDueDate(editing.next_due_date ?? "");
      setNote(editing.note ?? "");
    } else {
      setDirection(defaultDirection);
      setLoanKind(defaultKind);
      setCategory(defaultKind === "personal_debt" ? "individual" : "personal");
      setName("");
      setCounterparty("");
      setPrincipal("");
      setEntryMode("disbursal");
      setOpeningOutstanding("");
      setDisbursalAccountId(assetAccounts[0]?.id ?? "");
      setProcessingFee("0");
      setInterestType(defaultKind === "personal_debt" ? "none" : "reducing_balance");
      setAnnualRate(defaultKind === "personal_debt" ? "0" : "10.5");
      setTenureMonths("12");
      setFrequency(defaultKind === "personal_debt" ? "custom" : "monthly");
      setStartDate(todayIST());
      setEmiDay("5");
      setNextDueDate("");
      setNote("");
      setShowAdvanced(defaultKind === "emi_loan");
    }
  }, [open, editing, defaultDirection, defaultKind, assetAccounts]);

  const emiPreview = useMemo(() => {
    if (editing || loanKind !== "emi_loan" || frequency === "custom") return null;
    try {
      const baseRaw = entryMode === "existing" ? openingOutstanding || principal : principal;
      const p = parseRupeesToPaise(baseRaw);
      const bps = interestType === "none" ? 0 : parseInterestPctToBps(annualRate);
      const t = Number(tenureMonths);
      if (!Number.isInteger(t) || t < 1 || t > 480) return null;
      const step = frequency === "quarterly" ? 3 : 1;
      if (frequency === "quarterly" && t % 3 !== 0) return null;
      return computeEmiPaise(p, bps, interestType, t / step, 12 / step);
    } catch {
      return null;
    }
  }, [
    editing,
    loanKind,
    frequency,
    entryMode,
    openingOutstanding,
    principal,
    interestType,
    annualRate,
    tenureMonths,
  ]);

  const busy = createLoan.isPending || updateLoan.isPending;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErrMsg(null);

    try {
      if (editing?.account_id) {
        await updateLoan.mutateAsync({
          accountId: editing.account_id,
          name: name.trim(),
          counterpartyName: counterparty.trim(),
          nextDueDate: nextDueDate || null,
          note: note.trim() || null,
        });
        toast.success("Updated");
        onOpenChange(false);
        return;
      }

      if (!name.trim()) throw new Error("Enter a loan or debt name");
      if (!counterparty.trim()) throw new Error("Enter a lender or person name");

      const originalPaise = parseRupeesToPaise(principal);
      const isDisbursal = entryMode === "disbursal";
      const openingPaise = isDisbursal
        ? 0
        : parseRupeesToPaise(openingOutstanding || principal, { allowZero: true });
      if (openingPaise > originalPaise) {
        throw new Error("Opening balance cannot exceed original principal");
      }
      const feePaise =
        isDisbursal && processingFee.trim()
          ? parseRupeesToPaise(processingFee, { allowZero: true })
          : 0;
      if (isDisbursal && !disbursalAccountId) {
        throw new Error("Select a bank or cash account for disbursal");
      }

      const bps = interestType === "none" ? 0 : parseInterestPctToBps(annualRate);
      const effInterestType: InterestType =
        bps === 0 && interestType === "none" ? "none" : interestType;
      const tenureNum = loanKind === "emi_loan" ? Number(tenureMonths) : null;
      if (loanKind === "emi_loan") {
        if (!tenureNum || !Number.isInteger(tenureNum) || tenureNum < 1 || tenureNum > 480) {
          throw new Error("Tenure must be between 1 and 480 months");
        }
        if (frequency === "quarterly" && tenureNum % 3 !== 0) {
          throw new Error("Quarterly tenure must be divisible by 3 months");
        }
      }

      await createLoan.mutateAsync({
        name: name.trim(),
        direction,
        loanKind,
        loanCategory: category,
        counterpartyName: counterparty.trim(),
        originalPrincipalPaise: originalPaise,
        startDate,
        openingOutstandingPaise: openingPaise,
        recordDisbursal: isDisbursal,
        disbursalAccountId: isDisbursal ? disbursalAccountId : null,
        processingFeePaise: feePaise,
        annualInterestBps: effInterestType === "none" ? 0 : bps,
        interestType: effInterestType,
        paymentFrequency:
          loanKind === "emi_loan" ? (frequency === "custom" ? "monthly" : frequency) : "custom",
        tenureMonths: tenureNum,
        emiDay: loanKind === "emi_loan" ? Number(emiDay) : null,
        nextDueDate: nextDueDate || null,
        note: note.trim() || null,
        clientRequestId: reqId,
      });

      toast.success(
        direction === "lent"
          ? "Receivable recorded"
          : loanKind === "emi_loan"
            ? "Loan added with estimated EMI schedule"
            : "Personal debt added",
      );
      onOpenChange(false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Could not save loan");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? "Edit loan / debt"
              : direction === "lent"
                ? "Add money lent (receivable)"
                : loanKind === "emi_loan"
                  ? "Add loan / EMI"
                  : "Add personal debt (I owe)"}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? "Opening balances and historical ledger entries stay protected."
              : "Borrowing is never income and lending is never an expense. Principal stays separate from interest."}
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
          {!editing ? (
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/30 p-1">
              {(
                [
                  { key: "borrowed", label: "I borrowed / owe" },
                  { key: "lent", label: "I lent (owed to me)" },
                ] as const
              ).map((d) => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => {
                    setDirection(d.key);
                    if (d.key === "lent") {
                      setLoanKind("personal_debt");
                      setCategory("individual");
                      setInterestType("none");
                      setAnnualRate("0");
                      setFrequency("custom");
                    }
                  }}
                  className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                    direction === d.key
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          ) : null}

          {!editing ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="ln-kind" className="label-meta mb-1 block text-muted-foreground">
                  Structure
                </label>
                <select
                  id="ln-kind"
                  value={loanKind}
                  onChange={(e) => {
                    const k = e.target.value as LoanKind;
                    setLoanKind(k);
                    setFrequency(k === "emi_loan" ? "monthly" : "custom");
                    if (k === "emi_loan") setShowAdvanced(true);
                  }}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                >
                  <option value="emi_loan">EMI loan (schedule)</option>
                  <option value="personal_debt">Personal debt / flexible</option>
                </select>
              </div>
              <div>
                <label htmlFor="ln-cat" className="label-meta mb-1 block text-muted-foreground">
                  Category
                </label>
                <select
                  id="ln-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as LoanCategory)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                >
                  {(Object.keys(LOAN_CATEGORY_LABEL) as LoanCategory[]).map((k) => (
                    <option key={k} value={k}>
                      {LOAN_CATEGORY_LABEL[k]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ln-name" className="label-meta mb-1 block text-muted-foreground">
                Title / nickname
              </label>
              <input
                id="ln-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={direction === "lent" ? "e.g. Trip split — Aarav" : "e.g. Car loan"}
                maxLength={60}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label htmlFor="ln-cp" className="label-meta mb-1 block text-muted-foreground">
                {direction === "lent" ? "Person / borrower" : "Lender / person"}
              </label>
              <input
                id="ln-cp"
                type="text"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder="e.g. SBI / Friend name"
                maxLength={120}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          {!editing ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ln-prin" className="label-meta mb-1 block text-muted-foreground">
                    Original principal (₹)
                  </label>
                  <input
                    id="ln-prin"
                    type="text"
                    inputMode="decimal"
                    value={principal}
                    onChange={(e) => setPrincipal(e.target.value)}
                    placeholder="e.g. 100000"
                    required
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </div>
                <div>
                  <label htmlFor="ln-start" className="label-meta mb-1 block text-muted-foreground">
                    Start date (IST)
                  </label>
                  <input
                    id="ln-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    required
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-0.5 border border-border">
                  <button
                    type="button"
                    onClick={() => setEntryMode("disbursal")}
                    className={`rounded-md py-1.5 text-[11px] font-medium ${
                      entryMode === "disbursal"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    Record transfer now
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryMode("existing")}
                    className={`rounded-md py-1.5 text-[11px] font-medium ${
                      entryMode === "existing"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    Existing opening balance
                  </button>
                </div>

                {entryMode === "disbursal" ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="ln-bank"
                        className="label-meta mb-1 block text-muted-foreground"
                      >
                        {direction === "lent" ? "Paid from account" : "Deposited to account"}
                      </label>
                      <select
                        id="ln-bank"
                        value={disbursalAccountId}
                        onChange={(e) => setDisbursalAccountId(e.target.value)}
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
                    <div>
                      <label
                        htmlFor="ln-fee"
                        className="label-meta mb-1 block text-muted-foreground"
                      >
                        Processing fee (₹, opt.)
                      </label>
                      <input
                        id="ln-fee"
                        type="text"
                        inputMode="decimal"
                        value={processingFee}
                        onChange={(e) => setProcessingFee(e.target.value)}
                        placeholder="0"
                        className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="ln-open"
                      className="label-meta mb-1 block text-muted-foreground"
                    >
                      Current outstanding principal (₹)
                    </label>
                    <input
                      id="ln-open"
                      type="text"
                      inputMode="decimal"
                      value={openingOutstanding}
                      onChange={(e) => setOpeningOutstanding(e.target.value)}
                      placeholder="Same as principal if blank"
                      className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                    />
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Opening balances do not affect bank cash, income, or expenses.
                    </p>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                {showAdvanced ? (
                  <ChevronUp className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
                Interest &amp; schedule settings
              </button>

              {showAdvanced ? (
                <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="ln-itype"
                        className="label-meta mb-1 block text-muted-foreground"
                      >
                        Interest method
                      </label>
                      <select
                        id="ln-itype"
                        value={interestType}
                        onChange={(e) => setInterestType(e.target.value as InterestType)}
                        className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                      >
                        <option value="none">Zero interest (0%)</option>
                        <option value="reducing_balance">Reducing balance</option>
                        <option value="simple_flat">Simple flat</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="ln-rate"
                        className="label-meta mb-1 block text-muted-foreground"
                      >
                        Annual rate (%)
                      </label>
                      <input
                        id="ln-rate"
                        type="text"
                        inputMode="decimal"
                        disabled={interestType === "none"}
                        value={interestType === "none" ? "0" : annualRate}
                        onChange={(e) => setAnnualRate(e.target.value)}
                        className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none disabled:opacity-50"
                      />
                    </div>
                  </div>

                  {loanKind === "emi_loan" ? (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label
                          htmlFor="ln-tenure"
                          className="label-meta mb-1 block text-muted-foreground"
                        >
                          Tenure (mo)
                        </label>
                        <input
                          id="ln-tenure"
                          type="number"
                          min={1}
                          max={480}
                          value={tenureMonths}
                          onChange={(e) => setTenureMonths(e.target.value)}
                          required
                          className="w-full rounded-xl border border-input bg-surface px-2.5 py-2 font-mono text-sm outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="ln-freq"
                          className="label-meta mb-1 block text-muted-foreground"
                        >
                          Frequency
                        </label>
                        <select
                          id="ln-freq"
                          value={frequency}
                          onChange={(e) => setFrequency(e.target.value as PaymentFrequency)}
                          className="w-full rounded-xl border border-input bg-surface px-2 py-2 text-xs outline-none"
                        >
                          <option value="monthly">Monthly</option>
                          <option value="quarterly">Quarterly</option>
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="ln-day"
                          className="label-meta mb-1 block text-muted-foreground"
                        >
                          EMI day
                        </label>
                        <input
                          id="ln-day"
                          type="number"
                          min={1}
                          max={31}
                          value={emiDay}
                          onChange={(e) => setEmiDay(e.target.value)}
                          className="w-full rounded-xl border border-input bg-surface px-2.5 py-2 font-mono text-sm outline-none"
                        />
                      </div>
                    </div>
                  ) : null}

                  {emiPreview !== null && emiPreview > 0 ? (
                    <p className="rounded-lg bg-primary/5 px-3 py-2 text-[11px] text-foreground">
                      Estimated {frequency} installment:{" "}
                      <strong className="font-mono">{formatPaise(emiPreview)}</strong> (never
                      auto-posted — actual lender amounts take precedence).
                    </p>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}

          <div>
            <label htmlFor="ln-due" className="label-meta mb-1 block text-muted-foreground">
              Next due date (optional)
            </label>
            <input
              id="ln-due"
              type="date"
              value={nextDueDate}
              onChange={(e) => setNextDueDate(e.target.value)}
              className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>

          <div>
            <label htmlFor="ln-note" className="label-meta mb-1 block text-muted-foreground">
              Notes (optional)
            </label>
            <input
              id="ln-note"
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
              {busy ? "Saving..." : editing ? "Save changes" : "Create"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
