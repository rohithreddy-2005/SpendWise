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
    <div className="flex items-center gap-3.5 border-b border-border/60 py-3.5 last:border-b-0">
      <div
        className={cn(
          "grid size-11 shrink-0 place-items-center rounded-[14px] shadow-jar",
          tone === "bad" && "bg-bad/12 text-bad",
          tone === "warn" && "bg-warn/18 text-warn",
          tone === "good" && "bg-good/14 text-good",
          tone === "neutral" && "bg-muted text-muted-foreground",
        )}
      >
        <CategoryIcon name={icon} className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-medium">{name}</span>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {formatMoney(spent, currency)}
            {limit > 0 ? (
              <span className="text-faint"> / {formatMoney(limit, currency)}</span>
            ) : (
              <span className="text-faint"> · no budget</span>
            )}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted/80 inset-shadow-sm">
          <div
            className={cn("liquid-fill h-full rounded-full", TONE_BAR[tone])}
            style={{ width: `${limit > 0 ? percent : 0}%`, animationDelay: `${delay}ms` }}
          />
        </div>
      </div>
    </div>
  );
}
