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
  useAddWishlistItem,
  useCategories,
  useUpdateWishlistItem,
  type WishlistItemWithCategory,
} from "@/lib/data";
import { parseRupeesToPaise } from "@/lib/money";
import { getCurrencySymbol, type WishlistPriority } from "@/lib/spendwise";

interface WishlistDialogProps {
  item?: WishlistItemWithCategory | null | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId?: string | undefined;
  currency?: string | undefined;
}

export function WishlistDialog({
  item,
  open,
  onOpenChange,
  userId,
  currency = "INR",
}: WishlistDialogProps) {
  const { data: categories = [] } = useCategories();
  const add = useAddWishlistItem(userId);
  const update = useUpdateWishlistItem();

  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [savedAmount, setSavedAmount] = useState("");
  const [priority, setPriority] = useState<WishlistPriority>("medium");
  const [targetDate, setTargetDate] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const symbol = getCurrencySymbol(currency);
  const isEditing = Boolean(item);

  useEffect(() => {
    if (item) {
      setName(item.name);
      setPrice(String(item.price));
      setSavedAmount(String(item.saved_amount ?? 0));
      setPriority(item.priority as WishlistPriority);
      setTargetDate(item.target_date ?? "");
      setCategoryId(item.category_id ?? "");
      setUrl(item.url ?? "");
      setNote(item.note ?? "");
    } else {
      setName("");
      setPrice("");
      setSavedAmount("0");
      setPriority("medium");
      setTargetDate("");
      setCategoryId("");
      setUrl("");
      setNote("");
    }
  }, [item, open]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;

    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > 80) {
      toast.error("Name must be between 1 and 80 characters");
      return;
    }

    let parsedPrice: number;
    try {
      parsedPrice = parseRupeesToPaise(price, { allowZero: true }) / 100;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Price must be 0 or more");
      return;
    }

    let parsedSaved = 0;
    if (savedAmount.trim() !== "") {
      try {
        parsedSaved = parseRupeesToPaise(savedAmount, { allowZero: true }) / 100;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Saved amount must be 0 or more");
        return;
      }
    }

    const trimmedUrl = url.trim();
    if (trimmedUrl) {
      if (trimmedUrl.length > 500) {
        toast.error("Link URL must be 500 characters or less");
        return;
      }
      if (!/^https?:\/\//i.test(trimmedUrl)) {
        toast.error("Link must start with http:// or https://");
        return;
      }
    }

    const trimmedNote = note.trim();
    if (trimmedNote && trimmedNote.length > 280) {
      toast.error("Note must be 280 characters or less");
      return;
    }

    setIsSubmitting(true);
    try {
      if (isEditing && item) {
        await update.mutateAsync({
          id: item.id,
          name: trimmedName,
          price: parsedPrice,
          saved_amount: parsedSaved,
          priority,
          target_date: targetDate || null,
          category_id: categoryId || null,
          url: trimmedUrl || null,
          note: trimmedNote || null,
        });
        toast.success("Wishlist item updated");
      } else {
        await add.mutateAsync({
          name: trimmedName,
          price: parsedPrice,
          saved_amount: parsedSaved,
          priority,
          target_date: targetDate || null,
          category_id: categoryId || null,
          url: trimmedUrl || null,
          note: trimmedNote || null,
        });
        toast.success("Added to Plan to buy");
      }
      onOpenChange(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save item";
      if (msg.toLowerCase().includes("limit reached")) {
        toast.error("Wishlist limit reached (max 200 items)");
      } else {
        toast.error(msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit planned item" : "Plan a new purchase"}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Name */}
          <div>
            <label className="label-meta mb-1 block text-muted-foreground">
              What do you plan to buy? <span className="text-bad">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Noise-cancelling headphones, Air fryer"
              maxLength={80}
              required
              className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
            />
          </div>

          {/* Price & Saved Amount */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-meta mb-1 block text-muted-foreground">
                Target price ({symbol}) <span className="text-bad">*</span>
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0"
                required
                className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 tabular text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="label-meta mb-1 block text-muted-foreground">
                Saved so far ({symbol})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={savedAmount}
                onChange={(e) => setSavedAmount(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 tabular text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Priority & Target Date */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-meta mb-1 block text-muted-foreground">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as WishlistPriority)}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                <option value="high">High priority</option>
                <option value="medium">Medium priority</option>
                <option value="low">Low priority</option>
              </select>
            </div>
            <div>
              <label className="label-meta mb-1 block text-muted-foreground">
                Target date (optional)
              </label>
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Category */}
          <div>
            <label className="label-meta mb-1 block text-muted-foreground">
              Category (optional)
            </label>
            <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto rounded-xl border border-border p-2">
              <button
                type="button"
                onClick={() => setCategoryId("")}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                  categoryId === ""
                    ? "bg-primary text-primary-foreground font-medium"
                    : "text-muted-foreground hover:bg-muted"
                }`}
              >
                <span>None</span>
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryId(c.id)}
                  className={`flex items-center gap-2 truncate rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                    categoryId === c.id
                      ? "bg-primary text-primary-foreground font-medium"
                      : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <CategoryIcon name={c.icon} className="size-3.5 shrink-0" />
                  <span className="truncate">{c.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Link URL */}
          <div>
            <label className="label-meta mb-1 block text-muted-foreground">
              Link / Store URL (optional)
            </label>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/product"
              maxLength={500}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
            />
          </div>

          {/* Note */}
          <div>
            <label className="label-meta mb-1 block text-muted-foreground">
              Note (optional, {280 - note.length} left)
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Why this item, model preference, or waiting for a festive sale..."
              maxLength={280}
              rows={2}
              className="w-full resize-none rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none"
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
              disabled={isSubmitting}
              className="press flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {isSubmitting ? "Saving..." : isEditing ? "Save changes" : "Add to list"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
