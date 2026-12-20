import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCreateCreditCard, useUpdateCreditCard, type CreditCardSummaryRow } from "@/lib/cards";
import type { DueDateMode } from "@/lib/finance-math";
import { paiseToInputString, parseRupeesToPaise, todayIST } from "@/lib/money";

interface CreditCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: CreditCardSummaryRow | null;
}

export function CreditCardDialog({ open, onOpenChange, editing }: CreditCardDialogProps) {
  const createCard = useCreateCreditCard();
  const updateCard = useUpdateCreditCard();

  const [name, setName] = useState("");
  const [issuer, setIssuer] = useState("");
  const [last4, setLast4] = useState("");
  const [network, setNetwork] = useState("");
  const [limit, setLimit] = useState("");
  const [statementDay, setStatementDay] = useState("15");
  const [dueMode, setDueMode] = useState<DueDateMode>("fixed_day");
  const [dueDay, setDueDay] = useState("5");
  const [dueOffsetDays, setDueOffsetDays] = useState("20");
  const [openingInput, setOpeningInput] = useState("0");
  const [openingIsCredit, setOpeningIsCredit] = useState(false);
  const [openingDate, setOpeningDate] = useState(() => todayIST());
  const [annualFee, setAnnualFee] = useState("0");
  const [description, setDescription] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (editing) {
      setName(editing.name ?? "");
      setIssuer(editing.issuer_name ?? "");
      setLast4(editing.last4 ?? "");
      setNetwork(editing.network ?? "");
      setLimit(paiseToInputString(Number(editing.credit_limit_paise ?? 0)));
      setStatementDay(String(editing.statement_day ?? 15));
      setDueMode((editing.due_mode as DueDateMode) ?? "fixed_day");
      setDueDay(String(editing.due_day ?? 5));
      setDueOffsetDays(String(editing.due_offset_days ?? 20));
      setAnnualFee(paiseToInputString(Number(editing.annual_fee_paise ?? 0)));
      setDescription(editing.description ?? "");
      setShowAdvanced(
        Boolean(editing.last4 || editing.network || Number(editing.annual_fee_paise ?? 0) > 0),
      );
    } else {
      setName("");
      setIssuer("");
      setLast4("");
      setNetwork("");
      setLimit("");
      setStatementDay("15");
      setDueMode("fixed_day");
      setDueDay("5");
      setDueOffsetDays("20");
      setOpeningInput("0");
      setOpeningIsCredit(false);
      setOpeningDate(todayIST());
      setAnnualFee("0");
      setDescription("");
      setShowAdvanced(false);
    }
  }, [open, editing]);

  const busy = createCard.isPending || updateCard.isPending;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);

    if (!name.trim()) {
      setErrorMsg("Enter a card nickname.");
      return;
    }

    const cleanLast4 = last4.trim();
    if (cleanLast4 && !/^\d{4}$/.test(cleanLast4)) {
      setErrorMsg("Only optional last 4 digits are allowed (never full card numbers).");
      return;
    }

    let limitPaise: number;
    let openingPaise = 0;
    let feePaise = 0;
    try {
      limitPaise = parseRupeesToPaise(limit);
      feePaise = annualFee.trim() ? parseRupeesToPaise(annualFee, { allowZero: true }) : 0;
      if (!editing && openingInput.trim()) {
        const mag = parseRupeesToPaise(openingInput, { allowZero: true });
        openingPaise = openingIsCredit ? -mag : mag;
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Enter valid amounts");
      return;
    }

    const stmtNum = Number(statementDay);
    if (!Number.isInteger(stmtNum) || stmtNum < 1 || stmtNum > 31) {
      setErrorMsg("Statement generation day must be between 1 and 31.");
      return;
    }

    const dueDayNum = Number(dueDay);
    const offsetNum = Number(dueOffsetDays);
    if (
      dueMode === "fixed_day" &&
      (!Number.isInteger(dueDayNum) || dueDayNum < 1 || dueDayNum > 31)
    ) {
      setErrorMsg("Due day must be between 1 and 31.");
      return;
    }
    if (
      dueMode === "offset_days" &&
      (!Number.isInteger(offsetNum) || offsetNum < 1 || offsetNum > 60)
    ) {
      setErrorMsg("Days after statement must be between 1 and 60.");
      return;
    }

    try {
      if (editing?.account_id) {
        await updateCard.mutateAsync({
          accountId: editing.account_id,
          name: name.trim(),
          creditLimitPaise: limitPaise,
          statementDay: stmtNum,
          dueMode,
          dueDay: dueMode === "fixed_day" ? dueDayNum : null,
          dueOffsetDays: dueMode === "offset_days" ? offsetNum : null,
          issuerName: issuer.trim() || null,
          last4: cleanLast4 || null,
          network: network || null,
          annualFeePaise: feePaise,
          description: description.trim() || null,
        });
        toast.success("Credit card updated");
      } else {
        await createCard.mutateAsync({
          name: name.trim(),
          creditLimitPaise: limitPaise,
          statementDay: stmtNum,
          dueMode,
          dueDay: dueMode === "fixed_day" ? dueDayNum : null,
          dueOffsetDays: dueMode === "offset_days" ? offsetNum : null,
          openingOwedPaise: openingPaise,
          openingBalanceDate: openingDate || todayIST(),
          issuerName: issuer.trim() || null,
          last4: cleanLast4 || null,
          network: network || null,
          annualFeePaise: feePaise,
          description: description.trim() || null,
        });
        toast.success("Credit card added");
      }
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save credit card");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit credit card" : "Add credit card"}</DialogTitle>
          <DialogDescription>
            Manual tracking only. Purchases count as expenses once; repayments never double-count.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-[11px] text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            Never enter full card numbers, CVVs, PINs, OTPs, or banking passwords — only an optional
            nickname and last 4 digits.
          </span>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-xl border border-bad/40 bg-bad/5 px-3 py-2 text-xs text-bad"
          >
            {errorMsg}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="cc-name" className="label-meta mb-1 block text-muted-foreground">
              Card nickname
            </label>
            <input
              id="cc-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. HDFC Millennia"
              maxLength={60}
              required
              className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cc-issuer" className="label-meta mb-1 block text-muted-foreground">
                Issuer (optional)
              </label>
              <input
                id="cc-issuer"
                type="text"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="e.g. HDFC Bank"
                maxLength={80}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label htmlFor="cc-limit" className="label-meta mb-1 block text-muted-foreground">
                Credit limit (₹)
              </label>
              <input
                id="cc-limit"
                type="text"
                inputMode="decimal"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                placeholder="e.g. 125000"
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="cc-stmt-day" className="label-meta mb-1 block text-muted-foreground">
                Statement day (1–31)
              </label>
              <input
                id="cc-stmt-day"
                type="number"
                min={1}
                max={31}
                value={statementDay}
                onChange={(e) => setStatementDay(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label htmlFor="cc-due-mode" className="label-meta mb-1 block text-muted-foreground">
                Payment due rule
              </label>
              <select
                id="cc-due-mode"
                value={dueMode}
                onChange={(e) => setDueMode(e.target.value as DueDateMode)}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              >
                <option value="fixed_day">Fixed day of month</option>
                <option value="offset_days">Days after statement</option>
              </select>
            </div>
          </div>

          {dueMode === "fixed_day" ? (
            <div>
              <label htmlFor="cc-due-day" className="label-meta mb-1 block text-muted-foreground">
                Due day of month (1–31)
              </label>
              <input
                id="cc-due-day"
                type="number"
                min={1}
                max={31}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor="cc-due-offset"
                className="label-meta mb-1 block text-muted-foreground"
              >
                Days after statement date (1–60)
              </label>
              <input
                id="cc-due-offset"
                type="number"
                min={1}
                max={60}
                value={dueOffsetDays}
                onChange={(e) => setDueOffsetDays(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          )}

          {!editing ? (
            <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cc-open-bal"
                    className="label-meta mb-1 block text-muted-foreground"
                  >
                    Existing balance (₹)
                  </label>
                  <input
                    id="cc-open-bal"
                    type="text"
                    inputMode="decimal"
                    value={openingInput}
                    onChange={(e) => setOpeningInput(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cc-open-date"
                    className="label-meta mb-1 block text-muted-foreground"
                  >
                    As of date (IST)
                  </label>
                  <input
                    id="cc-open-date"
                    type="date"
                    value={openingDate}
                    onChange={(e) => setOpeningDate(e.target.value)}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={openingIsCredit}
                  onChange={(e) => setOpeningIsCredit(e.target.checked)}
                  className="size-3.5 rounded border-border text-primary"
                />
                This is an overpayment / credit balance in my favor
              </label>
              <p className="text-[11px] text-muted-foreground">
                Opening balances never count as income or expenses and lock after your first
                transaction.
              </p>
            </div>
          ) : null}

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
            Advanced details (last 4 digits, network, annual fee)
          </button>

          {showAdvanced ? (
            <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cc-last4" className="label-meta mb-1 block text-muted-foreground">
                    Last 4 digits (optional)
                  </label>
                  <input
                    id="cc-last4"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={last4}
                    onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    placeholder="1234"
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cc-network"
                    className="label-meta mb-1 block text-muted-foreground"
                  >
                    Network
                  </label>
                  <select
                    id="cc-network"
                    value={network}
                    onChange={(e) => setNetwork(e.target.value)}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                  >
                    <option value="">Not specified</option>
                    <option value="visa">Visa</option>
                    <option value="mastercard">Mastercard</option>
                    <option value="rupay">RuPay</option>
                    <option value="amex">Amex</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cc-fee" className="label-meta mb-1 block text-muted-foreground">
                    Annual fee (₹, reference)
                  </label>
                  <input
                    id="cc-fee"
                    type="text"
                    inputMode="decimal"
                    value={annualFee}
                    onChange={(e) => setAnnualFee(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </div>
                <div>
                  <label htmlFor="cc-desc" className="label-meta mb-1 block text-muted-foreground">
                    Notes
                  </label>
                  <input
                    id="cc-desc"
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    maxLength={240}
                    placeholder="e.g. Online shopping card"
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </div>
              </div>
            </div>
          ) : null}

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
              {busy ? "Saving..." : editing ? "Save changes" : "Add card"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
