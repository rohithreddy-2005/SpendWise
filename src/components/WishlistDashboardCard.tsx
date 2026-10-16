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
  high: { label: "High", className: "bg-warn/15 text-warn border-warn/30" },
  medium: { label: "Medium", className: "bg-primary/10 text-primary border-primary/25" },
  low: { label: "Low", className: "bg-muted text-muted-foreground border-border" },
};

export function WishlistDashboardCard({ userId, currency = "INR" }: WishlistDashboardCardProps) {
  const { data: allItems = [], isLoading } = useWishlistItems(userId, "planned");

  const topItem = sortWishlistItems(allItems)[0];

  if (!topItem) {
    return (
      <section>
        <div className="flex items-baseline justify-between px-1 mb-2">
          <span className="label-meta text-muted-foreground">Plan to buy</span>
          <Link
            to="/wishlist"
            className="flex items-center gap-1 font-mono text-xs text-primary hover:underline"
          >
            <span>Start a list</span>
            <ArrowRight className="size-3" />
          </Link>
        </div>
        <Link
          to="/wishlist"
          className="panel rise-in flex items-center justify-between p-4 transition-colors hover:bg-muted/40"
        >
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="size-4" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">Save for future purchases</p>
              <p className="font-mono text-[11px] text-faint">
                Track big goals, stash savings, and buy guilt-free.
              </p>
            </div>
          </div>
          <ArrowRight className="size-4 text-muted-foreground" />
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
      <div className="flex items-baseline justify-between px-1 mb-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-primary" />
          <span className="label-meta text-muted-foreground">Plan to buy · Top priority</span>
        </div>
        <Link
          to="/wishlist"
          className="flex items-center gap-1 font-mono text-xs text-primary hover:underline"
        >
          <span>View all ({allItems.length})</span>
          <ArrowRight className="size-3" />
        </Link>
      </div>

      <Link
        to="/wishlist"
        className="panel rise-in block p-4 transition-colors hover:bg-muted/30"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  "rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wider",
                  priorityConfig.className,
                )}
              >
                {priorityConfig.label}
              </span>
              {topItem.categories ? (
                <span className="flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                  <CategoryIcon name={topItem.categories.icon} className="size-2.5" />
                  <span className="truncate">{topItem.categories.name}</span>
                </span>
              ) : null}
            </div>
            <h4 className="mt-1.5 truncate font-display text-sm font-semibold text-foreground">
              {topItem.name}
            </h4>
          </div>

          <div className="text-right">
            <span className="font-mono text-sm font-medium tabular-nums text-foreground">
              {formatMoney(Number(topItem.saved_amount), currency)}
            </span>
            <span className="block font-mono text-[10px] text-muted-foreground">
              of {formatMoney(Number(topItem.price), currency)}
            </span>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "liquid-fill h-full rounded-full transition-all",
              savings.progressPct >= 100 ? "bg-good" : "bg-primary",
            )}
            style={{ width: `${savings.progressPct}%` }}
          />
        </div>

        {/* Subtext */}
        <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-muted-foreground">
          <span>{Math.round(savings.progressPct)}% funded</span>
          {savings.stillNeeded > 0 ? (
            topItem.target_date && savings.monthlySaving && !savings.isPast ? (
              <span className="text-primary font-medium">
                Save {formatMoney(savings.monthlySaving, currency)} / mo
              </span>
            ) : (
              <span>{formatMoney(savings.stillNeeded, currency)} to go</span>
            )
          ) : (
            <span className="text-good font-medium">Ready to buy!</span>
          )}
        </div>
      </Link>
    </section>
  );
}
