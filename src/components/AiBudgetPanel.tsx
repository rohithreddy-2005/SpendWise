import { useState } from "react";
import { ChevronDown, Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { GOAL_COPY, useBudgetSuggestions, type BudgetGoal } from "@/lib/ai-coach";
import { formatMoney } from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export function AiBudgetPanel({
  currency,
  onApply,
}: {
  currency: string;
  onApply: (items: { category_id: string; limit_amount: number }[]) => Promise<void> | void;
}) {
  const suggest = useBudgetSuggestions();
  const [expanded, setExpanded] = useState(false);
  const [goal, setGoal] = useState<BudgetGoal>("balanced");
  const [applying, setApplying] = useState(false);
  const result = suggest.data;
  const suggestions = result?.suggestions ?? [];

  const applyAll = async () => {
    if (!suggestions.length) return;
    setApplying(true);
    try {
      await onApply(
        suggestions.map((s) => ({ category_id: s.category_id, limit_amount: s.suggested })),
      );
      toast.success(`Applied ${suggestions.length} budget limits`);
    } catch {
      toast.error("Could not save those limits");
    } finally {
      setApplying(false);
    }
  };

  return (
    <section className="panel p-4">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
            <Wand2 className="size-[17px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold leading-tight">Auto-budget</h2>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                Coming soon
              </span>
            </div>
            <p className="truncate text-[12px] text-muted-foreground">
              AI-suggested monthly limits — provider not configured yet
            </p>
          </div>
        </div>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-180",
          )}
        />
      </button>

      {expanded ? (
        <div className="mt-3 border-t border-border pt-3">
          <div className="flex gap-2">
            {(Object.keys(GOAL_COPY) as BudgetGoal[]).map((g) => (
              <button
                key={g}
                onClick={() => setGoal(g)}
                className={cn(
                  "press min-h-11 flex-1 rounded-xl border px-2 py-2 text-xs font-medium transition-colors",
                  goal === g
                    ? "border-primary bg-primary/12 text-primary"
                    : "border-border text-muted-foreground",
                )}
              >
                {GOAL_COPY[g].label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-muted-foreground">{GOAL_COPY[goal].hint}</p>

          <button
            onClick={() => suggest.mutate(goal)}
            disabled={suggest.isPending}
            className="press mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            {suggest.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {suggest.isPending ? "Shaping your budget…" : "Suggest budgets"}
          </button>

          {suggest.isError ? (
            <p className="mt-3 rounded-xl border border-bad/30 bg-bad/8 px-3 py-2 text-sm text-bad">
              {(suggest.error as Error).message}
            </p>
          ) : null}

          {result ? (
            <div className="rise-in mt-4 space-y-3">
              {result.note ? (
                <div
                  className={cn(
                    "text-sm leading-relaxed text-muted-foreground",
                    suggestions.length === 0 &&
                      "rounded-2xl border border-primary/20 bg-primary/8 p-3 text-xs",
                  )}
                >
                  {result.note}
                </div>
              ) : null}

              {suggestions.length > 0 ? (
                <>
                  <ul className="space-y-2">
                    {suggestions.map((s) => (
                      <li
                        key={s.category_id}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-elevated px-3.5 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{s.category}</p>
                          <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">
                            {s.rationale || `Averages ${formatMoney(s.average, currency)} a month`}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="figure-md text-base">
                            {formatMoney(s.suggested, currency)}
                          </p>
                          <p className="label-meta text-faint">
                            {s.current > 0
                              ? `now ${formatMoney(s.current, currency)}`
                              : "no limit yet"}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <button
                    onClick={applyAll}
                    disabled={applying}
                    className="press min-h-11 w-full rounded-xl border border-primary bg-primary/10 px-4 py-3 text-sm font-medium text-primary disabled:opacity-60"
                  >
                    {applying ? "Applying…" : `Apply all ${suggestions.length} limits`}
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
