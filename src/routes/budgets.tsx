import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { CategoryIcon } from "@/components/CategoryIcon";
import { ICON_NAMES } from "@/components/categoryIcons";
import { AiBudgetPanel } from "@/components/AiBudgetPanel";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import { useSession } from "@/hooks/useSession";
import { useRefundsRange } from "@/lib/ledger";
import {
  useAddCategory,
  useBudgets,
  useCategories,
  useExpensesSince,
  useProfile,
  useUpsertBudget,
} from "@/lib/data";
import {
  budgetTone,
  formatMoney,
  KIND_LABEL,
  monthKey,
  monthLabel,
  monthStart,
  pct,
  TONE_BAR,
  type CategoryKind,
} from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/budgets")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Budgets — SpendItWise" },
      {
        name: "description",
        content:
          "Set a monthly limit for every category, watch colour-coded progress, and add custom categories with their own icons.",
      },
      { property: "og:title", content: "Budgets — SpendItWise" },
      { property: "og:description", content: "Monthly limits per category with live progress." },
    ],
  }),
  component: () => (
    <AppShell title="Budgets">
      <Budgets />
    </AppShell>
  ),
});

function Budgets() {
  const { user, openAuthModal } = useSession();
  const { data: profile } = useProfile(user?.id);
  const {
    data: categories = [],
    isLoading: categoriesLoading,
    isError: categoriesError,
    refetch: refetchCategories,
  } = useCategories();
  const month = monthKey();
  const {
    data: budgets = [],
    isError: budgetsError,
    refetch: refetchBudgets,
  } = useBudgets(user?.id, month);
  const {
    data: expenses = [],
    isError: expensesError,
    refetch: refetchExpenses,
  } = useExpensesSince(user?.id, month);
  const { data: refunds = [] } = useRefundsRange(user?.id, month);
  const upsert = useUpsertBudget(user?.id);
  const addCategory = useAddCategory(user?.id);

  const currency = profile?.currency ?? "INR";
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newIcon, setNewIcon] = useState("Sparkles");
  const [newKind, setNewKind] = useState<CategoryKind>("discretionary");

  const spentByCategory = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of expenses) m.set(e.category_id, (m.get(e.category_id) ?? 0) + Number(e.amount));
    for (const r of refunds) {
      if (r.expense_category_id) {
        m.set(
          r.expense_category_id,
          Math.max(0, (m.get(r.expense_category_id) ?? 0) - Number(r.amount_paise) / 100),
        );
      }
    }
    return m;
  }, [expenses, refunds]);

  async function saveLimit(categoryId: string) {
    if (!user) {
      openAuthModal("Sign in to set and save your category budgets.");
      return;
    }
    if (savingId) return;
    const value = Number(drafts[categoryId]);
    if (!Number.isFinite(value) || value < 0) {
      toast.error("Enter a number of 0 or more");
      return;
    }
    setSavingId(categoryId);
    try {
      await upsert.mutateAsync({ category_id: categoryId, month, limit_amount: value });
      setDrafts((d) => {
        const next = { ...d };
        delete next[categoryId];
        return next;
      });
      toast.success("Budget saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save budget");
    } finally {
      setSavingId(null);
    }
  }

  async function createCategory() {
    if (!user) {
      openAuthModal("Sign in to create custom categories.");
      return;
    }
    const name = newName.trim();
    if (name.length < 2 || name.length > 30) {
      toast.error("Name should be 2–30 characters");
      return;
    }
    try {
      await addCategory.mutateAsync({ name, icon: newIcon, kind: newKind });
      setNewName("");
      setAdding(false);
      toast.success(`${name} added`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create category");
    }
  }

  return (
    <div>
      <PageTitle
        title="Budgets"
        subtitle={`Monthly limits for ${monthLabel(monthStart())}. Bars turn amber at 80% and red at 100%.`}
      />

      <AiBudgetPanel
        currency={currency}
        onApply={async (items) => {
          for (const item of items) {
            await upsert.mutateAsync({
              category_id: item.category_id,
              month,
              limit_amount: item.limit_amount,
            });
          }
        }}
      />

      {categoriesError || budgetsError || expensesError ? (
        <div className="mb-4">
          <QueryErrorBanner
            message="Couldn't load all budget data. Check your connection and retry."
            onRetry={() => {
              if (categoriesError) void refetchCategories();
              if (budgetsError) void refetchBudgets();
              if (expensesError) void refetchExpenses();
            }}
          />
        </div>
      ) : null}

      <div className="space-y-2.5">
        {categoriesLoading ? (
          <PanelSkeleton rows={5} />
        ) : categories.length === 0 ? (
          <div className="panel p-8 text-center text-sm text-muted-foreground">
            No categories found.
          </div>
        ) : (
          categories.map((c) => {
            const spent = spentByCategory.get(c.id) ?? 0;
            const budget = budgets.find((b) => b.category_id === c.id);
            const limit = Number(budget?.limit_amount ?? 0);
            const tone = budgetTone(spent, limit);
            const draft = drafts[c.id];

            return (
              <div key={c.id} className="panel p-4">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                    <CategoryIcon name={c.icon} className="size-[18px]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{c.name}</p>
                    <p className="label-meta text-faint">
                      {KIND_LABEL[c.kind]}
                      {c.user_id ? " · custom" : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id={`budget-limit-${c.id}`}
                      aria-label={`${c.name} monthly budget limit`}
                      inputMode="decimal"
                      value={draft ?? (limit ? String(limit) : "")}
                      placeholder="0"
                      onChange={(e) => setDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                      className="w-24 rounded-xl border border-input bg-elevated px-3 py-2 text-right font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
                    />
                    <button
                      onClick={() => saveLimit(c.id)}
                      aria-label={`Save ${c.name} budget limit`}
                      disabled={draft === undefined || savingId !== null}
                      className="rounded-xl bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-30"
                    >
                      {savingId === c.id ? "Saving..." : "Save"}
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn("liquid-fill h-full rounded-full", TONE_BAR[tone])}
                      style={{ width: `${limit > 0 ? Math.min(100, pct(spent, limit)) : 0}%` }}
                    />
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {formatMoney(spent, currency)}
                    {limit > 0 ? ` / ${formatMoney(limit, currency)}` : ""}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Custom category */}
      <div className="mt-6 rounded-2xl border border-dashed border-border bg-surface p-4">
        {!adding ? (
          <button
            onClick={() => setAdding(true)}
            className="flex w-full items-center justify-center gap-2 py-3 text-sm font-medium text-primary"
          >
            <Plus className="size-4" />
            Add a custom category
          </button>
        ) : (
          <div className="space-y-3">
            <input
              id="new-category-name"
              aria-label="New category name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={30}
              placeholder="Category name"
              className="w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />

            <div>
              <p className="label-meta mb-2 text-muted-foreground">Icon</p>
              <div className="flex flex-wrap gap-2">
                {ICON_NAMES.map((n) => (
                  <button
                    key={n}
                    onClick={() => setNewIcon(n)}
                    className={cn(
                      "grid size-10 place-items-center rounded-xl border transition-colors",
                      newIcon === n
                        ? "border-primary bg-primary/12 text-primary"
                        : "border-border bg-elevated text-muted-foreground",
                    )}
                    aria-label={n}
                  >
                    <CategoryIcon name={n} className="size-[18px]" />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="label-meta mb-2 text-muted-foreground">Type</p>
              <div className="flex flex-wrap gap-2">
                {(["essential", "discretionary", "health_risk"] as CategoryKind[]).map((k) => (
                  <button
                    key={k}
                    onClick={() => setNewKind(k)}
                    className={cn(
                      "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                      newKind === k
                        ? "border-primary bg-primary/12 text-primary"
                        : "border-border text-muted-foreground",
                    )}
                  >
                    {KIND_LABEL[k]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                onClick={createCategory}
                disabled={addCategory.isPending}
                className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                {addCategory.isPending ? "Creating..." : "Create category"}
              </button>
              <button
                onClick={() => setAdding(false)}
                className="rounded-xl border border-border px-4 py-2.5 text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
