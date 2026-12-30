import { CategoryIcon } from "@/components/CategoryIcon";
import { budgetTone, formatMoney, pct, TONE_BAR } from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export function BudgetBar({
  name,
  icon,
  spent,
  limit,
  currency,
  delay = 0,
}: {
  name: string;
  icon: string;
  spent: number;
  limit: number;
  currency: string;
  delay?: number;
}) {
  const tone = budgetTone(spent, limit);
  const percent = Math.min(100, pct(spent, limit));

  return (
    <div className="flex items-center gap-3.5 border-b border-border/70 py-3.5 last:border-b-0">
      <div
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-xl",
          tone === "bad" && "pastel-peach",
          tone === "warn" && "pastel-cream",
          tone === "good" && "pastel-mint",
          tone === "neutral" && "bg-muted text-foreground",
        )}
      >
        <CategoryIcon name={icon} className="size-[18px]" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[14px] font-medium">{name}</span>
          <span className="shrink-0 text-[13px] text-muted-foreground tabular">
            {formatMoney(spent, currency)}
            {limit > 0 ? (
              <span className="text-faint"> / {formatMoney(limit, currency)}</span>
            ) : (
              <span className="text-faint"> · no budget</span>
            )}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
          <div
            className={cn("liquid-fill h-full rounded-full", TONE_BAR[tone])}
            style={{ width: `${limit > 0 ? percent : 0}%`, animationDelay: `${delay}ms` }}
          />
        </div>
      </div>
    </div>
  );
}
