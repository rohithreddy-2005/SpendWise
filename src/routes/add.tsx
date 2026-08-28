import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ChevronLeft, Delete } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { CategoryIcon } from "@/components/CategoryIcon";
import { useSession } from "@/hooks/useSession";
import {
  useAddExpense,
  useAwardPoints,
  useBudgets,
  useCategories,
  useProfile,
  useRecentExpenses,
} from "@/lib/data";
import { formatMoney, monthKey, pct, toISODate } from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/add")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Add an expense — SpendWise" },
      {
        name: "description",
        content: "Tap a category, punch in the amount, save. Logging an expense takes two taps.",
      },
      { property: "og:title", content: "Add an expense — SpendWise" },
      { property: "og:description", content: "Log spending in two taps with a numeric keypad." },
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
  const { user } = useSession();
  const { data: profile } = useProfile(user?.id);
  const { data: categories = [] } = useCategories();
  const { data: expenses = [] } = useRecentExpenses(user?.id);
  const { data: budgets = [] } = useBudgets(user?.id);
  const addExpense = useAddExpense(user?.id);
  const awardPoints = useAwardPoints(user?.id);

  const currency = profile?.currency ?? "USD";
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [raw, setRaw] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(toISODate(new Date()));
  const [showDate, setShowDate] = useState(false);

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

  const amount = Number(raw || "0");
  const selected = categories.find((c) => c.id === categoryId) ?? null;

  function press(key: string) {
    if (key === "del") {
      setRaw((v) => v.slice(0, -1));
      return;
    }
    if (key === "." && raw.includes(".")) return;
    if (raw.includes(".") && raw.split(".")[1]!.length >= 2) return;
    if (raw.replace(".", "").length >= 9) return;
    setRaw((v) => (v === "0" && key !== "." ? key : v + key));
  }

  async function save() {
    if (!categoryId || amount <= 0) return;
    try {
      await addExpense.mutateAsync({
        amount,
        category_id: categoryId,
        note: note.trim() ? note.trim().slice(0, 140) : null,
        spent_on: date,
      });

      // Streak point: one per distinct logging day.
      const alreadyLoggedToday = expenses.some((e) => e.spent_on === toISODate(new Date()));
      if (!alreadyLoggedToday && date === toISODate(new Date())) {
        awardPoints.mutate({ points: 10, reason: "Logged an expense today" });
      }

      toast.success(`${formatMoney(amount, currency)} logged to ${selected?.name}`);
      checkBudget(categoryId, amount);
      navigate({ to: "/" });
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

  return (
    <div className="mx-auto max-w-md">
      {selected ? (
        <button
          onClick={() => setCategoryId(null)}
          className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground"
        >
          <ChevronLeft className="size-4" />
          Change category
        </button>
      ) : null}

      {!selected ? (
        <div className="rise-in">
          <h1 className="font-display text-[26px] font-semibold leading-tight">
            What did you spend on?
          </h1>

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
        <div className="rise-in rounded-3xl border border-border bg-surface p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="grid size-9 place-items-center rounded-xl bg-primary/12 text-primary">
                <CategoryIcon name={selected.icon} className="size-4" />
              </div>
              <span className="text-sm font-medium">{selected.name}</span>
            </div>
            <button
              onClick={() => setShowDate((v) => !v)}
              className="font-mono text-[11px] text-muted-foreground underline-offset-4 hover:underline"
            >
              {date === toISODate(new Date()) ? "Today" : date}
            </button>
          </div>

          {showDate ? (
            <input
              type="date"
              value={date}
              max={toISODate(new Date())}
              onChange={(e) => setDate(e.target.value)}
              className="mt-3 w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
          ) : null}

          <div className="mt-6 flex items-baseline justify-center">
            <span className="font-display text-2xl text-muted-foreground">
              {formatMoney(0, currency).replace(/[\d.,\s]/g, "")}
            </span>
            <span className="figure-xl ml-1 text-[52px] leading-none">{raw || "0"}</span>
          </div>

          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={140}
            placeholder="Add a note (optional)"
            className="mt-5 w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-center text-sm outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/40"
          />

          <div className="mt-4 grid grid-cols-3 gap-2">
            {KEYS.map((k) => (
              <button
                key={k}
                onClick={() => press(k)}
                className="grid h-14 place-items-center rounded-2xl bg-elevated font-mono text-xl transition-[background-color,transform] active:translate-y-px active:bg-accent"
              >
                {k === "del" ? <Delete className="size-5" strokeWidth={1.75} /> : k}
              </button>
            ))}
          </div>

          <button
            onClick={save}
            disabled={amount <= 0 || addExpense.isPending}
            className="mt-3 w-full rounded-2xl bg-primary py-4 text-sm font-medium text-primary-foreground transition-[background-color,transform] active:translate-y-px disabled:opacity-40"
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
      onClick={() => onPick(category.id)}
      className={cn(
        "flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface px-1 py-3.5",
        "transition-[background-color,transform] active:translate-y-px active:bg-accent",
      )}
    >
      <CategoryIcon name={category.icon} className="size-5 text-primary" />
      <span className="w-full truncate px-1 text-center text-[11px] font-medium">
        {category.name}
      </span>
    </button>
  );
}
