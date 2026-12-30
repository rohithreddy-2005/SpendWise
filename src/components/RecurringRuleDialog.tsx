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
import { useCategories } from "@/lib/data";
import { isAssetAccount, isSpendAccount, useAccounts, useIncomeSources } from "@/lib/ledger";
import { paiseToInputString, parseRupeesToPaise, todayIST } from "@/lib/money";
import {
  useCreateRecurringRule,
  useUpdateRecurringRule,
  type RecurringRuleRow,
} from "@/lib/recurring";
import type { RecurringFrequency } from "@/lib/recurring-math";

interface RecurringRuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string | undefined;
  editing?: RecurringRuleRow | null;
}

export function RecurringRuleDialog({
  open,
  onOpenChange,
  userId,
  editing,
}: RecurringRuleDialogProps) {
  const { data: accounts = [] } = useAccounts(userId);
  const { data: categories = [] } = useCategories();
  const { data: incomeSources = [] } = useIncomeSources(userId);
  const createRule = useCreateRecurringRule(userId);
  const updateRule = useUpdateRecurringRule(userId);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => a.status === "active" && a.id),
    [accounts],
  );
  const assetAccounts = useMemo(() => activeAccounts.filter(isAssetAccount), [activeAccounts]);
  const spendAccounts = useMemo(() => activeAccounts.filter(isSpendAccount), [activeAccounts]);

  const [txType, setTxType] = useState<"expense" | "income" | "transfer">("expense");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [frequency, setFrequency] = useState<RecurringFrequency>("monthly");
  const [intervalCount, setIntervalCount] = useState("1");
  const [startDate, setStartDate] = useState(() => todayIST());
  const [nextDueDate, setNextDueDate] = useState(() => todayIST());
  const [endDate, setEndDate] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [expenseCategoryId, setExpenseCategoryId] = useState("");
  const [incomeSourceId, setIncomeSourceId] = useState("");
  const [reminderDays, setReminderDays] = useState("2");
  const [autoRecord, setAutoRecord] = useState(false);
  const [note, setNote] = useState("");
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrMsg(null);
    if (editing) {
      const t = editing.tx_type as "expense" | "income" | "transfer";
      setTxType(t);
      setTitle(editing.title);
      setAmount(paiseToInputString(Number(editing.amount_paise)));
      setFrequency(editing.frequency as RecurringFrequency);
      setIntervalCount(String(editing.interval_count));
      setStartDate(editing.start_date);
      setNextDueDate(editing.next_due_date);
      setEndDate(editing.end_date ?? "");
      setAccountId(editing.account_id);
      setToAccountId(editing.to_account_id ?? "");
      setExpenseCategoryId(editing.expense_category_id ?? "");
      setIncomeSourceId(editing.income_source_id ?? "");
      setReminderDays(String(editing.reminder_days_before));
      setAutoRecord(Boolean(editing.auto_record));
      setNote(editing.note ?? "");
    } else {
      const t = todayIST();
      setTxType("expense");
      setTitle("");
      setAmount("");
      setFrequency("monthly");
      setIntervalCount("1");
      setStartDate(t);
      setNextDueDate(t);
      setEndDate("");
      setAccountId(spendAccounts[0]?.id ?? "");
      setToAccountId(activeAccounts[1]?.id ?? "");
      setExpenseCategoryId(categories[0]?.id ?? "");
      setIncomeSourceId(incomeSources[0]?.id ?? "");
      setReminderDays("2");
      setAutoRecord(false);
      setNote("");
    }
  }, [open, editing, spendAccounts, activeAccounts, categories, incomeSources]);

  const sourceList =
    txType === "income" ? assetAccounts : txType === "expense" ? spendAccounts : activeAccounts;

  useEffect(() => {
    if (!open) return;
    if (!sourceList.some((a) => a.id === accountId)) {
      setAccountId(sourceList[0]?.id ?? "");
    }
    if (txType === "expense" && !expenseCategoryId && categories[0]?.id) {
      setExpenseCategoryId(categories[0].id);
    }
    if (txType === "income" && !incomeSourceId && incomeSources[0]?.id) {
      setIncomeSourceId(incomeSources[0].id);
    }
  }, [
    open,
    txType,
    sourceList,
    accountId,
    expenseCategoryId,
    incomeSourceId,
    categories,
    incomeSources,
  ]);

  const busy = createRule.isPending || updateRule.isPending;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErrMsg(null);

    let paise: number;
    try {
      paise = parseRupeesToPaise(amount);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Enter a valid amount.");
      return;
    }

    const intervalNum = Number(intervalCount);
    const remNum = Number(reminderDays);
    if (!Number.isInteger(intervalNum) || intervalNum < 1 || intervalNum > 24) {
      setErrMsg("Repeat interval must be between 1 and 24.");
      return;
    }
    if (!Number.isInteger(remNum) || remNum < 0 || remNum > 30) {
      setErrMsg("Reminder days must be between 0 and 30.");
      return;
    }
    if (!accountId) {
      setErrMsg("Select an account first.");
      return;
    }
    if (txType === "transfer" && (!toAccountId || toAccountId === accountId)) {
      setErrMsg("Pick two distinct accounts for a recurring transfer.");
      return;
    }
    if (txType === "expense" && !expenseCategoryId) {
      setErrMsg("Pick an expense category.");
      return;
    }
    if (txType === "income" && !incomeSourceId) {
      setErrMsg("Pick an income source.");
      return;
    }

    try {
      if (editing) {
        await updateRule.mutateAsync({
          id: editing.id,
          title,
          txType,
          amountPaise: paise,
          frequency,
          intervalCount: intervalNum,
          startDate,
          nextDueDate,
          endDate: endDate || null,
          accountId,
          toAccountId: txType === "transfer" ? toAccountId : null,
          expenseCategoryId: txType === "expense" ? expenseCategoryId : null,
          incomeSourceId: txType === "income" ? incomeSourceId : null,
          note,
          autoRecord,
          reminderDaysBefore: remNum,
        });
        toast.success("Recurring rule updated");
      } else {
        await createRule.mutateAsync({
          title,
          txType,
          amountPaise: paise,
          frequency,
          intervalCount: intervalNum,
          startDate,
          endDate: endDate || null,
          accountId,
          toAccountId: txType === "transfer" ? toAccountId : null,
          expenseCategoryId: txType === "expense" ? expenseCategoryId : null,
          incomeSourceId: txType === "income" ? incomeSourceId : null,
          note,
          autoRecord,
          reminderDaysBefore: remNum,
        });
        toast.success("Recurring rule created");
      }
      onOpenChange(false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Could not save rule.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit recurring rule" : "New recurring rule"}</DialogTitle>
          <DialogDescription>
            Schedule bills, subscriptions, salary, or transfers. Nothing is posted twice — every
            occurrence uses an idempotent ledger key.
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
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/40 p-1">
            {(["expense", "income", "transfer"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTxType(t)}
                className={`rounded-lg py-1.5 text-xs font-medium capitalize transition-colors ${
                  txType === t
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rr-title" className="label-meta mb-1 block text-muted-foreground">
                Title
              </label>
              <input
                id="rr-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={txType === "income" ? "e.g. Monthly Salary" : "e.g. Broadband Bill"}
                maxLength={120}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label htmlFor="rr-amount" className="label-meta mb-1 block text-muted-foreground">
                Amount (₹)
              </label>
              <input
                id="rr-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="999"
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="rr-freq" className="label-meta mb-1 block text-muted-foreground">
                Frequency
              </label>
              <select
                id="rr-freq"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div>
              <label htmlFor="rr-interval" className="label-meta mb-1 block text-muted-foreground">
                Every (1–24)
              </label>
              <input
                id="rr-interval"
                type="number"
                min={1}
                max={24}
                value={intervalCount}
                onChange={(e) => setIntervalCount(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rr-start" className="label-meta mb-1 block text-muted-foreground">
                Start date (IST)
              </label>
              <input
                id="rr-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
              />
            </div>
            {editing ? (
              <div>
                <label htmlFor="rr-next" className="label-meta mb-1 block text-muted-foreground">
                  Next due date
                </label>
                <input
                  id="rr-next"
                  type="date"
                  value={nextDueDate}
                  onChange={(e) => setNextDueDate(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="rr-end" className="label-meta mb-1 block text-muted-foreground">
                  End date (optional)
                </label>
                <input
                  id="rr-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="rr-acct" className="label-meta mb-1 block text-muted-foreground">
              {txType === "income"
                ? "Deposit account"
                : txType === "transfer"
                  ? "From account"
                  : "Pay from account / card"}
            </label>
            <select
              id="rr-acct"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              required
              className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
            >
              {sourceList.length === 0 ? (
                <option value="">Create an account first</option>
              ) : (
                sourceList.map((a) => (
                  <option key={a.id} value={a.id!}>
                    {a.name}
                  </option>
                ))
              )}
            </select>
          </div>

          {txType === "transfer" ? (
            <div>
              <label htmlFor="rr-to" className="label-meta mb-1 block text-muted-foreground">
                To account
              </label>
              <select
                id="rr-to"
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id!}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          ) : txType === "expense" ? (
            <div>
              <label htmlFor="rr-cat" className="label-meta mb-1 block text-muted-foreground">
                Category
              </label>
              <select
                id="rr-cat"
                value={expenseCategoryId}
                onChange={(e) => setExpenseCategoryId(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="rr-src" className="label-meta mb-1 block text-muted-foreground">
                Income source
              </label>
              <select
                id="rr-src"
                value={incomeSourceId}
                onChange={(e) => setIncomeSourceId(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
              >
                {incomeSources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
            <div>
              <label htmlFor="rr-rem" className="label-meta mb-1 block text-muted-foreground">
                Remind days before (0–30)
              </label>
              <input
                id="rr-rem"
                type="number"
                min={0}
                max={30}
                value={reminderDays}
                onChange={(e) => setReminderDays(e.target.value)}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 font-mono text-sm outline-none"
              />
            </div>
            <label className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs">
              <input
                type="checkbox"
                checked={autoRecord}
                onChange={(e) => setAutoRecord(e.target.checked)}
                className="size-3.5 rounded border-border text-primary"
              />
              Auto-record when due
            </label>
          </div>

          <div>
            <label htmlFor="rr-note" className="label-meta mb-1 block text-muted-foreground">
              Note (optional)
            </label>
            <input
              id="rr-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={280}
              className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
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
              {busy ? "Saving..." : editing ? "Save changes" : "Create rule"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
