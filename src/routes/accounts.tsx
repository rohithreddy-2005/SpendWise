import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Archive,
  ArrowRight,
  Banknote,
  Building2,
  Landmark,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Smartphone,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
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
import {
  ACCOUNT_TYPE_LABEL,
  useAccounts,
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
      const active = accounts.filter((a) => a.status === "active");
      const archived = accounts.filter((a) => a.status === "archived");
      const activeSum = sumPaise(
        active
          .filter((a) => a.account_class === "asset")
          .map((a) => Number(a.current_balance_paise ?? 0)),
      );
      const archivedSum = sumPaise(
        archived
          .filter((a) => a.account_class === "asset")
          .map((a) => Number(a.current_balance_paise ?? 0)),
      );
      return {
        activeAccounts: active,
        archivedAccounts: archived,
        activeTotalPaise: activeSum,
        archivedNonZeroPaise: archivedSum,
      };
    }, [accounts]);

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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PageTitle
          title="Accounts"
          subtitle="Track cash, bank accounts, and wallets. Balances are calculated strictly from your ledger."
        />
        <button
          type="button"
          onClick={openCreate}
          className="press inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
        >
          <Plus className="size-4" />
          Add account
        </button>
      </div>

      {/* Available money summary */}
      <div className="panel p-5">
        <p className="label-meta text-muted-foreground">Available money (active accounts)</p>
        <p className="figure-xl mt-1.5 text-3xl tabular-nums">{formatPaise(activeTotalPaise)}</p>
        <p className="mt-1.5 text-xs text-muted-foreground">
          Calculated from each active account&apos;s opening balance plus all posted income,
          expenses, transfers, refunds, and adjustments.
        </p>
        {archivedNonZeroPaise !== 0 ? (
          <div className="mt-3 rounded-xl border border-warn/35 bg-warn/10 px-3 py-2 text-xs text-foreground">
            Archived accounts currently hold{" "}
            <strong className="font-mono tabular-nums">{formatPaise(archivedNonZeroPaise)}</strong>{" "}
            (excluded from active total above so balances never disappear silently).
          </div>
        ) : null}
      </div>

      {isError ? (
        <QueryErrorBanner
          message="Couldn't load your accounts. Check your connection and retry."
          onRetry={() => void refetch()}
        />
      ) : null}

      {isLoading ? (
        <PanelSkeleton rows={3} />
      ) : !user ? (
        <div className="panel p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Sign in or continue as a guest to set up your cash, bank, and wallet accounts.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Sign in to create and manage your accounts.")}
            className="press mt-4 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            Sign in
          </button>
        </div>
      ) : activeAccounts.length === 0 ? (
        <div className="panel flex flex-col items-center p-10 text-center">
          <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Landmark className="size-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold">Add your first account</h2>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
            Start with Cash, a Savings bank account, or a digital wallet. Opening balances set your
            starting amount and never count as income.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="press mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            <Plus className="size-4" />
            Create account
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {activeAccounts.map((acct) => {
            const Icon = accountIcon((acct.account_type as AccountType) ?? "custom");
            const bal = Number(acct.current_balance_paise ?? 0);
            return (
              <div key={acct.id} className="panel flex flex-col gap-4 p-5">
                <div className="flex items-start gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-display text-base font-semibold">{acct.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      {ACCOUNT_TYPE_LABEL[(acct.account_type as AccountType) ?? "custom"]}
                      {acct.institution_name ? ` · ${acct.institution_name}` : ""}
                    </p>
                  </div>
                  <p className="font-mono text-lg font-semibold tabular-nums">{formatPaise(bal)}</p>
                </div>

                <div className="rounded-xl bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                  Opening balance: {formatPaise(Number(acct.opening_balance_paise ?? 0))} as of{" "}
                  {acct.opening_balance_date}
                  {acct.description ? ` · ${acct.description}` : ""}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    to="/transactions"
                    search={{ account: acct.id! }}
                    className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    Transactions
                    <ArrowRight className="size-3" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => openReconcile(acct)}
                    className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    <Scale className="size-3" />
                    Reconcile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(acct);
                      setCreateOpen(true);
                    }}
                    className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    <Pencil className="size-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleArchive(acct)}
                    className="press ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Archive className="size-3" />
                    Archive
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {archivedAccounts.length > 0 ? (
        <section className="pt-2">
          <button
            type="button"
            onClick={() => setShowArchived((s) => !s)}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {showArchived ? "Hide" : "Show"} archived accounts ({archivedAccounts.length})
          </button>
          {showArchived ? (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {archivedAccounts.map((acct) => (
                <div key={acct.id} className="panel flex items-center gap-3 p-4 opacity-80">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{acct.name}</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums">
                      Balance: {formatPaise(Number(acct.current_balance_paise ?? 0))}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleArchive(acct)}
                    className="press inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  >
                    <RotateCcw className="size-3" />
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
                className="rounded-xl border border-bad/40 bg-bad/5 px-3 py-2 text-xs text-bad"
              >
                {reconcileErr}
              </div>
            ) : null}
            <div className="rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              Current recorded balance:{" "}
              <strong className="font-mono text-foreground tabular-nums">
                {formatPaise(Number(reconciling?.current_balance_paise ?? 0))}
              </strong>
            </div>
            <div>
              <label htmlFor="rec-actual" className="label-meta mb-1 block text-muted-foreground">
                Actual balance (₹)
              </label>
              <input
                id="rec-actual"
                type="text"
                inputMode="decimal"
                value={actualInput}
                onChange={(e) => setActualInput(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2.5 font-mono text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label htmlFor="rec-date" className="label-meta mb-1 block text-muted-foreground">
                Date (IST)
              </label>
              <input
                id="rec-date"
                type="date"
                value={reconcileDate}
                onChange={(e) => setReconcileDate(e.target.value)}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <div>
              <label htmlFor="rec-note" className="label-meta mb-1 block text-muted-foreground">
                Note (optional)
              </label>
              <input
                id="rec-note"
                type="text"
                value={reconcileNote}
                onChange={(e) => setReconcileNote(e.target.value)}
                placeholder="e.g. Counted wallet notes"
                maxLength={240}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40"
              />
            </div>
            <DialogFooter className="pt-2">
              <button
                type="button"
                onClick={() => setReconciling(null)}
                className="press rounded-xl border border-border px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reconcileBusy}
                className="press rounded-xl bg-primary px-5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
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
