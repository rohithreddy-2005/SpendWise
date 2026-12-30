import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Plus, RefreshCw, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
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
  useCompleteNetWorth,
  useCreateInvestmentHolding,
  useInvestments,
  useRecordInvestmentTrade,
  type InvestmentSummaryRow,
} from "@/lib/investments";
import {
  INVESTMENT_KIND_LABEL,
  formatMicrosToUnits,
  formatReturnPct,
  parseUnitsToMicros,
  type InvestmentAssetKind,
} from "@/lib/investments-math";
import { isAssetAccount, useAccounts } from "@/lib/ledger";
import {
  formatPaise,
  newClientRequestId,
  paiseToInputString,
  parseRupeesToPaise,
  todayIST,
} from "@/lib/money";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/investments")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Investments & Net Worth — SpendItWise" },
      {
        name: "description",
        content:
          "Manually track stocks, mutual funds, ETFs, gold, FDs, PPF/EPF, dividends, valuations, and complete net worth — zero live market APIs.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Investments">
      <InvestmentsPage />
    </AppShell>
  ),
});

function InvestmentsPage() {
  const { user, openAuthModal } = useSession();
  const { data: holdings = [], isLoading, isError, refetch } = useInvestments(user?.id);
  const { data: cnw } = useCompleteNetWorth(user?.id);
  const { data: accounts = [] } = useAccounts(user?.id);
  const createHolding = useCreateInvestmentHolding();
  const trade = useRecordInvestmentTrade();

  const assetAccounts = useMemo(
    () => accounts.filter((a) => a.status === "active" && a.id && isAssetAccount(a)),
    [accounts],
  );

  const [addOpen, setAddOpen] = useState(false);
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [assetKind, setAssetKind] = useState<InvestmentAssetKind>("mutual_fund");
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [price, setPrice] = useState("");
  const [date, setDate] = useState(() => todayIST());
  const [cashAcct, setCashAcct] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [reqId, setReqId] = useState(() => newClientRequestId());

  const [actionHolding, setActionHolding] = useState<InvestmentSummaryRow | null>(null);
  const [actionKind, setActionKind] = useState<"buy" | "sell" | "dividend" | "valuation">(
    "valuation",
  );
  const [actQty, setActQty] = useState("");
  const [actAmt, setActAmt] = useState("");
  const [actPrice, setActPrice] = useState("");
  const [actDate, setActDate] = useState(() => todayIST());
  const [actCash, setActCash] = useState("");
  const [actNote, setActNote] = useState("");
  const [actErr, setActErr] = useState<string | null>(null);
  const [actReqId, setActReqId] = useState("");

  function openAdd() {
    if (!user) {
      openAuthModal("Sign in to track investments and net worth.");
      return;
    }
    setErr(null);
    setSymbol("");
    setName("");
    setQty("");
    setCost("");
    setPrice("");
    setDate(todayIST());
    setCashAcct("");
    setNote("");
    setReqId(newClientRequestId());
    setAddOpen(true);
  }

  function openAction(h: InvestmentSummaryRow, kind: typeof actionKind) {
    setActionHolding(h);
    setActionKind(kind);
    setActErr(null);
    setActQty("");
    setActAmt("");
    setActPrice(paiseToInputString(Number(h.current_price_paise ?? 0)));
    setActDate(todayIST());
    setActCash(assetAccounts[0]?.id ?? "");
    setActNote("");
    setActReqId(newClientRequestId());
  }

  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (createHolding.isPending) return;
    setErr(null);
    try {
      const qMicros = parseUnitsToMicros(qty);
      const costPaise = parseRupeesToPaise(cost, { allowZero: true });
      const pricePaise = parseRupeesToPaise(price, { allowZero: true });
      await createHolding.mutateAsync({
        symbol,
        name,
        assetKind,
        quantityMicros: qMicros,
        costBasisPaise: costPaise,
        currentPricePaise: pricePaise,
        occurredOn: date,
        cashAccountId: cashAcct || null,
        note: note || null,
        clientRequestId: reqId,
      });
      toast.success(`Added ${symbol.toUpperCase()}`);
      setAddOpen(false);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not add holding.");
    }
  }

  async function handleActionSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!actionHolding?.id || trade.isPending) return;
    setActErr(null);
    try {
      const qMicros =
        actionKind === "buy" || actionKind === "sell" ? parseUnitsToMicros(actQty) : 0;
      const amtPaise =
        actionKind === "valuation"
          ? 0
          : parseRupeesToPaise(actAmt, { allowZero: actionKind === "sell" });
      const pricePaise =
        actionKind === "dividend"
          ? 0
          : actPrice.trim()
            ? parseRupeesToPaise(actPrice, { allowZero: true })
            : 0;
      if (
        (actionKind === "buy" || actionKind === "sell" || actionKind === "dividend") &&
        !actCash
      ) {
        if (actionKind === "dividend") {
          throw new Error("Pick the bank or cash account receiving this dividend.");
        }
      }
      await trade.mutateAsync({
        holdingId: actionHolding.id,
        eventKind: actionKind,
        occurredOn: actDate,
        quantityMicros: qMicros,
        amountPaise: amtPaise,
        unitPricePaise: pricePaise,
        cashAccountId: actionKind === "valuation" ? null : actCash || null,
        note: actNote || null,
        clientRequestId: actReqId,
      });
      toast.success(
        actionKind === "valuation"
          ? "Valuation updated"
          : actionKind === "dividend"
            ? "Dividend recorded"
            : actionKind === "buy"
              ? "Purchase recorded"
              : "Sale recorded",
      );
      setActionHolding(null);
    } catch (e2) {
      setActErr(e2 instanceof Error ? e2.message : "Could not save event.");
    }
  }

  const mvTotal = Number(cnw?.investment_market_value_paise ?? 0);
  const costTotal = Number(cnw?.investment_cost_basis_paise ?? 0);
  const gainTotal = Number(cnw?.investment_unrealized_gain_paise ?? 0);
  const completeNetWorth = Number(cnw?.complete_net_worth_paise ?? 0);

  return (
    <div className="space-y-6 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle
          title="Investments & net worth"
          subtitle="Manual holdings, buys, sells, dividends, and user-entered valuations — zero live market APIs."
        />
        <button
          type="button"
          onClick={openAdd}
          className="press inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-medium text-primary-foreground"
        >
          <Plus className="size-3.5" />
          Add holding
        </button>
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="pastel-blue flex min-h-[122px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Complete net worth</p>
          <div>
            <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular-nums">
              {formatPaise(completeNetWorth)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">Cash + inv + rec − debt</p>
          </div>
        </div>
        <div className="pastel-lavender flex min-h-[122px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Portfolio value</p>
          <div>
            <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular-nums">
              {formatPaise(mvTotal)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">Manual valuation</p>
          </div>
        </div>
        <div className="pastel-cream flex min-h-[122px] flex-col justify-between rounded-[20px] p-4">
          <p className="pastel-sub text-[13px] font-medium">Invested cost</p>
          <div>
            <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular-nums">
              {formatPaise(costTotal)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">Cost basis</p>
          </div>
        </div>
        <div
          className={cn(
            "flex min-h-[122px] flex-col justify-between rounded-[20px] p-4",
            gainTotal < 0 ? "pastel-peach" : "pastel-mint",
          )}
        >
          <p className="pastel-sub text-[13px] font-medium">Unrealized P&amp;L</p>
          <div>
            <p className="figure-xl text-[clamp(20px,4vw,26px)] leading-tight tabular-nums">
              {gainTotal > 0 ? "+" : ""}
              {formatPaise(gainTotal)}
            </p>
            <p className="pastel-sub mt-1 text-[12px]">Market − cost</p>
          </div>
        </div>
      </section>

      {isError ? (
        <QueryErrorBanner message="Couldn't load investments." onRetry={() => void refetch()} />
      ) : null}

      {isLoading ? (
        <PanelSkeleton rows={3} />
      ) : !user ? (
        <div className="panel p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Sign in to record manual investments and unlock Complete Net Worth.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Sign in to track investments.")}
            className="press mt-4 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            Sign in
          </button>
        </div>
      ) : holdings.length === 0 ? (
        <div className="panel flex flex-col items-center p-10 text-center">
          <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
            <TrendingUp className="size-6" />
          </div>
          <h2 className="mt-4 text-lg font-semibold">No holdings added yet</h2>
          <p className="mt-1.5 max-w-sm text-xs text-muted-foreground">
            Add stocks, mutual funds, ETFs, gold, FDs, or PPF/EPF with manual valuations. Buying
            transfers cash instead of inflating expenses.
          </p>
          <button
            type="button"
            onClick={openAdd}
            className="press mt-5 inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            <Plus className="size-4" />
            Add first holding
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {holdings.map((h) => {
            const mv = Number(h.market_value_paise ?? 0);
            const cb = Number(h.cost_basis_paise ?? 0);
            const gain = Number(h.unrealized_gain_paise ?? 0);
            const bps = Number(h.return_bps ?? 0);
            return (
              <div key={h.id} className="panel space-y-3 p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-primary/10 px-2 py-0.5 tabular text-xs font-semibold text-primary">
                        {h.symbol}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {INVESTMENT_KIND_LABEL[(h.asset_kind as InvestmentAssetKind) ?? "other"]}
                      </span>
                    </div>
                    <h3 className="mt-1 truncate text-base font-semibold">{h.name}</h3>
                    <p className="tabular text-[11px] text-muted-foreground">
                      {formatMicrosToUnits(Number(h.quantity_micros ?? 0))} units · Price{" "}
                      {formatPaise(Number(h.current_price_paise ?? 0))}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular text-lg font-semibold tabular-nums">{formatPaise(mv)}</p>
                    <p
                      className={cn(
                        "tabular text-[11px] tabular-nums",
                        gain > 0 ? "text-good" : gain < 0 ? "text-bad" : "text-muted-foreground",
                      )}
                    >
                      {gain > 0 ? "+" : ""}
                      {formatPaise(gain)} ({formatReturnPct(bps)})
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap justify-between gap-2 rounded-xl bg-muted/35 px-3 py-2 text-[11px] text-muted-foreground">
                  <span>Cost: {formatPaise(cb)}</span>
                  <span>Valued: {h.last_valued_on}</span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => openAction(h, "valuation")}
                    className="press inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground"
                  >
                    <RefreshCw className="size-3" />
                    Update price
                  </button>
                  <button
                    type="button"
                    onClick={() => openAction(h, "buy")}
                    className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs hover:bg-muted"
                  >
                    <ArrowUpRight className="size-3" />
                    Buy
                  </button>
                  <button
                    type="button"
                    onClick={() => openAction(h, "sell")}
                    className="press inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs hover:bg-muted"
                  >
                    <ArrowDownLeft className="size-3" />
                    Sell
                  </button>
                  <button
                    type="button"
                    onClick={() => openAction(h, "dividend")}
                    className="press rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs hover:bg-muted"
                  >
                    Dividend
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add investment holding</DialogTitle>
            <DialogDescription>
              Leave bank account blank for an existing opening holding, or select a bank account to
              transfer cash now.
            </DialogDescription>
          </DialogHeader>
          {err ? (
            <div
              role="alert"
              className="rounded-xl border border-bad/40 bg-bad/5 px-3 py-2 text-xs text-bad"
            >
              {err}
            </div>
          ) : null}
          <form onSubmit={handleAddSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="inv-sym" className="label-meta mb-1 block text-muted-foreground">
                  Symbol / code
                </label>
                <input
                  id="inv-sym"
                  type="text"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  placeholder="NIFTYBEES"
                  maxLength={32}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                />
              </div>
              <div>
                <label htmlFor="inv-kind" className="label-meta mb-1 block text-muted-foreground">
                  Type
                </label>
                <select
                  id="inv-kind"
                  value={assetKind}
                  onChange={(e) => setAssetKind(e.target.value as InvestmentAssetKind)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                >
                  {(Object.keys(INVESTMENT_KIND_LABEL) as InvestmentAssetKind[]).map((k) => (
                    <option key={k} value={k}>
                      {INVESTMENT_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="inv-name" className="label-meta mb-1 block text-muted-foreground">
                Name
              </label>
              <input
                id="inv-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nippon Nifty 50 ETF"
                maxLength={120}
                required
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="inv-qty" className="label-meta mb-1 block text-muted-foreground">
                  Units
                </label>
                <input
                  id="inv-qty"
                  type="text"
                  inputMode="decimal"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  placeholder="100"
                  required
                  className="w-full rounded-xl border border-input bg-surface px-2.5 py-2 tabular text-sm outline-none"
                />
              </div>
              <div>
                <label htmlFor="inv-cost" className="label-meta mb-1 block text-muted-foreground">
                  Total cost (₹)
                </label>
                <input
                  id="inv-cost"
                  type="text"
                  inputMode="decimal"
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                  placeholder="10000"
                  required
                  className="w-full rounded-xl border border-input bg-surface px-2.5 py-2 tabular text-sm outline-none"
                />
              </div>
              <div>
                <label htmlFor="inv-price" className="label-meta mb-1 block text-muted-foreground">
                  Price / unit (₹)
                </label>
                <input
                  id="inv-price"
                  type="text"
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="100"
                  required
                  className="w-full rounded-xl border border-input bg-surface px-2.5 py-2 tabular text-sm outline-none"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="inv-cash" className="label-meta mb-1 block text-muted-foreground">
                  Pay from (opt.)
                </label>
                <select
                  id="inv-cash"
                  value={cashAcct}
                  onChange={(e) => setCashAcct(e.target.value)}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                >
                  <option value="">Existing opening holding</option>
                  {assetAccounts.map((a) => (
                    <option key={a.id} value={a.id!}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inv-date" className="label-meta mb-1 block text-muted-foreground">
                  Date (IST)
                </label>
                <input
                  id="inv-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                />
              </div>
            </div>
            <div>
              <label htmlFor="inv-note" className="label-meta mb-1 block text-muted-foreground">
                Note (optional)
              </label>
              <input
                id="inv-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={280}
                className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
              />
            </div>
            <DialogFooter>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="press rounded-xl border border-border px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createHolding.isPending}
                className="press rounded-xl bg-primary px-5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                {createHolding.isPending ? "Saving..." : "Save holding"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(actionHolding)} onOpenChange={(o) => !o && setActionHolding(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {actionKind === "valuation"
                ? "Update price"
                : actionKind === "buy"
                  ? "Buy more"
                  : actionKind === "sell"
                    ? "Sell units"
                    : "Record dividend"}{" "}
              · {actionHolding?.symbol}
            </DialogTitle>
            <DialogDescription>
              {actionKind === "valuation"
                ? "Valuations update Complete Net Worth only — never counted as income or expense."
                : actionKind === "dividend"
                  ? "Posts income under Dividends & Interest."
                  : "Principal transfers stay separate from expenses; realized profit/loss posts accurately."}
            </DialogDescription>
          </DialogHeader>
          {actErr ? (
            <div
              role="alert"
              className="rounded-xl border border-bad/40 bg-bad/5 px-3 py-2 text-xs text-bad"
            >
              {actErr}
            </div>
          ) : null}
          <form onSubmit={handleActionSubmit} className="space-y-3">
            {actionKind === "buy" || actionKind === "sell" ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ia-qty" className="label-meta mb-1 block text-muted-foreground">
                    Units
                  </label>
                  <input
                    id="ia-qty"
                    type="text"
                    inputMode="decimal"
                    value={actQty}
                    onChange={(e) => setActQty(e.target.value)}
                    required
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ia-amt" className="label-meta mb-1 block text-muted-foreground">
                    {actionKind === "buy" ? "Total cost (₹)" : "Sale proceeds (₹)"}
                  </label>
                  <input
                    id="ia-amt"
                    type="text"
                    inputMode="decimal"
                    value={actAmt}
                    onChange={(e) => setActAmt(e.target.value)}
                    required
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                  />
                </div>
              </div>
            ) : null}

            {actionKind === "dividend" ? (
              <div>
                <label htmlFor="ia-div" className="label-meta mb-1 block text-muted-foreground">
                  Dividend amount (₹)
                </label>
                <input
                  id="ia-div"
                  type="text"
                  inputMode="decimal"
                  value={actAmt}
                  onChange={(e) => setActAmt(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                />
              </div>
            ) : null}

            {actionKind !== "dividend" ? (
              <div>
                <label htmlFor="ia-price" className="label-meta mb-1 block text-muted-foreground">
                  Current price / unit (₹)
                </label>
                <input
                  id="ia-price"
                  type="text"
                  inputMode="decimal"
                  value={actPrice}
                  onChange={(e) => setActPrice(e.target.value)}
                  required={actionKind === "valuation"}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 tabular text-sm outline-none"
                />
              </div>
            ) : null}

            {actionKind !== "valuation" ? (
              <div>
                <label htmlFor="ia-cash" className="label-meta mb-1 block text-muted-foreground">
                  {actionKind === "buy" ? "Pay from account" : "Deposit to account"}
                </label>
                <select
                  id="ia-cash"
                  value={actCash}
                  onChange={(e) => setActCash(e.target.value)}
                  required={actionKind === "dividend"}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                >
                  {actionKind !== "dividend" ? <option value="">None (cost only)</option> : null}
                  {assetAccounts.map((a) => (
                    <option key={a.id} value={a.id!}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ia-date" className="label-meta mb-1 block text-muted-foreground">
                  Date (IST)
                </label>
                <input
                  id="ia-date"
                  type="date"
                  value={actDate}
                  onChange={(e) => setActDate(e.target.value)}
                  required
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                />
              </div>
              <div>
                <label htmlFor="ia-note" className="label-meta mb-1 block text-muted-foreground">
                  Note (opt.)
                </label>
                <input
                  id="ia-note"
                  type="text"
                  value={actNote}
                  onChange={(e) => setActNote(e.target.value)}
                  maxLength={280}
                  className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                />
              </div>
            </div>

            <DialogFooter>
              <button
                type="button"
                onClick={() => setActionHolding(null)}
                className="press rounded-xl border border-border px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={trade.isPending}
                className="press rounded-xl bg-primary px-5 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                {trade.isPending ? "Saving..." : "Confirm"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
