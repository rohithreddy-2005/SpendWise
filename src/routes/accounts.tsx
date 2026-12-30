import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Archive,
  ArrowRight,
  Banknote,
  Building2,
  CreditCard,
  HandCoins,
  Landmark,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Smartphone,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { QuickAccountDialog } from "@/components/QuickAccountDialog";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSession } from "@/hooks/useSession";
import { useCompleteNetWorth } from "@/lib/investments";
import {
  ACCOUNT_TYPE_LABEL,
  useAccounts,
  useNetWorthSummary,
  useReconcileAccount,
  useSetAccountStatus,
  type AccountBalanceRow,
  type AccountType,
} from "@/lib/ledger";
import {
  formatPaise,
  newClientRequestId,
  paiseToInputString,
  parseRupeesToPaise,
  sumPaise,
  todayIST,
} from "@/lib/money";
import { useUserPreferences, DEFAULT_USER_PREFERENCES } from "@/lib/preferences";

export const Route = createFileRoute("/accounts")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Accounts — SpendItWise" },
      {
        name: "description",
        content:
          "Manage bank accounts, cash, and digital wallets with exact calculated balances and reconciliation.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Accounts">
      <AccountsPage />
    </AppShell>
  ),
});

function accountIcon(type: AccountType) {
  switch (type) {
    case "cash":
      return Banknote;
    case "savings_bank":
      return Landmark;
    case "current_bank":
      return Building2;
    case "digital_wallet":
      return Smartphone;
    default:
      return Wallet;
  }
}

function AccountsPage() {
  const { user, openAuthModal } = useSession();
  const { data: accounts = [], isLoading, isError, refetch } = useAccounts(user?.id);
  const { data: netWorth } = useNetWorthSummary(user?.id);
  const { data: completeNetWorth } = useCompleteNetWorth(user?.id);
  const { data: prefs } = useUserPreferences(user?.id);
  const modules = (prefs ?? DEFAULT_USER_PREFERENCES).enabled_modules;

  const setStatus = useSetAccountStatus();
  const reconcile = useReconcileAccount();

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<AccountBalanceRow | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [reconciling, setReconciling] = useState<AccountBalanceRow | null>(null);
  const [actualInput, setActualInput] = useState("");
  const [reconcileDate, setReconcileDate] = useState(() => todayIST());
  const [reconcileNote, setReconcileNote] = useState("");
  const [reconcileReqId, setReconcileReqId] = useState("");
  const [reconcileErr, setReconcileErr] = useState<string | null>(null);
  const [reconcileBusy, setReconcileBusy] = useState(false);

  const { activeAccounts, archivedAccounts, activeTotalPaise, archivedNonZeroPaise } =
    useMemo(() => {
      const assets = accounts.filter((a) => a.account_class === "asset");
      const active = assets.filter((a) => a.status === "active");
      const archived = assets.filter((a) => a.status === "archived");
      return {
        activeAccounts: active,
        archivedAccounts: archived,
        activeTotalPaise: sumPaise(active.map((a) => Number(a.current_balance_paise ?? 0))),
        archivedNonZeroPaise: sumPaise(archived.map((a) => Number(a.current_balance_paise ?? 0))),
      };
    }, [accounts]);

  const invMV = Number(completeNetWorth?.investment_market_value_paise ?? 0);
  const cardOwed =
    Number(netWorth?.card_owed_paise ?? 0) + Number(netWorth?.archived_card_owed_paise ?? 0);
  const trackedNet = Number(netWorth?.tracked_net_position_paise ?? activeTotalPaise);
  const headlineNet =
    invMV > 0 ? Number(completeNetWorth?.complete_net_worth_paise ?? trackedNet) : trackedNet;

  function openCreate() {
    if (!user) {
      openAuthModal("Sign in to create and manage your financial accounts.");
      return;
    }
    setEditing(null);
    setCreateOpen(true);
  }

  function openReconcile(acct: AccountBalanceRow) {
    setReconciling(acct);
    setActualInput(paiseToInputString(Number(acct.current_balance_paise ?? 0)));
    setReconcileDate(todayIST());
    setReconcileNote("");
    setReconcileReqId(newClientRequestId());
    setReconcileErr(null);
  }

  async function handleReconcileSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reconciling?.id || reconcileBusy) return;
    setReconcileErr(null);
    let targetPaise = 0;
    try {
      targetPaise = parseRupeesToPaise(actualInput, { allowZero: true, allowNegative: true });
    } catch (err) {
      setReconcileErr(err instanceof Error ? err.message : "Enter a valid balance");
      return;
    }

    setReconcileBusy(true);
    try {
      const txId = await reconcile.mutateAsync({
        accountId: reconciling.id,
        actualBalancePaise: targetPaise,
        occurredOn: reconcileDate || todayIST(),
        note: reconcileNote || "Balance reconciliation",
        clientRequestId: reconcileReqId,
      });
      if (!txId) {
        toast.info("Balance already matches — no adjustment needed.");
      } else {
        toast.success(`Adjusted ${reconciling.name} to ${formatPaise(targetPaise)}`);
      }
      setReconciling(null);
    } catch (err) {
      setReconcileErr(err instanceof Error ? err.message : "Could not reconcile balance");
    } finally {
      setReconcileBusy(false);
    }
  }

  async function handleToggleArchive(acct: AccountBalanceRow) {
    if (!acct.id) return;
    const nextStatus = acct.status === "archived" ? "active" : "archived";
    try {
      await setStatus.mutateAsync({ id: acct.id, status: nextStatus });
      toast.success(
        nextStatus === "archived"
          ? `${acct.name} archived — its history stays safely saved.`
          : `${acct.name} restored.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update account status");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-muted-foreground">
          Calculated strictly from opening balances and posted ledger transactions.
        </p>
        <button
          type="button"
          onClick={openCreate}
          className="press inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground"
        >
          <Plus className="size-4" />
          Add account
        </button>
      </div>

      {/* Pastel summary cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="pastel-blue rounded-[22px] p-5">
          <p className="pastel-sub text-[13px] font-medium">Available liquid balance</p>
          <p className="figure-xl mt-1.5 text-[28px] tabular-nums lg:text-[32px]">
            {formatPaise(activeTotalPaise)}
          </p>
          <p className="pastel-sub mt-1 text-[13px]">
            {activeAccounts.length} active account{activeAccounts.length === 1 ? "" : "s"}
          </p>
        </div>

        <div className="pastel-lavender rounded-[22px] p-5">
          <p className="pastel-sub text-[13px] font-medium">
            {invMV > 0 ? "Complete net worth" : "Tracked net position"}
          </p>
          <p className="figure-xl mt-1.5 text-[28px] tabular-nums lg:text-[32px]">
            {formatPaise(headlineNet)}
          </p>
          <p className="pastel-sub mt-1 text-[13px]">
            {invMV > 0
              ? `Includes ${formatPaise(invMV)} investments`
              : "Excludes credit limits & reward points"}
          </p>
        </div>

        <div className="pastel-peach rounded-[22px] p-5 sm:col-span-2 lg:col-span-1">
          <p className="pastel-sub text-[13px] font-medium">Card outstanding</p>
          <p className="figure-xl mt-1.5 text-[28px] tabular-nums lg:text-[32px]">
            {formatPaise(cardOwed)}
          </p>
          <p className="pastel-sub mt-1 text-[13px]">Kept separate from available cash</p>
        </div>
      </div>

      {archivedNonZeroPaise !== 0 ? (
        <div className="pastel-cream rounded-2xl px-4 py-3 text-[13px]">
          Archived accounts currently hold{" "}
          <strong className="font-semibold tabular-nums">
            {formatPaise(archivedNonZeroPaise)}
          </strong>{" "}
          (excluded from active total above so balances never disappear silently).
        </div>
      ) : null}

      {isError ? (
        <QueryErrorBanner
          message="Couldn't load your accounts. Check your connection and retry."
          onRetry={() => void refetch()}
        />
      ) : null}

      {isLoading ? (
        <PanelSkeleton rows={3} />
      ) : !user ? (
        <div className="rounded-2xl bg-muted/50 p-8 text-center">
          <p className="text-[15px] text-muted-foreground">
            Sign in or continue as a guest to set up your cash, bank, and wallet accounts.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Sign in to create and manage your accounts.")}
            className="press mt-4 min-h-11 rounded-full bg-primary px-6 text-[14px] font-medium text-primary-foreground"
          >
            Sign in
          </button>
        </div>
      ) : activeAccounts.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl bg-muted/50 p-10 text-center">
          <span className="pastel-blue grid size-12 place-items-center rounded-2xl">
            <Landmark className="size-6" />
          </span>
          <h2 className="mt-4 text-[18px] font-semibold">Add your first account</h2>
          <p className="mt-1.5 max-w-sm text-[14px] text-muted-foreground">
            Start with Cash, a Savings bank account, or a digital wallet. Opening balances set your
            starting amount and never count as income.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="press mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 text-[14px] font-medium text-primary-foreground"
          >
            <Plus className="size-4" />
            Create account
          </button>
        </div>
      ) : (
        <div className="divide-y divide-border rounded-[20px] bg-muted/35 px-2 sm:px-4">
          {activeAccounts.map((acct) => {
            const Icon = accountIcon((acct.account_type as AccountType) ?? "custom");
            const bal = Number(acct.current_balance_paise ?? 0);
            return (
              <div
                key={acct.id}
                className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <span className="dark-icon-tile grid size-11 shrink-0 place-items-center rounded-[13px]">
                    <Icon className="size-5" strokeWidth={1.85} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-[16px] font-semibold">{acct.name}</h3>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {ACCOUNT_TYPE_LABEL[(acct.account_type as AccountType) ?? "custom"]}
                      {acct.institution_name ? ` · ${acct.institution_name}` : ""}
                      {" · Opening "}
                      {formatPaise(Number(acct.opening_balance_paise ?? 0))}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                  <p className="text-[18px] font-semibold tabular-nums">{formatPaise(bal)}</p>
                  <div className="flex items-center gap-1.5">
                    <Link
                      to="/transactions"
                      search={{ account: acct.id! }}
                      className="press inline-flex min-h-10 items-center gap-1 rounded-full border border-border bg-background px-3 text-[13px] font-medium hover:bg-muted"
                    >
                      Activity
                      <ArrowRight className="size-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => openReconcile(acct)}
                      aria-label={`Reconcile ${acct.name}`}
                      className="press grid size-10 place-items-center rounded-full border border-border bg-background hover:bg-muted"
                    >
                      <Scale className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(acct);
                        setCreateOpen(true);
                      }}
                      aria-label={`Edit ${acct.name}`}
                      className="press grid size-10 place-items-center rounded-full border border-border bg-background hover:bg-muted"
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleArchive(acct)}
                      aria-label={`Archive ${acct.name}`}
                      className="press grid size-10 place-items-center rounded-full border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Archive className="size-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quick shortcuts to extended account modules */}
      {modules.cards || modules.loans || modules.investments ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {modules.cards ? (
            <Link
              to="/cards"
              className="pastel-cream press flex items-center justify-between gap-3 rounded-2xl p-4"
            >
              <span className="flex items-center gap-3">
                <span className="white-icon-tile grid size-10 place-items-center rounded-xl">
                  <CreditCard className="size-4" />
                </span>
                <span className="text-[15px] font-semibold">Credit cards</span>
              </span>
              <ArrowRight className="size-4 opacity-70" />
            </Link>
          ) : null}
          {modules.loans ? (
            <Link
              to="/loans"
              className="pastel-peach press flex items-center justify-between gap-3 rounded-2xl p-4"
            >
              <span className="flex items-center gap-3">
                <span className="white-icon-tile grid size-10 place-items-center rounded-xl">
                  <HandCoins className="size-4" />
                </span>
                <span className="text-[15px] font-semibold">Loans &amp; EMIs</span>
              </span>
              <ArrowRight className="size-4 opacity-70" />
            </Link>
          ) : null}
          {modules.investments ? (
            <Link
              to="/investments"
              className="pastel-lavender press flex items-center justify-between gap-3 rounded-2xl p-4"
            >
              <span className="flex items-center gap-3">
                <span className="white-icon-tile grid size-10 place-items-center rounded-xl">
                  <TrendingUp className="size-4" />
                </span>
                <span className="text-[15px] font-semibold">Investments</span>
              </span>
              <ArrowRight className="size-4 opacity-70" />
            </Link>
          ) : null}
        </div>
      ) : null}

      {archivedAccounts.length > 0 ? (
        <section>
          <button
            type="button"
            onClick={() => setShowArchived((s) => !s)}
            className="min-h-10 text-[13px] font-medium text-muted-foreground hover:text-foreground"
          >
            {showArchived ? "Hide" : "Show"} archived accounts ({archivedAccounts.length})
          </button>
          {showArchived ? (
            <div className="mt-2 divide-y divide-border rounded-2xl bg-muted/40 px-4">
              {archivedAccounts.map((acct) => (
                <div key={acct.id} className="flex items-center gap-3 py-3.5 opacity-85">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">{acct.name}</p>
                    <p className="text-[13px] text-muted-foreground tabular-nums">
                      Balance: {formatPaise(Number(acct.current_balance_paise ?? 0))}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleArchive(acct)}
                    className="press inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-background px-4 text-[13px] font-medium hover:bg-muted"
                  >
                    <RotateCcw className="size-3.5" />
                    Restore
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <QuickAccountDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        userId={user?.id}
        account={editing}
      />

      <Dialog open={Boolean(reconciling)} onOpenChange={(o) => !o && setReconciling(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reconcile {reconciling?.name}</DialogTitle>
            <DialogDescription>
              Enter the real balance shown in your bank app or wallet. SpendItWise records an
              explicit adjustment transaction for the difference — never counting it as income or
              expense.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReconcileSubmit} className="space-y-3 pt-1">
            {reconcileErr ? (
              <div
                role="alert"
                className="rounded-xl border border-bad/40 bg-bad/5 px-3 py-2 text-[13px] text-bad"
              >
                {reconcileErr}
              </div>
            ) : null}
            <div className="rounded-xl bg-muted/60 px-3.5 py-2.5 text-[13px] text-muted-foreground">
              Current recorded balance:{" "}
              <strong className="font-semibold text-foreground tabular-nums">
                {formatPaise(Number(reconciling?.current_balance_paise ?? 0))}
              </strong>
            </div>
            <div>
              <label htmlFor="rec-actual" className="label-meta mb-1.5 block text-muted-foreground">
                Actual balance (₹)
              </label>
              <input
                id="rec-actual"
                type="text"
                inputMode="decimal"
                value={actualInput}
                onChange={(e) => setActualInput(e.target.value)}
                required
                className="min-h-12 w-full rounded-xl border border-input bg-background px-3.5 text-[15px] tabular-nums outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label htmlFor="rec-date" className="label-meta mb-1.5 block text-muted-foreground">
                Date (IST)
              </label>
              <input
                id="rec-date"
                type="date"
                value={reconcileDate}
                onChange={(e) => setReconcileDate(e.target.value)}
                required
                className="min-h-12 w-full rounded-xl border border-input bg-background px-3.5 text-[15px] outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label htmlFor="rec-note" className="label-meta mb-1.5 block text-muted-foreground">
                Note (optional)
              </label>
              <input
                id="rec-note"
                type="text"
                value={reconcileNote}
                onChange={(e) => setReconcileNote(e.target.value)}
                placeholder="e.g. Counted wallet notes"
                maxLength={240}
                className="min-h-12 w-full rounded-xl border border-input bg-background px-3.5 text-[15px] outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <DialogFooter className="pt-2">
              <button
                type="button"
                onClick={() => setReconciling(null)}
                className="press min-h-11 rounded-full border border-border px-5 text-[14px] text-muted-foreground hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reconcileBusy}
                className="press min-h-11 rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground disabled:opacity-50"
              >
                {reconcileBusy ? "Saving..." : "Save adjustment"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
