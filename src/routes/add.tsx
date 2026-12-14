import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Check, ChevronLeft, Delete, RotateCcw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { CategoryIcon } from "@/components/CategoryIcon";
import { useSession } from "@/hooks/useSession";
import {
  useAddExpense,
  useBudgets,
  useCategories,
  useDeleteExpense,
  useProfile,
  useRecentExpenses,
} from "@/lib/data";
import { haptic } from "@/lib/motion";
import { parseQuickAdd, suggestAmounts } from "@/lib/quickparse";
import { addDays, formatMoney, getCurrencySymbol, monthKey, pct, toISODate } from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/add")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Add an expense — SpendWise" },
      {
        name: "description",
        content:
          "Repeat your last expense in one tap, type “uber 340”, or use the keypad — logging takes two taps at most.",
      },
      { property: "og:title", content: "Add an expense — SpendWise" },
      {
        property: "og:description",
        content: "One-tap repeat, smart chips, free-text quick add and a two-tap keypad.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Add">
      <QuickAdd />
    </AppShell>
  ),
});

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"];

function QuickAdd() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useSession();
  const { data: profile } = useProfile(user?.id);
  const { data: categories = [] } = useCategories();
  const { data: expenses = [] } = useRecentExpenses(user?.id);
  const { data: budgets = [] } = useBudgets(user?.id);
  const addExpense = useAddExpense(user?.id);
  const deleteExpense = useDeleteExpense();

  const currency = profile?.currency ?? "INR";
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [raw, setRaw] = useState("");
  const [note, setNote] = useState("");
  const [quick, setQuick] = useState("");
  const [date, setDate] = useState(toISODate(new Date()));
  const [showDate, setShowDate] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const minDate = useMemo(() => toISODate(addDays(new Date(), -30)), []);
  const maxDate = useMemo(() => toISODate(addDays(new Date(), 1)), []);
  const twoDaysAgo = useMemo(() => toISODate(addDays(new Date(), -2)), []);
  const isDateValid = date >= minDate && date <= maxDate;
  const isOlderThanTwoDays = isDateValid && date < twoDaysAgo;

  const ordered = useMemo(() => {
    const recency = new Map<string, string>();
    for (const e of expenses) {
      if (!recency.has(e.category_id)) recency.set(e.category_id, e.created_at);
    }
    const pinned = categories
      .filter((c) => recency.has(c.id))
      .sort((a, b) => (recency.get(b.id)! > recency.get(a.id)! ? 1 : -1))
      .slice(0, 4);
    const rest = categories.filter((c) => !pinned.some((p) => p.id === c.id));
    return { pinned, rest };
  }, [categories, expenses]);

  const last = expenses[0] ?? null;

  /** Categories ranked by how often they're used around this time of day. */
  const timeChips = useMemo(() => {
    const hour = new Date().getHours();
    const score = new Map<string, number>();
    for (const e of expenses.slice(0, 120)) {
      const h = new Date(e.created_at).getHours();
      const near = Math.abs(h - hour) <= 2 ? 3 : 1;
      score.set(e.category_id, (score.get(e.category_id) ?? 0) + near);
    }
    return [...score.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([id]) => categories.find((c) => c.id === id))
      .filter((c): c is (typeof categories)[number] => Boolean(c));
  }, [expenses, categories]);

  const amount = Number(raw || "0");
  const selected = categories.find((c) => c.id === categoryId) ?? null;

  const amountChips = useMemo(() => {
    if (!categoryId) return [];
    return suggestAmounts(
      expenses.filter((e) => e.category_id === categoryId).map((e) => Number(e.amount)),
    );
  }, [expenses, categoryId]);

  const parsed = useMemo(() => parseQuickAdd(quick, categories), [quick, categories]);
  const parsedCategory = categories.find((c) => c.id === parsed.categoryId) ?? null;

  function press(key: string) {
    haptic(8);
    if (key === "del") {
      setRaw((v) => v.slice(0, -1));
      return;
    }
    if (key === "." && raw.includes(".")) return;
    if (raw.includes(".") && raw.split(".")[1]!.length >= 2) return;
    if (raw.replace(".", "").length >= 9) return;
    setRaw((v) => (v === "0" && key !== "." ? key : v + key));
  }

  async function log(input: {
    amount: number;
    category_id: string;
    note: string | null;
    spent_on: string;
  }) {
    if (!user) {
      openAuthModal("Sign in to start logging your expenses");
      return;
    }
    if (addExpense.isPending) return;
    const category = categories.find((c) => c.id === input.category_id);
    try {
      const row = await addExpense.mutateAsync(input);
      haptic([10, 30, 14]);
      setConfirmed(true);

      toast.success(`${formatMoney(input.amount, currency)} · ${category?.name ?? "Expense"}`, {
        description: "Saved. Tap undo within a few seconds to reverse it.",
        duration: 6000,
        action: {
          label: "Undo",
          onClick: () => {
            deleteExpense.mutate(row.id, {
              onSuccess: () => toast("Expense removed"),
              onError: (err) =>
                toast.error(err instanceof Error ? err.message : "Could not undo expense"),
            });
          },
        },
      });

      checkBudget(input.category_id, input.amount);
      window.setTimeout(() => navigate({ to: "/" }), 420);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that expense");
    }
  }

  function checkBudget(catId: string, added: number) {
    const budget = budgets.find((b) => b.category_id === catId && b.month === monthKey());
    if (!budget) return;
    const spent =
      expenses
        .filter((e) => e.category_id === catId && e.spent_on >= monthKey())
        .reduce((s, e) => s + Number(e.amount), 0) + added;
    const p = pct(spent, Number(budget.limit_amount));
    const name = categories.find((c) => c.id === catId)?.name ?? "This category";
    if (p >= 100) {
      toast.warning(`${name} is over its monthly budget`, {
        description: `${formatMoney(spent, currency)} of ${formatMoney(Number(budget.limit_amount), currency)} used.`,
      });
    } else if (p >= 80) {
      toast(`${name} is at ${Math.round(p)}% of budget`, {
        description: `${formatMoney(Number(budget.limit_amount) - spent, currency)} left this month.`,
      });
    }
  }

  if (confirmed) {
    return (
      <div className="mx-auto grid min-h-[50vh] max-w-md place-items-center">
        <div className="check-pop grid size-20 place-items-center rounded-full bg-good/15 text-good shadow-lift">
          <Check className="size-9" strokeWidth={2} />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md">
      {selected ? (
        <button
          onClick={() => setCategoryId(null)}
          className="press mb-4 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground"
        >
          <ChevronLeft className="size-4" />
          Change category
        </button>
      ) : null}

      {!selected ? (
        <div className="rise-in">
          <h1 className="font-display text-[27px] font-normal leading-tight">
            What did you spend on?
          </h1>

          {/* One-tap repeat of the last expense */}
          {last ? (
            <button
              onClick={() =>
                log({
                  amount: Number(last.amount),
                  category_id: last.category_id,
                  note: last.note ?? null,
                  spent_on: toISODate(new Date()),
                })
              }
              disabled={addExpense.isPending}
              className="press-deep mt-5 flex w-full items-center gap-3 rounded-2xl border border-gold/30 bg-surface px-4 py-3.5 text-left"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold/15 text-gold">
                <RotateCcw className="size-4.5" strokeWidth={1.75} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">Repeat last</span>
                <span className="block truncate font-mono text-[11px] text-faint">
                  {last.categories?.name ?? "Expense"} ·{" "}
                  {formatMoney(Number(last.amount), currency)}
                </span>
              </span>
              <Sparkles className="size-4 text-gold" />
            </button>
          ) : null}

          {/* Free-text quick add */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!parsed.amount || !parsed.categoryId) return;
              log({
                amount: parsed.amount,
                category_id: parsed.categoryId,
                note: parsed.note,
                spent_on: toISODate(new Date()),
              });
            }}
            className="mt-3"
          >
            <input
              value={quick}
              onChange={(e) => setQuick(e.target.value)}
              placeholder='Type it: "lunch 180" or "groceries 1800"'
              aria-label="Quick add by typing"
              className="min-h-12 w-full rounded-2xl border border-input bg-elevated px-4 py-3 text-sm shadow-jar outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/35"
            />
            {quick.trim() ? (
              <button
                type="submit"
                disabled={!parsed.amount || !parsed.categoryId || addExpense.isPending}
                className="press mt-2 min-h-11 w-full rounded-2xl bg-primary py-3 text-sm font-medium text-primary-foreground shadow-jar disabled:opacity-40"
              >
                {parsed.amount && parsedCategory
                  ? `Log ${formatMoney(parsed.amount, currency)} to ${parsedCategory.name}`
                  : "Add an amount and a category word"}
              </button>
            ) : null}
          </form>

          {/* Smart chips ranked by time-of-day pattern */}
          {timeChips.length > 0 ? (
            <>
              <p className="label-meta mt-6 text-muted-foreground">Likely right now</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {timeChips.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      haptic();
                      setCategoryId(c.id);
                    }}
                    className="press inline-flex min-h-11 items-center gap-2 rounded-full border border-border/70 bg-surface px-4 py-2 text-xs font-medium shadow-jar"
                  >
                    <CategoryIcon name={c.icon} className="size-4 text-primary" />
                    {c.name}
                  </button>
                ))}
              </div>
            </>
          ) : null}

          {ordered.pinned.length > 0 ? (
            <>
              <p className="label-meta mt-6 text-muted-foreground">Recent</p>
              <div className="mt-2.5 grid grid-cols-4 gap-2.5">
                {ordered.pinned.map((c) => (
                  <CategoryTile key={c.id} category={c} onPick={setCategoryId} />
                ))}
              </div>
            </>
          ) : null}

          <p className="label-meta mt-6 text-muted-foreground">All categories</p>
          <div className="mt-2.5 grid grid-cols-4 gap-2.5">
            {ordered.rest.map((c) => (
              <CategoryTile key={c.id} category={c} onPick={setCategoryId} />
            ))}
          </div>
        </div>
      ) : (
        <div className="expand-in panel-lift p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="grid size-9 place-items-center rounded-xl bg-primary/12 text-primary">
                <CategoryIcon name={selected.icon} className="size-4" />
              </div>
              <span className="text-sm font-medium">{selected.name}</span>
            </div>
            <button
              onClick={() => setShowDate((v) => !v)}
              className="press min-h-11 font-mono text-[11px] text-muted-foreground underline-offset-4 hover:underline"
            >
              {date === toISODate(new Date()) ? "Today" : date}
            </button>
          </div>

          {showDate ? (
            <div className="mt-3">
              <input
                type="date"
                value={date}
                min={minDate}
                max={maxDate}
                onChange={(e) => setDate(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/35"
              />
              {!isDateValid ? (
                <p className="mt-1 text-xs text-bad">Date must be within the last 30 days.</p>
              ) : isOlderThanTwoDays ? (
                <p className="mt-1 text-xs text-amber-500/90 dark:text-amber-400">
                  Expenses older than 2 days won't count toward points or streaks.
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="mt-6 flex items-baseline justify-center">
            <span className="font-display text-2xl text-muted-foreground">
              {getCurrencySymbol(currency)}
            </span>
            <span className="figure-xl ml-1 text-[54px] leading-none">{raw || "0"}</span>
          </div>

          {amountChips.length > 0 ? (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {amountChips.map((a) => (
                <button
                  key={a}
                  onClick={() => {
                    haptic();
                    setRaw(String(a));
                  }}
                  className="press min-h-9 rounded-full border border-border/70 bg-elevated px-3.5 py-1.5 font-mono text-[11px] tabular-nums"
                >
                  {formatMoney(a, currency)}
                </button>
              ))}
            </div>
          ) : null}

          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={140}
            placeholder="Add a note (optional)"
            className="mt-5 min-h-11 w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-center text-sm outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/35"
          />

          <div className="mt-4 grid grid-cols-3 gap-2">
            {KEYS.map((k) => (
              <button
                key={k}
                onClick={() => press(k)}
                aria-label={k === "del" ? "Delete digit" : undefined}
                className="press-deep grid h-14 place-items-center rounded-2xl bg-elevated font-mono text-xl active:bg-accent"
              >
                {k === "del" ? <Delete className="size-5" strokeWidth={1.75} /> : k}
              </button>
            ))}
          </div>

          <button
            onClick={() =>
              log({
                amount,
                category_id: selected.id,
                note: note.trim() ? note.trim().slice(0, 140) : null,
                spent_on: date,
              })
            }
            disabled={amount <= 0 || !isDateValid || addExpense.isPending}
            className="press-deep mt-3 w-full rounded-2xl bg-primary py-4 text-sm font-medium text-primary-foreground disabled:opacity-40"
          >
            Save expense
          </button>
        </div>
      )}
    </div>
  );
}

function CategoryTile({
  category,
  onPick,
}: {
  category: { id: string; name: string; icon: string };
  onPick: (id: string) => void;
}) {
  return (
    <button
      onClick={() => {
        haptic();
        onPick(category.id);
      }}
      className={cn(
        "press-deep flex min-h-11 flex-col items-center gap-2 rounded-2xl border border-border/70 bg-surface px-1 py-3.5",
        "active:bg-accent",
      )}
    >
      <CategoryIcon name={category.icon} className="size-5 text-primary" />
      <span className="w-full truncate px-1 text-center text-[11px] font-medium">
        {category.name}
      </span>
    </button>
  );
}
