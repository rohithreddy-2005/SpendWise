import { Link } from "@tanstack/react-router";
import { ArrowRight, Sparkles } from "lucide-react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { useWishlistItems } from "@/lib/data";
import {
  computeWishlistSavings,
  formatMoney,
  sortWishlistItems,
  type WishlistPriority,
} from "@/lib/spendwise";
import { cn } from "@/lib/utils";

interface WishlistDashboardCardProps {
  userId?: string | undefined;
  currency?: string | undefined;
}

const PRIORITY_BADGE: Record<WishlistPriority, { label: string; className: string }> = {
  high: { label: "High", className: "pastel-peach" },
  medium: { label: "Medium", className: "pastel-blue" },
  low: { label: "Low", className: "bg-muted text-muted-foreground" },
};

export function WishlistDashboardCard({ userId, currency = "INR" }: WishlistDashboardCardProps) {
  const { data: allItems = [] } = useWishlistItems(userId, "planned");
  const topItem = sortWishlistItems(allItems)[0];

  if (!topItem) {
    return (
      <section>
        <div className="mb-2.5 flex items-center justify-between px-0.5">
          <span className="text-[15px] font-semibold">Plan to buy</span>
          <Link
            to="/wishlist"
            className="flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground"
          >
            <span>Start a list</span>
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <Link
          to="/wishlist"
          className="panel rise-in flex items-center justify-between gap-3 p-4 transition-colors hover:bg-muted/50"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="pastel-lavender grid size-10 shrink-0 place-items-center rounded-xl">
              <Sparkles className="size-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-medium text-foreground">
                Save for future purchases
              </p>
              <p className="truncate text-[12px] text-muted-foreground">
                Track big goals, stash savings, and buy guilt-free.
              </p>
            </div>
          </div>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
        </Link>
      </section>
    );
  }

  const savings = computeWishlistSavings(
    Number(topItem.price),
    Number(topItem.saved_amount),
    topItem.target_date,
  );
  const priorityConfig =
    PRIORITY_BADGE[topItem.priority as WishlistPriority] ?? PRIORITY_BADGE.medium;

  return (
    <section>
      <div className="mb-2.5 flex items-center justify-between px-0.5">
        <span className="text-[15px] font-semibold">Plan to buy</span>
        <Link
          to="/wishlist"
          className="flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground"
        >
          <span>View all ({allItems.length})</span>
          <ArrowRight className="size-3.5" />
        </Link>
      </div>

      <Link to="/wishlist" className="panel rise-in block p-4 transition-colors hover:bg-muted/40">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                  priorityConfig.className,
                )}
              >
                {priorityConfig.label}
              </span>
              {topItem.categories ? (
                <span className="flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[11px] text-muted-foreground">
                  <CategoryIcon name={topItem.categories.icon} className="size-3" />
                  <span className="truncate">{topItem.categories.name}</span>
                </span>
              ) : null}
            </div>
            <h4 className="mt-2 truncate text-[15px] font-semibold text-foreground">
              {topItem.name}
            </h4>
          </div>

          <div className="shrink-0 text-right">
            <span className="figure-md block text-[15px] tabular text-foreground">
              {formatMoney(Number(topItem.saved_amount), currency)}
            </span>
            <span className="block text-[12px] text-muted-foreground tabular">
              of {formatMoney(Number(topItem.price), currency)}
            </span>
          </div>
        </div>

        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "liquid-fill h-full rounded-full transition-all",
              savings.progressPct >= 100 ? "bg-good" : "bg-primary",
            )}
            style={{ width: `${savings.progressPct}%` }}
          />
        </div>

        <div className="mt-2 flex items-center justify-between text-[12px] text-muted-foreground tabular">
          <span>{Math.round(savings.progressPct)}% funded</span>
          {savings.stillNeeded > 0 ? (
            topItem.target_date && savings.monthlySaving && !savings.isPast ? (
              <span className="font-medium text-foreground">
                Save {formatMoney(savings.monthlySaving, currency)} / mo
              </span>
            ) : (
              <span>{formatMoney(savings.stillNeeded, currency)} to go</span>
            )
          ) : (
            <span className="font-medium text-good">Ready to buy</span>
          )}
        </div>
      </Link>
    </section>
  );
}
