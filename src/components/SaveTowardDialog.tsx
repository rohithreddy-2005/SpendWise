import { useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSaveTowardWishlistItem, type WishlistItemWithCategory } from "@/lib/data";
import { parseRupeesToPaise } from "@/lib/money";
import { formatMoney, getCurrencySymbol } from "@/lib/spendwise";

interface SaveTowardDialogProps {
  item: WishlistItemWithCategory | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currency?: string | undefined;
}

export function SaveTowardDialog({
  item,
  open,
  onOpenChange,
  currency = "INR",
}: SaveTowardDialogProps) {
  const saveToward = useSaveTowardWishlistItem();
  const [amount, setAmount] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!item) return null;

  const symbol = getCurrencySymbol(currency);
  const stillNeeded = Math.max(0, Number(item.price) - Number(item.saved_amount));
  const isINR = (currency || "INR").toUpperCase() === "INR";
  const quickPicks = isINR ? [200, 500, 1000, 2000] : [5, 10, 25, 50];

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting || !item) return;

    let parsedPaise: number;
    try {
      parsedPaise = parseRupeesToPaise(amount);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Enter an amount greater than 0");
      return;
    }
    const val = parsedPaise / 100;

    setIsSubmitting(true);
    try {
      await saveToward.mutateAsync({
        id: item.id,
        currentSaved: Number(item.saved_amount ?? 0),
        addAmount: val,
      });
      toast.success(`Saved ${formatMoney(val, currency)} toward ${item.name}!`);
      setAmount("");
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to update savings");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>I saved towards this</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-4 pt-2">
          <div className="rounded-xl bg-surface-raised p-3 text-sm">
            <p className="font-medium text-foreground">{item.name}</p>
            <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>Goal: {formatMoney(Number(item.price), currency)}</span>
              <span>Saved: {formatMoney(Number(item.saved_amount), currency)}</span>
            </div>
            {stillNeeded > 0 ? (
              <p className="mt-1 tabular text-xs text-primary">
                {formatMoney(stillNeeded, currency)} still needed
              </p>
            ) : (
              <p className="mt-1 tabular text-xs text-good">Goal reached!</p>
            )}
          </div>

          <div>
            <label className="label-meta mb-1 block text-muted-foreground">
              How much did you set aside? ({symbol})
            </label>
            <input
              type="number"
              step="any"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              required
              autoFocus
              className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 tabular text-base text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
            />
          </div>

          {/* Quick pick chips */}
          <div className="flex flex-wrap gap-1.5">
            {quickPicks.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setAmount(String(q))}
                className="press rounded-lg border border-border bg-surface px-2.5 py-1 tabular text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                +{formatMoney(q, currency, true)}
              </button>
            ))}
            {stillNeeded > 0 ? (
              <button
                type="button"
                onClick={() => setAmount(String(stillNeeded))}
                className="press rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 tabular text-xs text-primary hover:bg-primary/20"
              >
                Full remaining ({formatMoney(stillNeeded, currency, true)})
              </button>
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
              {isSubmitting ? "Saving..." : "Add to savings"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
