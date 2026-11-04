import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CategoryIcon } from "@/components/CategoryIcon";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useCategories,
  useDeleteExpense,
  useUpdateExpense,
  type ExpenseWithCategory,
} from "@/lib/data";
import { addDays, getCurrencySymbol, toISODate } from "@/lib/spendwise";

interface EditExpenseDialogProps {
  expense: ExpenseWithCategory | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currency?: string;
}

export function EditExpenseDialog({
  expense,
  open,
  onOpenChange,
  currency = "INR",
}: EditExpenseDialogProps) {
  const { data: categories = [] } = useCategories();
  const update = useUpdateExpense();
  const del = useDeleteExpense();

  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [spentOn, setSpentOn] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const minDate = toISODate(addDays(new Date(), -30));
  const maxDate = toISODate(addDays(new Date(), 1));
  const twoDaysAgo = toISODate(addDays(new Date(), -2));
  const isDateValid = spentOn >= minDate && spentOn <= maxDate;
  const isOlderThanTwoDays = isDateValid && spentOn < twoDaysAgo;
  const isDemo = Boolean((expense as any)?.is_demo);

  useEffect(() => {
    if (expense) {
      setAmount(String(expense.amount));
      setCategoryId(expense.category_id);
      setSpentOn(expense.spent_on);
      setNote(expense.note ?? "");
    }
  }, [expense]);

  if (!expense) return null;

  async function handleSave() {
    if (!expense) return;
    const val = parseFloat(amount);
    if (isNaN(val) || val <= 0) {
      toast.error("Enter an amount greater than 0");
      return;
    }
    if (note.trim().length > 140) {
      toast.error("Note must be 140 characters or less");
      return;
    }
    if (!categoryId) {
      toast.error("Please pick a category");
      return;
    }
    if (!spentOn || !isDateValid) {
      toast.error("Date must be within the last 30 days");
      return;
    }

    setSaving(true);
    try {
      await update.mutateAsync({
        id: expense.id,
        amount: val,
        category_id: categoryId,
        spent_on: spentOn,
        note: note.trim() || null,
      });
      toast.success("Expense updated");
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update expense");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!expense) return;
    try {
      await del.mutateAsync(expense.id);
      toast.success("Expense deleted");
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete expense");
    }
  }

  const symbol = getCurrencySymbol(currency);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>Edit expense</DialogTitle>
            {isDemo ? (
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                demo
              </span>
            ) : null}
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Amount input */}
          <div>
            <label className="label-meta mb-1.5 block text-muted-foreground">Amount</label>
            <div className="relative flex items-center">
              <span className="pointer-events-none absolute left-3.5 font-display text-lg text-muted-foreground">
                {symbol}
              </span>
              <input
                type="number"
                step="any"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-input bg-elevated py-2.5 pl-9 pr-3.5 font-mono text-base outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          {/* Category selection */}
          <div>
            <label className="label-meta mb-1.5 block text-muted-foreground">Category</label>
            <div className="relative">
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full appearance-none rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Date selection */}
          <div>
            <label className="label-meta mb-1.5 block text-muted-foreground">Date</label>
            <input
              type="date"
              value={spentOn}
              min={minDate}
              max={maxDate}
              onChange={(e) => setSpentOn(e.target.value)}
              className="w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
            {!isDateValid ? (
              <p className="mt-1 text-xs text-bad">Date must be within the last 30 days.</p>
            ) : isOlderThanTwoDays ? (
              <p className="mt-1 text-xs text-amber-500/90 dark:text-amber-400">
                Expenses older than 2 days won't count toward points or streaks.
              </p>
            ) : null}
          </div>

          {/* Note input */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="label-meta text-muted-foreground">Note (optional)</label>
              <span className="font-mono text-[11px] text-faint">{note.length}/140</span>
            </div>
            <input
              type="text"
              maxLength={140}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What was this for?"
              className="w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/40"
            />
          </div>
        </div>

        <DialogFooter className="flex flex-row items-center justify-between gap-2 sm:justify-between">
          <button
            type="button"
            disabled={del.isPending || saving}
            onClick={handleDelete}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-bad hover:bg-bad/10 transition-colors disabled:opacity-50"
          >
            <Trash2 className="size-3.5" />
            {del.isPending ? "Deleting…" : "Delete"}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-xl border border-border px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                saving ||
                !isDateValid ||
                parseFloat(amount) <= 0 ||
                !categoryId ||
                note.trim().length > 140
              }
              onClick={handleSave}
              className="rounded-xl bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
