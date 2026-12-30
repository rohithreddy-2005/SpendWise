import { useState } from "react";
import { ChevronDown, Loader2, Sparkles, ArrowRight, RefreshCw } from "lucide-react";
import { useCoach } from "@/lib/ai-coach";
import { cn } from "@/lib/utils";

const PROMPTS = [
  "Where is my money leaking?",
  "How do I save 10% next month?",
  "Am I on track this month?",
];

export function AiCoachPanel() {
  const coach = useCoach();
  const [expanded, setExpanded] = useState(false);
  const [question, setQuestion] = useState("");
  const briefing = coach.data;

  const ask = (q?: string) => {
    if (coach.isPending) return;
    coach.mutate(q ?? (question.trim() || undefined));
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
            <Sparkles className="size-[17px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold leading-tight">AI money coach</h2>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                Coming soon
              </span>
            </div>
            <p className="truncate text-[12px] text-muted-foreground">
              Conversational spending briefings — provider not configured yet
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
          {briefing ? (
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => ask()}
                disabled={coach.isPending}
                aria-label="Refresh coaching"
                className="press grid size-10 place-items-center rounded-xl border border-border text-muted-foreground"
              >
                <RefreshCw className={cn("size-4", coach.isPending && "animate-spin")} />
              </button>
            </div>
          ) : null}

          {!briefing && !coach.isPending ? (
            <button
              onClick={() => ask()}
              className="press mt-4 min-h-11 w-full rounded-xl bg-primary px-4 py-3 text-sm font-medium text-primary-foreground"
            >
              Get this month&rsquo;s briefing
            </button>
          ) : null}

          {coach.isPending ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Reading your month…
            </p>
          ) : null}

          {coach.isError ? (
            <p className="mt-3 rounded-xl border border-bad/30 bg-bad/8 px-3 py-2 text-sm text-bad">
              {(coach.error as Error).message}
            </p>
          ) : null}

          {briefing && !coach.isPending ? (
            <div className="rise-in mt-4 space-y-4">
              <div>
                <h3 className="text-lg leading-snug">{briefing.headline}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {briefing.summary}
                </p>
              </div>

              {briefing.observations.length > 0 ? (
                <ul className="space-y-2">
                  {briefing.observations.map((o, i) => (
                    <li key={i} className="flex gap-2 text-sm leading-relaxed">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/70" />
                      <span>{o}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              {briefing.actions.length > 0 ? (
                <div className="space-y-2">
                  <p className="label-meta text-muted-foreground">Try this</p>
                  {briefing.actions.map((a, i) => (
                    <div
                      key={i}
                      className="rounded-2xl border border-border bg-elevated px-3.5 py-3"
                    >
                      <p className="flex items-center gap-1.5 text-sm font-medium">
                        <ArrowRight className="size-3.5 text-primary" />
                        {a.label}
                      </p>
                      <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                        {a.detail}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="mt-4 border-t border-border pt-3">
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
              {PROMPTS.map((p) => (
                <button
                  key={p}
                  onClick={() => {
                    setQuestion(p);
                    ask(p);
                  }}
                  disabled={coach.isPending}
                  className="press min-h-11 shrink-0 rounded-full border border-border px-4 py-2 text-xs text-muted-foreground"
                >
                  {p}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask();
              }}
              className="flex gap-2"
            >
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about your spending…"
                className="min-h-11 flex-1 rounded-xl border border-input bg-elevated px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
              <button
                type="submit"
                disabled={coach.isPending || !question.trim()}
                className="press min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-40"
              >
                Ask
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
}
