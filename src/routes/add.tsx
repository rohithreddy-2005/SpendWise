import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  Delete,
  Landmark,
  Plus,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { CategoryIcon } from "@/components/CategoryIcon";
import { QuickAccountDialog } from "@/components/QuickAccountDialog";
import { useSession } from "@/hooks/useSession";
import { useBudgets, useCategories, useRecentExpenses } from "@/lib/data";
import {
  ACCOUNT_TYPE_LABEL,
  getPreferredAccountId,
  isAssetAccount,
  isSpendAccount,
  setPreferredAccountId,
  useAccounts,
  useIncomeSources,
  useRecordTransaction,
  useRefundsRange,
  useVoidTransaction,
  type AccountType,
} from "@/lib/ledger";
import {
  formatPaise,
  newClientRequestId,
  parseRupeesToPaise,
  shiftISODate,
  todayIST,
} from "@/lib/money";
import {
  enqueueOfflineDraft,
  isLikelyOfflineError,
  type OfflineTxDraft,
} from "@/lib/offline-queue";
import { haptic } from "@/lib/motion";
import { parseQuickAdd, suggestAmounts } from "@/lib/quickparse";
import { formatMoney, getCurrencySymbol, monthKey, netSpentByCategory, pct } from "@/lib/spendwise";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/add")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Add transaction — SpendItWise" },
      {
        name: "description",
        content:
          "Record expenses, income, and transfers quickly with exact account balance updates.",
      },
      { property: "og:title", content: "Add transaction — SpendItWise" },
      {
        property: "og:description",
        content: "Log expenses, income, and transfers in seconds.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Add">
      <QuickAdd />
    </AppShell>
  ),
});

type EntryMode = "expense" | "income" | "transfer";
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"];

function QuickAdd() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useSession();
  const { data: categories = [] } = useCategories();
  const { data: incomeSources = [] } = useIncomeSources(user?.id);
  const { data: accounts = [], isLoading: accountsLoading } = useAccounts(user?.id);
  const allActiveAccounts = useMemo(
    () => accounts.filter((a) => a.status === "active" && a.id),
    [accounts],
  );
  const assetAccounts = useMemo(
    () => allActiveAccounts.filter((a) => isAssetAccount(a)),
    [allActiveAccounts],
  );
  const spendAccounts = useMemo(
    () => allActiveAccounts.filter((a) => isSpendAccount(a)),
    [allActiveAccounts],
  );
  const { data: expenses = [] } = useRecentExpenses(user?.id);
  const { data: monthRefunds = [] } = useRefundsRange(user?.id, monthKey());
  const { data: budgets = [] } = useBudgets(user?.id);
  const recordTx = useRecordTransaction();
  const voidTx = useVoidTransaction();

  const currency = "INR";
  const [mode, setMode] = useState<EntryMode>("expense");
  const modeAccounts = useMemo(() => {
    if (mode === "income") return assetAccounts;
    if (mode === "expense") return spendAccounts;
    return allActiveAccounts;
  }, [mode, assetAccounts, spendAccounts, allActiveAccounts]);
  const activeAccounts = modeAccounts;
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [incomeSourceId, setIncomeSourceId] = useState("");
  const [raw, setRaw] = useState("");
  const [note, setNote] = useState("");
  const [quick, setQuick] = useState("");
  const [date, setDate] = useState(() => todayIST());
  const [showDate, setShowDate] = useState(false);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [clientRequestId, setClientRequestId] = useState(() => newClientRequestId());

  const [acctDialogOpen, setAcctDialogOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [presetType, setPresetType] = useState<AccountType>("savings_bank");

  const minDate = useMemo(() => shiftISODate(todayIST(), -365), []);
  const maxDate = useMemo(() => shiftISODate(todayIST(), 1), []);
  const twoDaysAgo = useMemo(() => shiftISODate(todayIST(), -2), []);
  const isDateValid = date >= minDate && date <= maxDate;
  const isOlderThanTwoDays = isDateValid && date < twoDaysAgo;

  useEffect(() => {
    if (modeAccounts.length === 0) {
      setAccountId("");
      return;
    }
    setAccountId((prev) => {
      if (prev && modeAccounts.some((a) => a.id === prev)) return prev;
      const pref = getPreferredAccountId(user?.id);
      if (pref && modeAccounts.some((a) => a.id === pref)) return pref;
      return modeAccounts[0]!.id!;
    });
    setToAccountId((prev) => {
      if (prev && allActiveAccounts.some((a) => a.id === prev)) return prev;
      return allActiveAccounts[1]?.id ?? "";
    });
  }, [modeAccounts, allActiveAccounts, user?.id]);

  useEffect(() => {
    if (!incomeSourceId && incomeSources.length > 0) {
      setIncomeSourceId(incomeSources[0]!.id);
    }
  }, [incomeSources, incomeSourceId]);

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

  const amountChips = useMemo(() => {
    if (!categoryId) return [];
    return suggestAmounts(
      expenses.filter((e) => e.category_id === categoryId).map((e) => Number(e.amount)),
    );
  }, [expenses, categoryId]);

  const selected = categories.find((c) => c.id === categoryId) ?? null;
  const parsed = useMemo(() => parseQuickAdd(quick, categories), [quick, categories]);
  const parsedCategory = categories.find((c) => c.id === parsed.categoryId) ?? null;
  const numericAmount = Number(raw || "0");

  function openNewAccount(name: string, type: AccountType) {
    if (!user) {
      openAuthModal("Sign in to create your first account.");
      return;
    }
    setPresetName(name);
    setPresetType(type);
    setAcctDialogOpen(true);
  }

  function press(key: string) {
    haptic(8);
    if (key === "del") {
      setRaw((v) => v.slice(0, -1));
      return;
    }
    if (key === "." && raw.includes(".")) return;
    if (raw.includes(".") && raw.split(".")[1]!.length >= 2) return;
    if (raw.replace(".", "").length >= 10) return;
    setRaw((v) => (v === "0" && key !== "." ? key : v + key));
  }

  function checkBudget(catId: string, addedRupees: number) {
    const thisMonth = monthKey();
    const budget = budgets.find((b) => b.category_id === catId && b.month === thisMonth);
    if (!budget) return;
    const netByCat = netSpentByCategory(
      expenses.filter((e) => e.spent_on >= thisMonth),
      monthRefunds,
    );
    const spent = (netByCat.get(catId) ?? 0) + addedRupees;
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

  function queueDraftAndFinish(draft: OfflineTxDraft, summaryLabel: string) {
    enqueueOfflineDraft(draft);
    setClientRequestId(newClientRequestId());
    haptic([10, 30, 14]);
    setConfirmed(true);
    toast.info(`Saved offline · ${summaryLabel}`, {
      description: "Queued safely on this device. Will sync automatically when back online.",
      duration: 5000,
    });
    window.setTimeout(() => navigate({ to: "/" }), 420);
  }

  async function logExpense(input: {
    amountStr: string;
    category_id: string;
    note: string | null;
    spent_on: string;
  }) {
    if (!user) {
      openAuthModal("Sign in to start logging your expenses");
      return;
    }
    if (recordTx.isPending) return;
    setFormError(null);

    if (!accountId) {
      setFormError("Create or pick an account first so your balance stays accurate.");
      return;
    }

    let amountPaise: number;
    try {
      amountPaise = parseRupeesToPaise(input.amountStr);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Enter a valid amount");
      return;
    }

    const category = categories.find((c) => c.id === input.category_id);
    const title = (input.note?.trim() || category?.name || "Expense").slice(0, 120);
    const draft: OfflineTxDraft = {
      clientRequestId,
      userId: user.id,
      txType: "expense",
      amountPaise,
      occurredOn: input.spent_on,
      title,
      accountId,
      expenseCategoryId: input.category_id,
      note: input.note,
      createdAt: new Date().toISOString(),
    };

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setPreferredAccountId(user.id, accountId);
      queueDraftAndFinish(draft, `${formatPaise(amountPaise)} · ${category?.name ?? "Expense"}`);
      return;
    }

    try {
      setPreferredAccountId(user.id, accountId);
      const txId = await recordTx.mutateAsync({
        txType: "expense",
        amountPaise,
        occurredOn: input.spent_on,
        title,
        accountId,
        expenseCategoryId: input.category_id,
        note: input.note,
        clientRequestId,
      });
      setClientRequestId(newClientRequestId());
      haptic([10, 30, 14]);
      setConfirmed(true);

      toast.success(`${formatPaise(amountPaise)} · ${category?.name ?? "Expense"}`, {
        description: "Saved. Tap undo within a few seconds to reverse it.",
        duration: 6000,
        action: {
          label: "Undo",
          onClick: () => {
            voidTx.mutate(
              { txId, reason: "Undone right after logging" },
              {
                onSuccess: () => toast("Expense voided"),
                onError: (err) =>
                  toast.error(err instanceof Error ? err.message : "Could not undo expense"),
              },
            );
          },
        },
      });

      checkBudget(input.category_id, amountPaise / 100);
      window.setTimeout(() => navigate({ to: "/" }), 420);
    } catch (err) {
      if (isLikelyOfflineError(err)) {
        queueDraftAndFinish(draft, `${formatPaise(amountPaise)} · ${category?.name ?? "Expense"}`);
        return;
      }
      const msg = err instanceof Error ? err.message : "Could not save that expense";
      setFormError(msg);
      toast.error(msg);
    }
  }

  async function logIncome(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      openAuthModal("Sign in to record income.");
      return;
    }
    if (recordTx.isPending) return;
    setFormError(null);
    if (!accountId) {
      setFormError("Create or pick a destination account first.");
      return;
    }
    if (!incomeSourceId) {
      setFormError("Pick an income source.");
      return;
    }

    let amountPaise: number;
    try {
      amountPaise = parseRupeesToPaise(raw);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Enter a valid amount");
      return;
    }

    const src = incomeSources.find((s) => s.id === incomeSourceId);
    const title = (note.trim() || src?.name || "Income").slice(0, 120);
    const cleanNote = note.trim() || null;
    const draft: OfflineTxDraft = {
      clientRequestId,
      userId: user.id,
      txType: "income",
      amountPaise,
      occurredOn: date,
      title,
      accountId,
      incomeSourceId,
      note: cleanNote,
      createdAt: new Date().toISOString(),
    };

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setPreferredAccountId(user.id, accountId);
      queueDraftAndFinish(draft, `${formatPaise(amountPaise)} income`);
      return;
    }

    try {
      setPreferredAccountId(user.id, accountId);
      const txId = await recordTx.mutateAsync({
        txType: "income",
        amountPaise,
        occurredOn: date,
        title,
        accountId,
        incomeSourceId,
        note: cleanNote,
        clientRequestId,
      });
      setClientRequestId(newClientRequestId());
      haptic([10, 30, 14]);
      setConfirmed(true);
      toast.success(`Income logged: ${formatPaise(amountPaise)}`, {
        action: {
          label: "Undo",
          onClick: () => {
            voidTx.mutate(
              { txId, reason: "Undone right after logging" },
              {
                onSuccess: () => toast("Income voided"),
                onError: (err) =>
                  toast.error(err instanceof Error ? err.message : "Could not undo"),
              },
            );
          },
        },
      });
      window.setTimeout(() => navigate({ to: "/" }), 420);
    } catch (err) {
      if (isLikelyOfflineError(err)) {
        queueDraftAndFinish(draft, `${formatPaise(amountPaise)} income`);
        return;
      }
      const msg = err instanceof Error ? err.message : "Could not save income";
      setFormError(msg);
      toast.error(msg);
    }
  }

  async function logTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      openAuthModal("Sign in to transfer money between accounts.");
      return;
    }
    if (recordTx.isPending) return;
    setFormError(null);
    if (!accountId || !toAccountId) {
      setFormError("Pick both source and destination accounts.");
      return;
    }
    if (accountId === toAccountId) {
      setFormError("Source and destination accounts must be different.");
      return;
    }

    let amountPaise: number;
    try {
      amountPaise = parseRupeesToPaise(raw);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Enter a valid amount");
      return;
    }

    const fromName = activeAccounts.find((a) => a.id === accountId)?.name ?? "Account";
    const toName = activeAccounts.find((a) => a.id === toAccountId)?.name ?? "Account";
    const title = (note.trim() || `${fromName} to ${toName}`).slice(0, 120);
    const cleanNote = note.trim() || null;
    const draft: OfflineTxDraft = {
      clientRequestId,
      userId: user.id,
      txType: "transfer",
      amountPaise,
      occurredOn: date,
      title,
      accountId,
      toAccountId,
      note: cleanNote,
      createdAt: new Date().toISOString(),
    };

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setPreferredAccountId(user.id, accountId);
      queueDraftAndFinish(draft, `${formatPaise(amountPaise)} transfer`);
      return;
    }

    try {
      setPreferredAccountId(user.id, accountId);
      const txId = await recordTx.mutateAsync({
        txType: "transfer",
        amountPaise,
        occurredOn: date,
        title,
        accountId,
        toAccountId,
        note: cleanNote,
        clientRequestId,
      });
      setClientRequestId(newClientRequestId());
      haptic([10, 30, 14]);
      setConfirmed(true);
      toast.success(`Transferred ${formatPaise(amountPaise)}`, {
        description: `${fromName} → ${toName} (not counted as income or expense).`,
        action: {
          label: "Undo",
          onClick: () => {
            voidTx.mutate(
              { txId, reason: "Undone right after logging" },
              {
                onSuccess: () => toast("Transfer voided"),
                onError: (err) =>
                  toast.error(err instanceof Error ? err.message : "Could not undo"),
              },
            );
          },
        },
      });
      window.setTimeout(() => navigate({ to: "/" }), 420);
    } catch (err) {
      if (isLikelyOfflineError(err)) {
        queueDraftAndFinish(draft, `${formatPaise(amountPaise)} transfer`);
        return;
      }
      const msg = err instanceof Error ? err.message : "Could not save transfer";
      setFormError(msg);
      toast.error(msg);
    }
  }

  if (confirmed) {
    return (
      <div className="mx-auto grid min-h-[50vh] max-w-md place-items-center">
        <div className="check-pop pastel-mint grid size-20 place-items-center rounded-full">
          <Check className="size-9" strokeWidth={2.2} />
        </div>
      </div>
    );
  }

  const needsFirstAccount = Boolean(user && !accountsLoading && activeAccounts.length === 0);

  return (
    <div className="mx-auto max-w-lg space-y-4 pb-6">
      {/* Segmented mode switcher */}
      <div className="grid grid-cols-3 gap-1 rounded-full bg-muted p-1">
        {(
          [
            { key: "expense", label: "Expense", icon: ArrowUpRight },
            { key: "income", label: "Income", icon: ArrowDownLeft },
            { key: "transfer", label: "Transfer", icon: ArrowLeftRight },
          ] as const
        ).map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => {
              setMode(m.key);
              setFormError(null);
              setClientRequestId(newClientRequestId());
            }}
            className={cn(
              "press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-medium transition-colors",
              mode === m.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <m.icon className="size-4 shrink-0" />
            <span>{m.label}</span>
          </button>
        ))}
      </div>

      {/* Inline first-account prompt */}
      {needsFirstAccount ? (
        <div className="pastel-blue space-y-3 rounded-[20px] p-5">
          <div className="flex items-start gap-3">
            <span className="white-icon-tile grid size-10 shrink-0 place-items-center rounded-xl">
              <Landmark className="size-5" />
            </span>
            <div>
              <p className="text-[15px] font-semibold">Create your first account</p>
              <p className="pastel-sub mt-0.5 text-[13px] leading-snug">
                Pick where your money lives so balances stay exact. Opening balances never count as
                income.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openNewAccount("Cash", "cash")}
              className="press min-h-11 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              + Add Cash
            </button>
            <button
              type="button"
              onClick={() => openNewAccount("Primary Bank", "savings_bank")}
              className="press min-h-11 rounded-full bg-surface px-4 text-sm font-medium text-foreground"
            >
              + Add Bank account
            </button>
            <button
              type="button"
              onClick={() => openNewAccount("", "digital_wallet")}
              className="press min-h-11 rounded-full bg-surface px-4 text-sm font-medium text-foreground"
            >
              + Custom
            </button>
          </div>
        </div>
      ) : null}

      {formError ? (
        <div role="alert" className="pastel-peach rounded-2xl px-4 py-3 text-[13px] font-medium">
          {formError}
        </div>
      ) : null}

      {/* Account pill strip */}
      {activeAccounts.length > 0 && mode !== "transfer" ? (
        <div>
          <div className="mb-2 flex items-center justify-between px-0.5">
            <span className="text-[13px] font-medium text-muted-foreground">
              {mode === "income" ? "To account" : "Paid from"}
            </span>
            <button
              type="button"
              onClick={() => openNewAccount("", "savings_bank")}
              className="inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-foreground hover:bg-muted"
            >
              <Plus className="size-3.5" />
              New
            </button>
          </div>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {activeAccounts.map((a) => {
              const bal = Number(a.current_balance_paise ?? 0);
              const isSelected = accountId === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setAccountId(a.id!);
                    setPreferredAccountId(user?.id, a.id!);
                  }}
                  className={cn(
                    "press flex min-h-12 shrink-0 flex-col justify-center rounded-2xl px-4 py-2 text-left transition-colors",
                    isSelected
                      ? "bg-primary text-primary-foreground"
                      : "border border-border bg-surface text-foreground hover:bg-muted",
                  )}
                >
                  <span className="text-sm font-medium leading-tight">{a.name}</span>
                  <span
                    className={cn(
                      "mt-0.5 text-[12px] tabular leading-tight",
                      isSelected ? "opacity-80" : "text-muted-foreground",
                    )}
                  >
                    {a.account_type === "credit_card"
                      ? `${bal < 0 ? `${formatPaise(-bal)} owed` : bal > 0 ? `${formatPaise(bal)} credit` : "₹0 owed"} · Card`
                      : `${formatPaise(bal)} · ${ACCOUNT_TYPE_LABEL[(a.account_type as AccountType) ?? "custom"]}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* INCOME MODE */}
      {mode === "income" ? (
        <form onSubmit={logIncome} className="space-y-4">
          <div className="pastel-mint rounded-[22px] p-5">
            <label htmlFor="inc-amount" className="pastel-sub block text-[13px] font-medium">
              Income amount
            </label>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-semibold opacity-75">
                {getCurrencySymbol(currency)}
              </span>
              <input
                id="inc-amount"
                type="text"
                inputMode="decimal"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                placeholder="0"
                required
                className="figure-xl w-full min-w-0 bg-transparent text-[38px] leading-none outline-none placeholder:opacity-35"
              />
            </div>
          </div>

          <div className="panel space-y-4 p-5">
            <div>
              <label
                htmlFor="inc-source"
                className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
              >
                Income source
              </label>
              <select
                id="inc-source"
                value={incomeSourceId}
                onChange={(e) => setIncomeSourceId(e.target.value)}
                required
                className="min-h-12 w-full rounded-xl border border-input bg-elevated px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              >
                {incomeSources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="inc-date"
                className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
              >
                Date (IST)
              </label>
              <input
                id="inc-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="min-h-12 w-full rounded-xl border border-input bg-elevated px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label
                htmlFor="inc-note"
                className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
              >
                Description / note (optional)
              </label>
              <input
                id="inc-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Monthly salary"
                maxLength={140}
                className="min-h-12 w-full rounded-xl border border-input bg-elevated px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={recordTx.isPending || needsFirstAccount}
            className="press-deep min-h-[52px] w-full rounded-full bg-primary text-[15px] font-semibold text-primary-foreground disabled:opacity-40"
          >
            {recordTx.isPending ? "Saving..." : "Save income"}
          </button>
        </form>
      ) : null}

      {/* TRANSFER MODE */}
      {mode === "transfer" ? (
        <form onSubmit={logTransfer} className="space-y-4">
          <div className="pastel-blue rounded-[22px] p-5">
            <label htmlFor="xfer-amount" className="pastel-sub block text-[13px] font-medium">
              Transfer amount
            </label>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-semibold opacity-75">
                {getCurrencySymbol(currency)}
              </span>
              <input
                id="xfer-amount"
                type="text"
                inputMode="decimal"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                placeholder="0"
                required
                className="figure-xl w-full min-w-0 bg-transparent text-[38px] leading-none outline-none placeholder:opacity-35"
              />
            </div>
            <p className="pastel-sub mt-2 text-[12px]">
              Moves money between accounts without counting as income or expense.
            </p>
          </div>

          {activeAccounts.length < 2 ? (
            <div className="panel p-4 text-[13px] text-muted-foreground">
              You need at least 2 active accounts to record a transfer.{" "}
              <button
                type="button"
                onClick={() => openNewAccount("", "cash")}
                className="font-medium text-foreground underline underline-offset-4"
              >
                Add another account
              </button>
            </div>
          ) : null}

          <div className="panel space-y-4 p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="xfer-from"
                  className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
                >
                  From account
                </label>
                <select
                  id="xfer-from"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  required
                  className="min-h-12 w-full rounded-xl border border-input bg-elevated px-3 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                >
                  <option value="">Select…</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id!}>
                      {a.name} ({formatPaise(Number(a.current_balance_paise ?? 0))})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="xfer-to"
                  className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
                >
                  To account
                </label>
                <select
                  id="xfer-to"
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  required
                  className="min-h-12 w-full rounded-xl border border-input bg-elevated px-3 text-sm outline-none focus:ring-2 focus:ring-ring/40"
                >
                  <option value="">Select…</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id!}>
                      {a.name} ({formatPaise(Number(a.current_balance_paise ?? 0))})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label
                htmlFor="xfer-date"
                className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
              >
                Date (IST)
              </label>
              <input
                id="xfer-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="min-h-12 w-full rounded-xl border border-input bg-elevated px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label
                htmlFor="xfer-note"
                className="mb-1.5 block text-[13px] font-medium text-muted-foreground"
              >
                Note (optional)
              </label>
              <input
                id="xfer-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. ATM withdrawal"
                maxLength={140}
                className="min-h-12 w-full rounded-xl border border-input bg-elevated px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={recordTx.isPending || activeAccounts.length < 2}
            className="press-deep min-h-[52px] w-full rounded-full bg-primary text-[15px] font-semibold text-primary-foreground disabled:opacity-40"
          >
            {recordTx.isPending ? "Saving..." : "Save transfer"}
          </button>
        </form>
      ) : null}

      {/* EXPENSE MODE */}
      {mode === "expense" ? (
        <>
          {selected ? (
            <button
              type="button"
              onClick={() => setCategoryId(null)}
              className="press inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              <ChevronLeft className="size-4" />
              Change category
            </button>
          ) : null}

          {!selected ? (
            <div className="rise-in space-y-4">
              <div className="px-0.5">
                <h1 className="text-[22px] font-bold tracking-tight">What did you spend on?</h1>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  Tap a category or type a quick note with an amount.
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!parsed.amount || !parsed.categoryId) return;
                  void logExpense({
                    amountStr: String(parsed.amount),
                    category_id: parsed.categoryId,
                    note: parsed.note,
                    spent_on: todayIST(),
                  });
                }}
              >
                <input
                  value={quick}
                  onChange={(e) => setQuick(e.target.value)}
                  placeholder='Quick entry: "lunch 180" or "groceries 1800"'
                  aria-label="Quick add by typing"
                  className="min-h-12 w-full rounded-2xl border border-input bg-elevated px-4 text-sm outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/35"
                />
                {quick.trim() ? (
                  <button
                    type="submit"
                    disabled={!parsed.amount || !parsed.categoryId || recordTx.isPending}
                    className="press mt-2 min-h-12 w-full rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-40"
                  >
                    {parsed.amount && parsedCategory
                      ? `Log ${formatMoney(parsed.amount, currency)} to ${parsedCategory.name}`
                      : "Add an amount and a category word"}
                  </button>
                ) : null}
              </form>

              {last ? (
                <button
                  type="button"
                  onClick={() =>
                    void logExpense({
                      amountStr: String(last.amount),
                      category_id: last.category_id,
                      note: last.note ?? null,
                      spent_on: todayIST(),
                    })
                  }
                  disabled={recordTx.isPending}
                  className="pastel-cream press-deep flex min-h-16 w-full items-center gap-3 rounded-[18px] px-4 py-3 text-left"
                >
                  <span className="white-icon-tile grid size-10 shrink-0 place-items-center rounded-xl">
                    <RotateCcw className="size-4" strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Repeat last expense</span>
                    <span className="pastel-sub block truncate text-[12px] tabular">
                      {last.categories?.name ?? "Expense"} ·{" "}
                      {formatMoney(Number(last.amount), currency)}
                    </span>
                  </span>
                  <Sparkles className="size-4 shrink-0 opacity-70" />
                </button>
              ) : null}

              {timeChips.length > 0 ? (
                <div>
                  <p className="mb-2 text-[13px] font-medium text-muted-foreground">
                    Likely right now
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {timeChips.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          haptic();
                          setCategoryId(c.id);
                        }}
                        className="press inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-surface px-4 text-[13px] font-medium hover:bg-muted"
                      >
                        <CategoryIcon name={c.icon} className="size-4 text-foreground" />
                        {c.name}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {ordered.pinned.length > 0 ? (
                <div>
                  <p className="mb-2 text-[13px] font-medium text-muted-foreground">Recent</p>
                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                    {ordered.pinned.map((c) => (
                      <CategoryTile key={c.id} category={c} onPick={setCategoryId} />
                    ))}
                  </div>
                </div>
              ) : null}

              <div>
                <p className="mb-2 text-[13px] font-medium text-muted-foreground">All categories</p>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {ordered.rest.map((c) => (
                    <CategoryTile key={c.id} category={c} onPick={setCategoryId} />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="expand-in space-y-4">
              {/* Prominent pastel-blue amount hero */}
              <div className="pastel-blue rounded-[22px] p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="white-icon-tile grid size-10 place-items-center rounded-xl">
                      <CategoryIcon name={selected.icon} className="size-5" />
                    </span>
                    <div>
                      <span className="block text-[15px] font-semibold leading-tight">
                        {selected.name}
                      </span>
                      <span className="pastel-sub text-[12px]">Expense amount</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDate((v) => !v)}
                    className="press inline-flex min-h-10 items-center rounded-full bg-surface px-3.5 text-[12px] font-medium text-foreground"
                  >
                    {date === todayIST() ? "Today" : date}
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
                      className="min-h-11 w-full rounded-xl border border-input bg-surface px-3.5 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/35"
                    />
                    {!isDateValid ? (
                      <p className="mt-1 text-[12px] font-medium text-bad">
                        Date must be within the last year.
                      </p>
                    ) : isOlderThanTwoDays ? (
                      <p className="pastel-sub mt-1 text-[12px]">
                        Expenses older than 2 days won&apos;t count toward points or streaks.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <div className="mt-5 flex items-baseline justify-center overflow-hidden">
                  <span className="text-2xl font-semibold opacity-75">
                    {getCurrencySymbol(currency)}
                  </span>
                  <span className="figure-xl ml-1 truncate text-[clamp(36px,11vw,52px)] leading-none">
                    {raw || "0"}
                  </span>
                </div>

                {amountChips.length > 0 ? (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {amountChips.map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => {
                          haptic();
                          setRaw(String(a));
                        }}
                        className="press min-h-10 rounded-full bg-surface px-3.5 text-[13px] font-medium text-foreground tabular"
                      >
                        {formatMoney(a, currency)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Note & optional details */}
              <div className="space-y-2">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={140}
                  placeholder="Add a note (optional)"
                  className="min-h-12 w-full rounded-2xl border border-input bg-elevated px-4 text-sm outline-none placeholder:text-faint focus:ring-2 focus:ring-ring/35"
                />
                <button
                  type="button"
                  onClick={() => setShowMoreDetails((v) => !v)}
                  className="inline-flex min-h-9 items-center gap-1 px-1 text-[13px] font-medium text-muted-foreground hover:text-foreground"
                >
                  <ChevronDown
                    className={cn("size-4 transition-transform", showMoreDetails && "rotate-180")}
                  />
                  {showMoreDetails ? "Hide details" : "More details (date)"}
                </button>
                {showMoreDetails && !showDate ? (
                  <input
                    type="date"
                    value={date}
                    min={minDate}
                    max={maxDate}
                    onChange={(e) => setDate(e.target.value)}
                    className="min-h-12 w-full rounded-2xl border border-input bg-elevated px-4 text-sm outline-none focus:ring-2 focus:ring-ring/35"
                  />
                ) : null}
              </div>

              {/* Tactile keypad */}
              <div className="grid grid-cols-3 gap-2">
                {KEYS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => press(k)}
                    aria-label={k === "del" ? "Delete digit" : undefined}
                    className="press-deep grid h-14 place-items-center rounded-2xl bg-elevated text-xl font-semibold tabular hover:bg-accent"
                  >
                    {k === "del" ? <Delete className="size-5" strokeWidth={1.9} /> : k}
                  </button>
                ))}
              </div>

              <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] pt-1 lg:static">
                <button
                  type="button"
                  onClick={() =>
                    void logExpense({
                      amountStr: raw,
                      category_id: selected.id,
                      note: note.trim() ? note.trim().slice(0, 140) : null,
                      spent_on: date,
                    })
                  }
                  disabled={numericAmount <= 0 || !isDateValid || recordTx.isPending}
                  className="press-deep min-h-[52px] w-full rounded-full bg-primary text-[15px] font-semibold text-primary-foreground disabled:opacity-40"
                >
                  {recordTx.isPending ? "Saving..." : "Save expense"}
                </button>
              </div>
            </div>
          )}
        </>
      ) : null}

      <QuickAccountDialog
        open={acctDialogOpen}
        onOpenChange={setAcctDialogOpen}
        userId={user?.id}
        presetName={presetName}
        presetType={presetType}
        onSaved={(newId) => {
          setAccountId(newId);
          setPreferredAccountId(user?.id, newId);
        }}
      />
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
      type="button"
      onClick={() => {
        haptic();
        onPick(category.id);
      }}
      className="press-deep flex min-h-[82px] flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-surface px-1.5 py-3 hover:bg-muted"
    >
      <span className="dark-icon-tile grid size-9 place-items-center rounded-xl">
        <CategoryIcon name={category.icon} className="size-4" />
      </span>
      <span className="w-full truncate px-0.5 text-center text-[12px] font-medium">
        {category.name}
      </span>
    </button>
  );
}
