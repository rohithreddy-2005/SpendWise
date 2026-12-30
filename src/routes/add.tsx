import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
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
  useVoidTransaction,
  type AccountType,
} from "@/lib/ledger";
import { formatPaise, newClientRequestId, parseRupeesToPaise, todayIST } from "@/lib/money";
import {
  enqueueOfflineDraft,
  isLikelyOfflineError,
  type OfflineTxDraft,
} from "@/lib/offline-queue";
import { haptic } from "@/lib/motion";
import { parseQuickAdd, suggestAmounts } from "@/lib/quickparse";
import { addDays, formatMoney, getCurrencySymbol, monthKey, pct, toISODate } from "@/lib/spendwise";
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
  const [confirmed, setConfirmed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [clientRequestId, setClientRequestId] = useState(() => newClientRequestId());

  const [acctDialogOpen, setAcctDialogOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [presetType, setPresetType] = useState<AccountType>("savings_bank");

  const minDate = useMemo(() => toISODate(addDays(new Date(), -365)), []);
  const maxDate = useMemo(() => toISODate(addDays(new Date(), 1)), []);
  const twoDaysAgo = useMemo(() => toISODate(addDays(new Date(), -2)), []);
  const isDateValid = date >= minDate && date <= maxDate;
  const isOlderThanTwoDays = isDateValid && date < twoDaysAgo;

  // Initialize preferred account cleanly without overriding explicit selection.
  // Never picks a credit card or liability account when logging ordinary cash income!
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
    const budget = budgets.find((b) => b.category_id === catId && b.month === monthKey());
    if (!budget) return;
    const spent =
      expenses
        .filter((e) => e.category_id === catId && e.spent_on >= monthKey())
        .reduce((s, e) => s + Number(e.amount), 0) + addedRupees;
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
        <div className="check-pop grid size-20 place-items-center rounded-full bg-good/15 text-good shadow-lift">
          <Check className="size-9" strokeWidth={2} />
        </div>
      </div>
    );
  }

  const needsFirstAccount = Boolean(user && !accountsLoading && activeAccounts.length === 0);

  return (
    <div className="mx-auto max-w-md space-y-4">
      {/* Mode switcher */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-border bg-surface p-1">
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
              "press inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-medium transition-colors",
              mode === m.key
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <m.icon className="size-3.5" />
            {m.label}
          </button>
        ))}
      </div>

      {/* Inline first-account creation prompt (never auto-creates behind user's back) */}
      {needsFirstAccount ? (
        <div className="panel space-y-3 border-primary/30 bg-primary/5 p-4">
          <div className="flex items-start gap-2.5">
            <Landmark className="mt-0.5 size-5 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-semibold">Create your first account</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Pick where your money lives so balances stay exact. You can enter ₹0 or your real
                starting balance — opening balances never count as income.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openNewAccount("Cash", "cash")}
              className="press rounded-xl bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground"
            >
              + Add Cash
            </button>
            <button
              type="button"
              onClick={() => openNewAccount("Primary Bank", "savings_bank")}
              className="press rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-medium hover:bg-muted"
            >
              + Add Bank account
            </button>
            <button
              type="button"
              onClick={() => openNewAccount("", "digital_wallet")}
              className="press rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-medium hover:bg-muted"
            >
              + Custom
            </button>
          </div>
        </div>
      ) : null}

      {formError ? (
        <div
          role="alert"
          className="rounded-xl border border-bad/40 bg-bad/5 px-3.5 py-2.5 text-xs text-bad"
        >
          {formError}
        </div>
      ) : null}

      {/* Compact account pill strip for Expense & Income */}
      {activeAccounts.length > 0 && mode !== "transfer" ? (
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="label-meta text-muted-foreground">
              {mode === "income" ? "To account" : "Paid from"}
            </span>
            <button
              type="button"
              onClick={() => openNewAccount("", "savings_bank")}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
            >
              <Plus className="size-3" />
              New
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {activeAccounts.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  setAccountId(a.id!);
                  setPreferredAccountId(user?.id, a.id!);
                }}
                className={cn(
                  "press shrink-0 rounded-xl border px-3 py-2 text-left text-xs transition-colors",
                  accountId === a.id
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="block">{a.name}</span>
                <span className="font-mono text-[10px] opacity-80">
                  {a.account_type === "credit_card"
                    ? `${Number(a.current_balance_paise ?? 0) < 0 ? `${formatPaise(-Number(a.current_balance_paise ?? 0))} owed` : Number(a.current_balance_paise ?? 0) > 0 ? `${formatPaise(Number(a.current_balance_paise ?? 0))} credit` : "₹0 owed"} · Credit card`
                    : `${formatPaise(Number(a.current_balance_paise ?? 0))} · ${ACCOUNT_TYPE_LABEL[(a.account_type as AccountType) ?? "custom"]}`}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* INCOME FORM */}
      {mode === "income" ? (
        <form onSubmit={logIncome} className="panel space-y-4 p-5">
          <h1 className="font-display text-xl font-normal">Record income</h1>
          <div>
            <label htmlFor="inc-amount" className="label-meta mb-1 block text-muted-foreground">
              Amount (₹)
            </label>
            <input
              id="inc-amount"
              type="text"
              inputMode="decimal"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder="e.g. 30000"
              required
              className="w-full rounded-2xl border border-input bg-elevated px-4 py-3 font-mono text-2xl outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
          <div>
            <label htmlFor="inc-source" className="label-meta mb-1 block text-muted-foreground">
              Income source
            </label>
            <select
              id="inc-source"
              value={incomeSourceId}
              onChange={(e) => setIncomeSourceId(e.target.value)}
              required
              className="w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            >
              {incomeSources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="inc-date" className="label-meta mb-1 block text-muted-foreground">
              Date (IST)
            </label>
            <input
              id="inc-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
          <div>
            <label htmlFor="inc-note" className="label-meta mb-1 block text-muted-foreground">
              Description / note (optional)
            </label>
            <input
              id="inc-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. December salary"
              maxLength={140}
              className="w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
          <button
            type="submit"
            disabled={recordTx.isPending || needsFirstAccount}
            className="press-deep w-full rounded-2xl bg-primary py-4 text-sm font-medium text-primary-foreground disabled:opacity-40"
          >
            {recordTx.isPending ? "Saving..." : "Save income"}
          </button>
        </form>
      ) : null}

      {/* TRANSFER FORM */}
      {mode === "transfer" ? (
        <form onSubmit={logTransfer} className="panel space-y-4 p-5">
          <div>
            <h1 className="font-display text-xl font-normal">Transfer money</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Moves money between your accounts without counting as income or expense.
            </p>
          </div>
          {activeAccounts.length < 2 ? (
            <div className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
              You need at least 2 active accounts to record a transfer.{" "}
              <button
                type="button"
                onClick={() => openNewAccount("", "cash")}
                className="font-medium text-primary underline"
              >
                Add another account
              </button>
            </div>
          ) : null}
          <div>
            <label htmlFor="xfer-amount" className="label-meta mb-1 block text-muted-foreground">
              Amount (₹)
            </label>
            <input
              id="xfer-amount"
              type="text"
              inputMode="decimal"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder="e.g. 2000"
              required
              className="w-full rounded-2xl border border-input bg-elevated px-4 py-3 font-mono text-2xl outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="xfer-from" className="label-meta mb-1 block text-muted-foreground">
                From account
              </label>
              <select
                id="xfer-from"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-elevated px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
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
              <label htmlFor="xfer-to" className="label-meta mb-1 block text-muted-foreground">
                To account
              </label>
              <select
                id="xfer-to"
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-elevated px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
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
            <label htmlFor="xfer-date" className="label-meta mb-1 block text-muted-foreground">
              Date (IST)
            </label>
            <input
              id="xfer-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
          <div>
            <label htmlFor="xfer-note" className="label-meta mb-1 block text-muted-foreground">
              Note (optional)
            </label>
            <input
              id="xfer-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. ATM withdrawal"
              maxLength={140}
              className="w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
          <button
            type="submit"
            disabled={recordTx.isPending || activeAccounts.length < 2}
            className="press-deep w-full rounded-2xl bg-primary py-4 text-sm font-medium text-primary-foreground disabled:opacity-40"
          >
            {recordTx.isPending ? "Saving..." : "Save transfer"}
          </button>
        </form>
      ) : null}

      {/* EXPENSE MODE (preserves rapid category + quick-text + keypad UX) */}
      {mode === "expense" ? (
        <>
          {selected ? (
            <button
              type="button"
              onClick={() => setCategoryId(null)}
              className="press inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground"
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
                  className="press-deep mt-4 flex w-full items-center gap-3 rounded-2xl border border-gold/30 bg-surface px-4 py-3.5 text-left"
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
                    disabled={!parsed.amount || !parsed.categoryId || recordTx.isPending}
                    className="press mt-2 min-h-11 w-full rounded-2xl bg-primary py-3 text-sm font-medium text-primary-foreground shadow-jar disabled:opacity-40"
                  >
                    {parsed.amount && parsedCategory
                      ? `Log ${formatMoney(parsed.amount, currency)} to ${parsedCategory.name}`
                      : "Add an amount and a category word"}
                  </button>
                ) : null}
              </form>

              {timeChips.length > 0 ? (
                <>
                  <p className="label-meta mt-6 text-muted-foreground">Likely right now</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {timeChips.map((c) => (
                      <button
                        key={c.id}
                        type="button"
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
                  type="button"
                  onClick={() => setShowDate((v) => !v)}
                  className="press min-h-11 font-mono text-[11px] text-muted-foreground underline-offset-4 hover:underline"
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
                    className="min-h-11 w-full rounded-xl border border-input bg-elevated px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/35"
                  />
                  {!isDateValid ? (
                    <p className="mt-1 text-xs text-bad">Date must be within the last year.</p>
                  ) : isOlderThanTwoDays ? (
                    <p className="mt-1 text-xs text-amber-500/90 dark:text-amber-400">
                      Expenses older than 2 days won&apos;t count toward points or streaks.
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
                      type="button"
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
                    type="button"
                    onClick={() => press(k)}
                    aria-label={k === "del" ? "Delete digit" : undefined}
                    className="press-deep grid h-14 place-items-center rounded-2xl bg-elevated font-mono text-xl active:bg-accent"
                  >
                    {k === "del" ? <Delete className="size-5" strokeWidth={1.75} /> : k}
                  </button>
                ))}
              </div>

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
                className="press-deep mt-3 w-full rounded-2xl bg-primary py-4 text-sm font-medium text-primary-foreground disabled:opacity-40"
              >
                {recordTx.isPending ? "Saving..." : "Save expense"}
              </button>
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
