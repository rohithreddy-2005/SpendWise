import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  SkipForward,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { PanelSkeleton, QueryErrorBanner } from "@/components/QueryState";
import { RecurringRuleDialog } from "@/components/RecurringRuleDialog";
import { useSession } from "@/hooks/useSession";
import { useCreditCards } from "@/lib/cards";
import { useAccounts } from "@/lib/ledger";
import { useLoans } from "@/lib/loans";
import { formatPaise, todayIST } from "@/lib/money";
import {
  useDeleteRecurringRule,
  useProcessAutoRecurring,
  useRecordRecurringRule,
  useRecurringRules,
  useSetRecurringRuleStatus,
  useSkipRecurringRule,
  type RecurringRuleRow,
} from "@/lib/recurring";
import {
  buildFinancialCalendarEvents,
  formatRecurringCadence,
  isReminderWindow,
  monthBoundsISO,
  type CalendarEventKind,
  type RecurringFrequency,
  type RecurringStatus,
} from "@/lib/recurring-math";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/recurring")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Bills & Calendar — SpendItWise" },
      {
        name: "description",
        content:
          "Manage recurring expenses, income, transfers, bill reminders, and your unified due-date calendar.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Bills & calendar">
      <RecurringPage />
    </AppShell>
  ),
});

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function dotColor(kind: CalendarEventKind): string {
  switch (kind) {
    case "recurring_income":
      return "bg-good";
    case "card_due":
      return "bg-warn";
    case "loan_due":
      return "bg-bad";
    case "recurring_transfer":
      return "bg-primary/70";
    default:
      return "bg-primary";
  }
}

function RecurringPage() {
  const { user, openAuthModal } = useSession();
  const { data: rules = [], isLoading, isError, refetch } = useRecurringRules(user?.id);
  const { data: accounts = [] } = useAccounts(user?.id);
  const { data: cards = [] } = useCreditCards(user?.id);
  const { data: loans = [] } = useLoans(user?.id);

  const recordRule = useRecordRecurringRule();
  const skipRule = useSkipRecurringRule();
  const setStatus = useSetRecurringRuleStatus(user?.id);
  const deleteRule = useDeleteRecurringRule(user?.id);
  const processAuto = useProcessAutoRecurring();

  const today = todayIST();
  const [ty, tm] = today.split("-").map(Number);
  const [tab, setTab] = useState<"rules" | "calendar">("rules");
  const [calYear, setCalYear] = useState(ty!);
  const [calMonth, setCalMonth] = useState(tm!);
  const [selectedDate, setSelectedDate] = useState(today);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringRuleRow | null>(null);
  const autoRanRef = useRef(false);

  useEffect(() => {
    if (!user?.id || autoRanRef.current || isLoading) return;
    const hasDueAuto = rules.some(
      (r) => r.status === "active" && r.auto_record && r.next_due_date <= today,
    );
    if (!hasDueAuto) return;
    autoRanRef.current = true;
    processAuto.mutate(undefined, {
      onSuccess: (count) => {
        if (count > 0) {
          toast.success(`Auto-recorded ${count} due recurring transaction(s).`);
        }
      },
    });
  }, [user?.id, rules, isLoading, today, processAuto]);

  const acctNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) {
      if (a.id && a.name) map.set(a.id, a.name);
    }
    return map;
  }, [accounts]);

  const reminders = useMemo(
    () =>
      rules.filter(
        (r) =>
          r.status === "active" && isReminderWindow(r.next_due_date, today, r.reminder_days_before),
      ),
    [rules, today],
  );

  const bounds = useMemo(() => monthBoundsISO(calYear, calMonth), [calYear, calMonth]);
  const firstWeekday = useMemo(
    () => new Date(Date.UTC(calYear, calMonth - 1, 1)).getUTCDay(),
    [calYear, calMonth],
  );

  const calendarEvents = useMemo(
    () =>
      buildFinancialCalendarEvents({
        todayISO: today,
        rangeStartISO: bounds.start,
        rangeEndISO: bounds.end,
        rules: rules.map((r) => ({
          id: r.id,
          title: r.title,
          tx_type: r.tx_type as "expense" | "income" | "transfer",
          amount_paise: Number(r.amount_paise),
          frequency: r.frequency as RecurringFrequency,
          interval_count: r.interval_count,
          day_of_month: r.day_of_month,
          next_due_date: r.next_due_date,
          end_date: r.end_date,
          status: r.status as RecurringStatus,
          auto_record: r.auto_record,
        })),
        cardDues: cards
          .filter((c) => c.status === "active" && c.account_id && c.next_due_date)
          .map((c) => ({
            account_id: c.account_id!,
            name: c.name ?? "Card",
            next_due_date: c.next_due_date!,
            remaining_statement_due_paise: Number(c.remaining_statement_due_paise ?? 0),
          })),
        loanDues: loans
          .filter(
            (l) =>
              l.account_status === "active" &&
              l.loan_status === "active" &&
              l.account_id &&
              l.next_due_date,
          )
          .map((l) => ({
            account_id: l.account_id!,
            name: l.name ?? "Loan",
            next_due_date: l.next_due_date!,
            amount_paise: Number(l.next_installment_paise ?? l.computed_emi_paise ?? 0),
            direction: l.direction ?? "borrowed",
          })),
      }),
    [today, bounds, rules, cards, loans],
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, typeof calendarEvents>();
    for (const ev of calendarEvents) {
      const list = map.get(ev.date) ?? [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [calendarEvents]);

  const selectedDayEvents = eventsByDate.get(selectedDate) ?? [];

  function shiftMonth(delta: number) {
    const zero = calYear * 12 + (calMonth - 1) + delta;
    setCalYear(Math.floor(zero / 12));
    setCalMonth((zero % 12) + 1);
  }

  return (
    <div className="space-y-6 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle
          title="Bills & calendar"
          subtitle="Recurring income, bills, reminders, credit card dues, and loan EMIs in one unified IST schedule."
        />
        <div className="flex flex-wrap gap-2">
          {user ? (
            <button
              type="button"
              disabled={processAuto.isPending}
              onClick={() =>
                processAuto.mutate(undefined, {
                  onSuccess: (count) =>
                    toast.success(
                      count > 0
                        ? `Recorded ${count} due auto-rule(s).`
                        : "All auto-record rules are up to date.",
                    ),
                  onError: (err) =>
                    toast.error(err instanceof Error ? err.message : "Could not run catch-up"),
                })
              }
              className="press inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw className={cn("size-3.5", processAuto.isPending && "animate-spin")} />
              Run auto-due
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              if (!user) {
                openAuthModal("Sign in to create recurring rules.");
                return;
              }
              setEditing(null);
              setDialogOpen(true);
            }}
            className="press inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-medium text-primary-foreground"
          >
            <Plus className="size-3.5" />
            Add rule
          </button>
        </div>
      </div>

      <div className="flex gap-1 rounded-2xl border border-border bg-surface p-1">
        {(
          [
            { key: "rules", label: `Upcoming & rules (${rules.length})` },
            { key: "calendar", label: "Calendar" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "press flex-1 rounded-xl px-4 py-2 text-xs font-medium transition-colors",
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
        <QueryErrorBanner message="Couldn't load recurring rules." onRetry={() => void refetch()} />
      ) : null}

      {isLoading ? (
        <PanelSkeleton rows={3} />
      ) : !user ? (
        <div className="panel p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Sign in to schedule recurring bills, salary, transfers, and view your due-date calendar.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Sign in to use recurring rules and calendar.")}
            className="press mt-4 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            Sign in
          </button>
        </div>
      ) : tab === "rules" ? (
        <div className="space-y-5">
          {reminders.length > 0 ? (
            <section className="panel space-y-2.5 border-primary/30 p-4">
              <p className="label-meta text-primary">Due soon / overdue reminders</p>
              <div className="space-y-2">
                {reminders.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{r.title}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {r.next_due_date < today ? "Overdue · " : "Due · "}
                        {r.next_due_date} · {formatPaise(Number(r.amount_paise))}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={recordRule.isPending}
                        onClick={() =>
                          recordRule.mutate(
                            { ruleId: r.id, dueDate: r.next_due_date },
                            {
                              onSuccess: () => toast.success(`Recorded ${r.title}`),
                              onError: (e) =>
                                toast.error(e instanceof Error ? e.message : "Could not record"),
                            },
                          )
                        }
                        className="press inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
                      >
                        <Check className="size-3" />
                        Record
                      </button>
                      <button
                        type="button"
                        disabled={skipRule.isPending}
                        onClick={() =>
                          skipRule.mutate(r.id, {
                            onSuccess: (next) => toast.success(`Skipped — next due ${next}`),
                            onError: (e) =>
                              toast.error(e instanceof Error ? e.message : "Could not skip"),
                          })
                        }
                        className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs hover:bg-muted"
                      >
                        <SkipForward className="size-3" />
                        Skip
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {rules.length === 0 ? (
            <div className="panel flex flex-col items-center p-10 text-center">
              <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
                <CalendarClock className="size-6" />
              </div>
              <h2 className="mt-4 font-display text-lg font-semibold">No recurring rules yet</h2>
              <p className="mt-1.5 max-w-sm text-xs text-muted-foreground">
                Add rent, broadband, salary, SIP transfers, or subscriptions. Choose reminders or
                bounded auto-recording — never duplicated.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setDialogOpen(true);
                }}
                className="press mt-5 inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
              >
                <Plus className="size-4" />
                Create first rule
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {rules.map((r) => (
                <div
                  key={r.id}
                  className={cn("panel space-y-3 p-4", r.status !== "active" && "opacity-70")}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate font-display text-base font-semibold">{r.title}</h3>
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                          {r.tx_type}
                        </span>
                        {r.auto_record ? (
                          <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] uppercase text-primary">
                            Auto
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatRecurringCadence(
                          r.frequency as RecurringFrequency,
                          r.interval_count,
                        )}{" "}
                        · {acctNameById.get(r.account_id) ?? "Account"}
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={cn(
                          "font-mono text-base font-semibold tabular-nums",
                          r.tx_type === "income" && "text-good",
                        )}
                      >
                        {formatPaise(Number(r.amount_paise))}
                      </p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {r.status === "active" ? `Next ${r.next_due_date}` : r.status}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {r.status === "active" ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            recordRule.mutate(
                              { ruleId: r.id, dueDate: r.next_due_date },
                              {
                                onSuccess: () => toast.success(`Recorded ${r.title}`),
                                onError: (e) =>
                                  toast.error(e instanceof Error ? e.message : "Could not record"),
                              },
                            )
                          }
                          className="press inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
                        >
                          <Check className="size-3" />
                          Record now
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            skipRule.mutate(r.id, {
                              onSuccess: (next) => toast.success(`Skipped to ${next}`),
                            })
                          }
                          className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs hover:bg-muted"
                        >
                          <SkipForward className="size-3" />
                          Skip
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setStatus.mutate(
                              { id: r.id, status: "paused" },
                              { onSuccess: () => toast.success("Rule paused") },
                            )
                          }
                          className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs hover:bg-muted"
                        >
                          <Pause className="size-3" />
                          Pause
                        </button>
                      </>
                    ) : r.status === "paused" ? (
                      <button
                        type="button"
                        onClick={() =>
                          setStatus.mutate(
                            { id: r.id, status: "active" },
                            { onSuccess: () => toast.success("Rule resumed") },
                          )
                        }
                        className="press inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
                      >
                        <Play className="size-3" />
                        Resume
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(r);
                        setDialogOpen(true);
                      }}
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="size-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        deleteRule.mutate(r.id, {
                          onSuccess: () => toast.success("Rule deleted (past entries stay intact)"),
                          onError: (e) =>
                            toast.error(e instanceof Error ? e.message : "Could not delete"),
                        })
                      }
                      className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-bad hover:bg-bad/10"
                    >
                      <Trash2 className="size-3" />
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="panel p-4">
            <div className="mb-4 flex items-center justify-between">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
                className="press grid size-8 place-items-center rounded-lg border border-border hover:bg-muted"
              >
                <ChevronLeft className="size-4" />
              </button>
              <h2 className="font-display text-base font-semibold">
                {MONTH_NAMES[calMonth - 1]} {calYear}
              </h2>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
                className="press grid size-8 place-items-center rounded-lg border border-border hover:bg-muted"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center font-mono text-[10px] uppercase text-muted-foreground">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: firstWeekday }).map((_, i) => (
                <div key={`pad-${i}`} className="h-12 sm:h-14" />
              ))}
              {Array.from({ length: bounds.days }).map((_, i) => {
                const day = i + 1;
                const iso = `${calYear}-${String(calMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const dayEvents = eventsByDate.get(iso) ?? [];
                const isToday = iso === today;
                const isSel = iso === selectedDate;
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => setSelectedDate(iso)}
                    className={cn(
                      "flex h-12 flex-col items-center justify-start rounded-xl border p-1.5 text-xs transition-colors sm:h-14",
                      isSel
                        ? "border-primary bg-primary/10 font-semibold text-primary"
                        : "border-transparent hover:border-border hover:bg-muted/40",
                      isToday && !isSel && "border-primary/40",
                    )}
                  >
                    <span className="font-mono text-[11px]">{day}</span>
                    {dayEvents.length > 0 ? (
                      <span className="mt-1 flex flex-wrap justify-center gap-0.5">
                        {dayEvents.slice(0, 4).map((ev) => (
                          <span
                            key={ev.id}
                            className={cn("size-1.5 rounded-full", dotColor(ev.kind))}
                          />
                        ))}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap gap-3 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-primary" /> Recurring bill
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-good" /> Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-warn" /> Card due
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-bad" /> Loan / EMI due
              </span>
            </div>
          </div>

          <section className="panel space-y-2.5 p-4">
            <p className="label-meta text-muted-foreground">Schedule for {selectedDate}</p>
            {selectedDayEvents.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No bills or scheduled items on this day.
              </p>
            ) : (
              <div className="divide-y divide-border/60">
                {selectedDayEvents.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={cn("size-2.5 shrink-0 rounded-full", dotColor(ev.kind))} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{ev.title}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {ev.subtitle}
                          {ev.overdue ? " · Overdue" : ""}
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 font-mono text-sm font-semibold tabular-nums",
                        ev.kind === "recurring_income" && "text-good",
                      )}
                    >
                      {formatPaise(ev.amountPaise)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <RecurringRuleDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        userId={user?.id}
        editing={editing}
      />
    </div>
  );
}
