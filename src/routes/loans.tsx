import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Archive,
  ArrowDownLeft,
  CalendarClock,
  FileMinus2,
  HandCoins,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { LoanActionsDialog, type LoanActionMode } from "@/components/LoanActionsDialog";
import { LoanDialog } from "@/components/LoanDialog";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import { useSession } from "@/hooks/useSession";
import { bpsToPctString } from "@/lib/finance-math";
import { useSetAccountStatus, useVoidPaymentGroup } from "@/lib/ledger";
import {
  LOAN_CATEGORY_LABEL,
  useLoanInstallments,
  useLoans,
  usePaymentGroups,
  type LoanCategory,
  type LoanDirection,
  type LoanInstallmentRow,
  type LoanKind,
  type LoanSummaryRow,
} from "@/lib/loans";
import { formatPaise, sumPaise } from "@/lib/money";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/loans")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Loans, EMIs & debts — SpendItWise" },
      {
        name: "description",
        content:
          "Manage borrowed loans, estimated EMI schedules, personal debts, receivables, settlements, and write-offs.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Loans & debts">
      <LoansPage />
    </AppShell>
  ),
});

type TabKey = "emi" | "debts" | "receivables" | "all";

function LoansPage() {
  const { user, openAuthModal } = useSession();
  const { data: loans = [], isLoading, isError, refetch } = useLoans(user?.id);
  const setStatus = useSetAccountStatus();
  const voidGroup = useVoidPaymentGroup();

  const [tab, setTab] = useState<TabKey>("emi");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loanDialogOpen, setLoanDialogOpen] = useState(false);
  const [editingLoan, setEditingLoan] = useState<LoanSummaryRow | null>(null);
  const [createDir, setCreateDir] = useState<LoanDirection>("borrowed");
  const [createKind, setCreateKind] = useState<LoanKind>("emi_loan");

  const [actionOpen, setActionOpen] = useState(false);
  const [actionMode, setActionMode] = useState<LoanActionMode>("payment");
  const [selectedInst, setSelectedInst] = useState<LoanInstallmentRow | null>(null);

  const filtered = useMemo(() => {
    if (tab === "emi")
      return loans.filter((l) => l.direction === "borrowed" && l.loan_kind === "emi_loan");
    if (tab === "debts")
      return loans.filter((l) => l.direction === "borrowed" && l.loan_kind === "personal_debt");
    if (tab === "receivables") return loans.filter((l) => l.direction === "lent");
    return loans;
  }, [loans, tab]);

  const selectedLoan = useMemo(
    () => filtered.find((l) => l.account_id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId],
  );

  const { data: installments = [] } = useLoanInstallments(
    user?.id,
    selectedLoan?.account_id ?? undefined,
  );
  const { data: groups = [] } = usePaymentGroups(user?.id, selectedLoan?.account_id ?? undefined);

  const totals = useMemo(() => {
    const loanOwed = sumPaise(
      loans
        .filter((l) => l.direction === "borrowed" && l.loan_kind === "emi_loan")
        .map((l) => Number(l.remaining_principal_paise ?? 0)),
    );
    const otherPayable = sumPaise(
      loans
        .filter((l) => l.direction === "borrowed" && l.loan_kind === "personal_debt")
        .map((l) => Number(l.remaining_principal_paise ?? 0)),
    );
    const receivables = sumPaise(
      loans
        .filter((l) => l.direction === "lent")
        .map((l) => Number(l.remaining_principal_paise ?? 0)),
    );
    const intPaid = sumPaise(
      loans
        .filter((l) => l.direction === "borrowed")
        .map((l) => Number(l.interest_paid_paise ?? 0)),
    );
    return { loanOwed, otherPayable, receivables, intPaid };
  }, [loans]);

  function openCreate(dir: LoanDirection, kind: LoanKind) {
    if (!user) {
      openAuthModal("Sign in to track loans, EMIs, and personal debts.");
      return;
    }
    setEditingLoan(null);
    setCreateDir(dir);
    setCreateKind(kind);
    setLoanDialogOpen(true);
  }

  function openAction(
    loan: LoanSummaryRow,
    mode: LoanActionMode,
    inst?: LoanInstallmentRow | null,
  ) {
    if (!user) {
      openAuthModal("Sign in to record loan or debt actions.");
      return;
    }
    setSelectedId(loan.account_id ?? null);
    setActionMode(mode);
    setSelectedInst(inst ?? null);
    setActionOpen(true);
  }

  return (
    <div className="space-y-6 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle
          title="Loans, EMIs & debts"
          subtitle="Track borrowed loans, estimated EMI schedules, personal debts, and money owed to you — principal stays separate from interest."
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openCreate("borrowed", "emi_loan")}
            className="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-primary px-4 py-2.5 text-[13px] font-semibold text-primary-foreground"
          >
            <Plus className="size-3.5" />
            Add loan / EMI
          </button>
          <button
            type="button"
            onClick={() => openCreate("lent", "personal_debt")}
            className="press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-2.5 text-[13px] font-medium hover:bg-muted"
          >
            <ArrowDownLeft className="size-3.5 text-good" />I lent money
          </button>
        </div>
      </div>

      {/* Summary strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="pastel-peach flex min-h-[118px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Loan principal owed</p>
          <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular-nums">
            {formatPaise(totals.loanOwed)}
          </p>
        </div>
        <div className="pastel-cream flex min-h-[118px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Personal debts owed</p>
          <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular-nums">
            {formatPaise(totals.otherPayable)}
          </p>
        </div>
        <div className="pastel-mint flex min-h-[118px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Owed to you</p>
          <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular-nums">
            {formatPaise(totals.receivables)}
          </p>
        </div>
        <div className="pastel-blue flex min-h-[118px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Total interest paid</p>
          <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular-nums">
            {formatPaise(totals.intPaid)}
          </p>
        </div>
      </section>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto rounded-2xl border border-border bg-surface p-1">
        {(
          [
            { key: "emi", label: "Loans & EMIs" },
            { key: "debts", label: "Personal debts (I owe)" },
            { key: "receivables", label: "Receivables (Owed to me)" },
            { key: "all", label: "All" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "press min-h-12 shrink-0 rounded-xl px-4 py-2 text-[13px] font-medium transition-colors sm:min-h-10",
              tab === t.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {isError ? (
        <QueryErrorBanner message="Couldn't load loans and debts." onRetry={() => void refetch()} />
      ) : null}

      {isLoading ? (
        <PanelSkeleton rows={3} />
      ) : !user ? (
        <div className="panel p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Sign in to track loans, EMI schedules, personal debts, and receivables.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Sign in to manage loans and debts.")}
            className="press mt-4 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            Sign in
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="panel flex flex-col items-center p-10 text-center">
          <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
            <HandCoins className="size-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold">Nothing tracked in this tab yet</h2>
          <p className="mt-1.5 max-w-sm text-xs text-muted-foreground">
            {tab === "receivables"
              ? "Record money lent to friends or family — creating a receivable is never counted as an expense."
              : tab === "debts"
                ? "Track informal money owed with optional due dates, partial settlements, or debt forgiveness."
                : "Add a personal, vehicle, home, education, consumer EMI, or 0% loan with an estimated schedule."}
          </p>
          <button
            type="button"
            onClick={() =>
              openCreate(
                tab === "receivables" ? "lent" : "borrowed",
                tab === "emi" || tab === "all" ? "emi_loan" : "personal_debt",
              )
            }
            className="press mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            <Plus className="size-4" />
            Add entry
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filtered.map((l) => {
              const isSelected = selectedLoan?.account_id === l.account_id;
              const isLent = l.direction === "lent";
              const rem = Number(l.remaining_principal_paise ?? 0);
              const orig = Number(l.original_principal_paise ?? 0);
              const pctPaid = orig > 0 ? Math.min(100, Math.round(((orig - rem) / orig) * 100)) : 0;

              return (
                <div
                  key={l.account_id}
                  onClick={() => setSelectedId(l.account_id ?? null)}
                  className={cn(
                    "panel cursor-pointer space-y-3 p-5 transition-shadow",
                    isSelected && "ring-2 ring-primary/50",
                    l.loan_status === "closed" && "opacity-80",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-semibold">{l.name}</h3>
                      <p className="text-xs text-muted-foreground">
                        {l.counterparty_name} ·{" "}
                        {LOAN_CATEGORY_LABEL[(l.loan_category as LoanCategory) ?? "custom"]}
                        {Number(l.annual_interest_bps ?? 0) > 0
                          ? ` · ${bpsToPctString(Number(l.annual_interest_bps))}% p.a.`
                          : " · 0%"}
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={cn(
                          "tabular text-lg font-semibold tabular-nums",
                          isLent ? "text-good" : "text-foreground",
                        )}
                      >
                        {formatPaise(rem)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {l.loan_status === "closed"
                          ? "Closed / settled"
                          : isLent
                            ? "Remaining receivable"
                            : "Remaining principal"}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-muted-foreground">
                      <span>{pctPaid}% settled</span>
                      <span>Original: {formatPaise(orig)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn("h-full rounded-full", isLent ? "bg-good" : "bg-primary")}
                        style={{ width: `${pctPaid}%` }}
                      />
                    </div>
                  </div>

                  {l.next_due_date && l.loan_status === "active" ? (
                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <CalendarClock className="size-3.5 text-primary" />
                      Next due:{" "}
                      <strong className="tabular text-foreground">{l.next_due_date}</strong>
                      {l.next_installment_paise
                        ? ` · Est. ${formatPaise(Number(l.next_installment_paise))}`
                        : ""}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
                    {l.loan_status === "active" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openAction(l, "payment")}
                          className="press rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
                        >
                          {isLent ? "Receive payment" : "Record payment"}
                        </button>
                        <button
                          type="button"
                          onClick={() => openAction(l, "write_off")}
                          className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                        >
                          <FileMinus2 className="size-3" />
                          {isLent ? "Write off" : "Forgiven"}
                        </button>
                        <button
                          type="button"
                          onClick={() => openAction(l, "reconcile")}
                          className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                        >
                          <Scale className="size-3" />
                          Reconcile
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLoan(l);
                        setLoanDialogOpen(true);
                      }}
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted"
                    >
                      <Pencil className="size-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!l.account_id) return;
                        const next = l.account_status === "archived" ? "active" : "archived";
                        try {
                          await setStatus.mutateAsync({ id: l.account_id, status: next });
                          toast.success(next === "archived" ? "Archived" : "Restored");
                        } catch (err) {
                          toast.error(
                            err instanceof Error ? err.message : "Could not update status",
                          );
                        }
                      }}
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted"
                    >
                      {l.account_status === "archived" ? (
                        <RotateCcw className="size-3" />
                      ) : (
                        <Archive className="size-3" />
                      )}
                      {l.account_status === "archived" ? "Restore" : "Archive"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Detail Panel: EMI schedule + payment group history */}
          {selectedLoan ? (
            <section className="panel space-y-5 p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold">{selectedLoan.name} details</h2>
                  <p className="text-xs text-muted-foreground">
                    Principal repaid:{" "}
                    {formatPaise(Number(selectedLoan.principal_repaid_paise ?? 0))} ·{" "}
                    {selectedLoan.direction === "lent" ? "Interest earned" : "Interest paid"}:{" "}
                    {formatPaise(Number(selectedLoan.interest_paid_paise ?? 0))} · Fees:{" "}
                    {formatPaise(Number(selectedLoan.fees_paid_paise ?? 0))}
                    {Number(selectedLoan.write_off_paise ?? 0) > 0
                      ? ` · Write-off/forgiven: ${formatPaise(Number(selectedLoan.write_off_paise ?? 0))}`
                      : ""}
                  </p>
                </div>
                {selectedLoan.computed_emi_paise ? (
                  <span className="rounded-xl bg-primary/10 px-3 py-1 tabular text-xs font-medium text-primary">
                    Est. EMI: {formatPaise(Number(selectedLoan.computed_emi_paise))}
                  </span>
                ) : null}
              </div>

              {installments.length > 0 ? (
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="label-meta text-muted-foreground">
                      Estimated EMI schedule ({selectedLoan.upcoming_installments_count ?? 0} left)
                    </h3>
                    <span className="text-[11px] text-muted-foreground">
                      Estimated only — payments are never auto-posted
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead className="border-b border-border text-muted-foreground">
                        <tr>
                          <th className="py-2 pr-2 font-medium">#</th>
                          <th className="py-2 pr-2 font-medium">Due date</th>
                          <th className="py-2 pr-2 text-right font-medium">Est. principal</th>
                          <th className="py-2 pr-2 text-right font-medium">Est. interest</th>
                          <th className="py-2 pr-2 text-right font-medium">Est. total</th>
                          <th className="py-2 pr-2 font-medium">Status</th>
                          <th className="py-2 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {installments.map((inst) => (
                          <tr key={inst.id}>
                            <td className="py-2 pr-2 tabular">{inst.installment_no}</td>
                            <td className="py-2 pr-2 tabular">{inst.due_date}</td>
                            <td className="py-2 pr-2 text-right tabular-nums">
                              {formatPaise(Number(inst.estimated_principal_paise))}
                            </td>
                            <td className="py-2 pr-2 text-right tabular-nums">
                              {formatPaise(Number(inst.estimated_interest_paise))}
                            </td>
                            <td className="py-2 pr-2 text-right tabular font-semibold tabular-nums">
                              {formatPaise(Number(inst.estimated_total_paise))}
                            </td>
                            <td className="py-2 pr-2">
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[11px] font-medium capitalize",
                                  inst.status === "paid"
                                    ? "bg-good/15 text-good"
                                    : inst.status === "partial"
                                      ? "bg-warn/15 text-warn"
                                      : inst.status === "skipped"
                                        ? "bg-muted text-muted-foreground"
                                        : "bg-primary/10 text-primary",
                                )}
                              >
                                {inst.status}
                                {inst.skip_reason === "early_close" ? " (closed)" : ""}
                              </span>
                            </td>
                            <td className="py-2 text-right">
                              {selectedLoan.loan_status === "active" &&
                              (inst.status === "upcoming" || inst.status === "partial") ? (
                                <button
                                  type="button"
                                  onClick={() => openAction(selectedLoan, "payment", inst)}
                                  className="text-xs font-medium text-primary hover:underline"
                                >
                                  Record actual
                                </button>
                              ) : inst.actual_paid_on ? (
                                <span className="tabular text-[11px] text-muted-foreground">
                                  Paid {inst.actual_paid_on}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              <div>
                <h3 className="label-meta mb-2 text-muted-foreground">
                  Payment &amp; event history
                </h3>
                {groups.length === 0 ? (
                  <p className="rounded-xl bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
                    No repayments, disbursals, or write-offs recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-border/60">
                    {groups.map((g) => (
                      <div
                        key={g.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div>
                          <p
                            className={cn(
                              "font-medium capitalize",
                              g.status === "voided" && "line-through text-muted-foreground",
                            )}
                          >
                            {g.group_kind.replace(/_/g, " ")}
                            {g.status === "voided" ? " · Voided" : ""}
                          </p>
                          <p className="tabular text-[11px] text-muted-foreground">
                            {g.occurred_on} · Prin {formatPaise(Number(g.principal_paise))}
                            {Number(g.interest_paise) > 0
                              ? ` · Int ${formatPaise(Number(g.interest_paise))}`
                              : ""}
                            {Number(g.fee_paise) > 0
                              ? ` · Fee ${formatPaise(Number(g.fee_paise))}`
                              : ""}
                          </p>
                        </div>
                        {g.status === "posted" ? (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await voidGroup.mutateAsync({
                                  groupId: g.id,
                                  reason: "Voided from Loans & Debts",
                                });
                                toast.success("Payment group voided atomically");
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : "Could not void");
                              }
                            }}
                            className="press inline-flex items-center gap-1 rounded-lg border border-bad/30 px-2.5 py-1 text-[11px] font-medium text-bad hover:bg-bad/10"
                          >
                            <Trash2 className="size-3" />
                            Void all legs
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          ) : null}
        </>
      )}

      <LoanDialog
        open={loanDialogOpen}
        onOpenChange={setLoanDialogOpen}
        userId={user?.id}
        defaultDirection={createDir}
        defaultKind={createKind}
        editing={editingLoan}
      />
      <LoanActionsDialog
        loan={selectedLoan}
        installment={selectedInst}
        mode={actionMode}
        open={actionOpen}
        onOpenChange={setActionOpen}
        userId={user?.id}
      />
    </div>
  );
}
