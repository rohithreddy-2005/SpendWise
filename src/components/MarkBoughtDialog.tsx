import { useEffect, useState } from "react";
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
  useMarkWishlistBought,
  type WishlistItemWithCategory,
} from "@/lib/data";
import { formatMoney, toISODate } from "@/lib/spendwise";

interface MarkBoughtDialogProps {
  item: WishlistItemWithCategory | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId?: string | undefined;
  currency?: string | undefined;
}

export function MarkBoughtDialog({
  item,
  open,
  onOpenChange,
  userId,
  currency = "INR",
}: MarkBoughtDialogProps) {
  const { data: categories = [] } = useCategories();
  const markBought = useMarkWishlistBought(userId);

  const [logExpense, setLogExpense] = useState(true);
  const [categoryId, setCategoryId] = useState("");
  const [spentOn, setSpentOn] = useState(() => toISODate(new Date()));
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (item) {
      setLogExpense(true);
      setSpentOn(toISODate(new Date()));
      if (item.category_id) {
        setCategoryId(item.category_id);
      } else if (categories.length > 0 && categories[0]) {
        setCategoryId(categories[0].id);
      }
    }
  }, [item, open, categories]);

  if (!item) return null;

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting || !item) return;

    if (logExpense && !categoryId) {
      toast.error("Please pick a category for the expense");
      return;
    }

    setIsSubmitting(true);
    try {
      const targetSpentDate = spentOn || toISODate(new Date());
      await markBought.mutateAsync({
        itemId: item.id,
        price: Number(item.price),
        name: item.name,
        logExpense,
        categoryId: logExpense ? categoryId : null,
        spentOn: targetSpentDate,
      });

      if (logExpense) {
        toast.success(`Marked as bought and logged ${formatMoney(Number(item.price), currency)} expense!`);
      } else {
        toast.success(`Marked ${item.name} as bought!`);
      }
      onOpenChange(false);
    } catch (err: any) {
      const msg = err?.message || "";
      if (
        msg.includes("not in planned status") ||
        msg.includes("already marked as bought") ||
        msg.includes("check_violation")
      ) {
        toast.info("This item is already marked as bought");
        onOpenChange(false);
      } else {
        toast.error(err?.message || "Failed to mark as bought");
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Mark as bought</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleConfirm} className="space-y-4 pt-2">
          <div className="rounded-2xl border border-border bg-surface-raised p-4">
            <h4 className="font-display font-medium text-foreground">{item.name}</h4>
            <p className="mt-1 font-mono text-sm text-primary">
              {formatMoney(Number(item.price), currency)}
            </p>
          </div>

          <div className="space-y-3">
            <label className="flex items-start gap-3 rounded-xl border border-border p-3 cursor-pointer hover:bg-muted/40 transition-colors">
              <input
                type="checkbox"
                checked={logExpense}
                onChange={(e) => setLogExpense(e.target.checked)}
                className="mt-0.5 size-4 rounded border-border text-primary focus:ring-primary"
              />
              <div className="text-xs">
                <span className="font-medium text-foreground block">
                  Log as an expense today
                </span>
                <span className="text-muted-foreground mt-0.5 block">
                  Adds this purchase to your expenses and awards points toward your rank and badges.
                </span>
              </div>
            </label>

            {logExpense ? (
              <div className="space-y-3 rounded-xl bg-muted/30 p-3">
                <div>
                  <label className="label-meta mb-1 block text-muted-foreground">Category</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    required
                    className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="label-meta mb-1 block text-muted-foreground">Date</label>
                  <input
                    type="date"
                    value={spentOn}
                    onChange={(e) => setSpentOn(e.target.value)}
                    required
                    className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            ) : null}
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
              disabled={isSubmitting}
              className="press rounded-xl bg-primary px-5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {isSubmitting ? "Updating..." : "Confirm bought"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
