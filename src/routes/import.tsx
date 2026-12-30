import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageTitle } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import {
  detectCsvMapping,
  mapCsvRowsToEntries,
  parseCsvMatrix,
  type CsvColumnMapping,
} from "@/lib/csv-import";
import { useCategories } from "@/lib/data";
import {
  isAssetAccount,
  isSpendAccount,
  useAccounts,
  useIncomeSources,
  useLedgerTransactions,
  useRecordTransaction,
} from "@/lib/ledger";
import { formatPaise } from "@/lib/money";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/import")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Import CSV Statement — SpendItWise" },
      {
        name: "description",
        content:
          "Import bank or credit card CSV statements privately in your browser with preview and duplicate protection.",
      },
    ],
  }),
  component: () => (
    <AppShell title="Import CSV">
      <ImportCsvPage />
    </AppShell>
  ),
});

function ImportCsvPage() {
  const { user, openAuthModal } = useSession();
  const { data: accounts = [] } = useAccounts(user?.id);
  const { data: categories = [] } = useCategories();
  const { data: incomeSources = [] } = useIncomeSources(user?.id);
  const { data: existingTx = [] } = useLedgerTransactions(user?.id, { status: "all", limit: 500 });
  const recordTx = useRecordTransaction();

  const activeSpendAccounts = useMemo(
    () => accounts.filter((a) => a.status === "active" && a.id && isSpendAccount(a)),
    [accounts],
  );

  const [headers, setHeaders] = useState<string[]>([]);
  const [dataRows, setDataRows] = useState<string[][]>([]);
  const [fileName, setFileName] = useState("");
  const [mapping, setMapping] = useState<CsvColumnMapping>({
    dateCol: 0,
    titleCol: 1,
    amountCol: null,
    debitCol: 2,
    creditCol: 3,
  });
  const [accountId, setAccountId] = useState("");
  const [expenseCatId, setExpenseCatId] = useState("");
  const [incomeSrcId, setIncomeSrcId] = useState("");
  const [deselected, setDeselected] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{
    imported: number;
    skippedDup: number;
    failed: number;
    firstError?: string | null;
  } | null>(null);

  const targetAccount =
    activeSpendAccounts.find((a) => a.id === accountId) ?? activeSpendAccounts[0];
  const resolvedAcctId = targetAccount?.id ?? "";
  const resolvedCatId = expenseCatId || categories[0]?.id || "";
  const resolvedSrcId = incomeSrcId || incomeSources[0]?.id || "";
  const isCardTarget = targetAccount ? !isAssetAccount(targetAccount) : false;

  const existingReqIds = useMemo(
    () => new Set(existingTx.map((t) => t.client_request_id).filter(Boolean) as string[]),
    [existingTx],
  );

  const parsed = useMemo(() => {
    if (!dataRows.length || !resolvedAcctId) return { entries: [], skipped: [] };
    return mapCsvRowsToEntries(dataRows, mapping, resolvedAcctId);
  }, [dataRows, mapping, resolvedAcctId]);

  const toImport = useMemo(
    () =>
      parsed.entries.filter(
        (e) =>
          !deselected.has(e.clientRequestId) &&
          !existingReqIds.has(e.clientRequestId) &&
          !(isCardTarget && e.txType === "income"),
      ),
    [parsed.entries, deselected, existingReqIds, isCardTarget],
  );

  async function handleFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Please choose a CSV file under 5 MB.");
      return;
    }
    const text = await file.text();
    const matrix = parseCsvMatrix(text);
    if (matrix.length < 2) {
      toast.error("CSV must contain a header row and at least one transaction row.");
      return;
    }
    const hdr = matrix[0]!;
    setHeaders(hdr);
    setDataRows(matrix.slice(1, 501));
    setFileName(file.name);
    setMapping(detectCsvMapping(hdr));
    setDeselected(new Set());
    setResult(null);
    if (!accountId && activeSpendAccounts[0]?.id) setAccountId(activeSpendAccounts[0].id);
  }

  async function handleImport() {
    if (!user) {
      openAuthModal("Sign in to import transactions.");
      return;
    }
    if (!resolvedAcctId) {
      toast.error("Create an account first.");
      return;
    }
    if (toImport.length === 0) return;

    setImporting(true);
    let imported = 0;
    let skippedDup = 0;
    let failed = 0;
    let firstError: string | null = null;

    for (const row of toImport) {
      try {
        await recordTx.mutateAsync({
          txType: row.txType,
          amountPaise: row.amountPaise,
          occurredOn: row.date,
          title: row.title,
          accountId: resolvedAcctId,
          expenseCategoryId: row.txType === "expense" ? resolvedCatId : null,
          incomeSourceId: row.txType === "income" ? resolvedSrcId : null,
          clientRequestId: row.clientRequestId,
          note: `Imported from ${fileName}`,
        });
        imported++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (msg.toLowerCase().includes("idempotency")) skippedDup++;
        else {
          failed++;
          if (!firstError && msg) firstError = msg;
        }
      }
    }

    setImporting(false);
    setResult({ imported, skippedDup, failed, firstError });
    toast.success(`Imported ${imported} transaction(s)${failed > 0 ? ` (${failed} failed)` : ""}`);
  }

  return (
    <div className="space-y-6 pb-6">
      <PageTitle
        title="Import CSV statement"
        subtitle="Parsed 100% locally in your browser. Zero bank passwords, zero auto-sync, and deterministic duplicate protection."
      />

      {!user ? (
        <div className="panel p-8 text-center">
          <p className="text-sm text-muted-foreground">
            Sign in to import bank or credit card CSV statements into your unified ledger.
          </p>
          <button
            type="button"
            onClick={() => openAuthModal("Sign in to import CSV statements.")}
            className="press mt-4 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
          >
            Sign in
          </button>
        </div>
      ) : (
        <>
          <section className="panel space-y-4 p-5">
            <label
              htmlFor="csv-file-input"
              className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-muted/20 px-6 py-8 text-center transition-colors hover:border-primary/50 hover:bg-primary/5"
            >
              <Upload className="size-6 text-primary" />
              <p className="mt-2 text-sm font-medium">
                {fileName ? `Loaded: ${fileName} (${dataRows.length} rows)` : "Choose a CSV file"}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Up to 500 rows / 5 MB. Accepted date formats: DD/MM/YYYY, DD-MM-YYYY, DD-Mon-YYYY,
                YYYY-MM-DD.
              </p>
              <input
                id="csv-file-input"
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => void handleFile(e.target.files?.[0])}
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
              <span>Not sure how your bank formats columns?</span>
              <button
                type="button"
                onClick={() => {
                  const sample = [
                    "Date,Narration,Debit,Credit",
                    "15/12/2026,Lunch bowl,180.00,",
                    "16-Dec-2026,Salary credit,,30000.00",
                    "2026-12-17,Metro card recharge,500.00,",
                  ].join("\n");
                  const blob = new Blob([sample], { type: "text/csv;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "spenditwise-sample-statement.csv";
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="press inline-flex min-h-10 items-center rounded-full border border-border bg-surface px-4 text-[12px] font-medium text-foreground hover:bg-muted"
              >
                Download sample CSV
              </button>
            </div>

            {headers.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="imp-acct" className="label-meta mb-1 block text-muted-foreground">
                    Target account
                  </label>
                  <select
                    id="imp-acct"
                    value={resolvedAcctId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                  >
                    {activeSpendAccounts.map((a) => (
                      <option key={a.id} value={a.id!}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="imp-cat" className="label-meta mb-1 block text-muted-foreground">
                    Default expense category
                  </label>
                  <select
                    id="imp-cat"
                    value={resolvedCatId}
                    onChange={(e) => setExpenseCatId(e.target.value)}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="imp-src" className="label-meta mb-1 block text-muted-foreground">
                    Default income source
                  </label>
                  <select
                    id="imp-src"
                    value={resolvedSrcId}
                    onChange={(e) => setIncomeSrcId(e.target.value)}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-sm outline-none"
                  >
                    {incomeSources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="imp-date" className="label-meta mb-1 block text-muted-foreground">
                    Date column
                  </label>
                  <select
                    id="imp-date"
                    value={mapping.dateCol}
                    onChange={(e) => setMapping({ ...mapping, dateCol: Number(e.target.value) })}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-xs outline-none"
                  >
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="imp-title"
                    className="label-meta mb-1 block text-muted-foreground"
                  >
                    Description column
                  </label>
                  <select
                    id="imp-title"
                    value={mapping.titleCol}
                    onChange={(e) => setMapping({ ...mapping, titleCol: Number(e.target.value) })}
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-xs outline-none"
                  >
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="imp-dr" className="label-meta mb-1 block text-muted-foreground">
                    Debit / Withdrawal column
                  </label>
                  <select
                    id="imp-dr"
                    value={mapping.debitCol ?? ""}
                    onChange={(e) =>
                      setMapping({
                        ...mapping,
                        amountCol: null,
                        debitCol: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-xs outline-none"
                  >
                    <option value="">None</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="imp-cr" className="label-meta mb-1 block text-muted-foreground">
                    Credit / Deposit column
                  </label>
                  <select
                    id="imp-cr"
                    value={mapping.creditCol ?? ""}
                    onChange={(e) =>
                      setMapping({
                        ...mapping,
                        amountCol: null,
                        creditCol: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-xs outline-none"
                  >
                    <option value="">None</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}
          </section>

          {result ? (
            <div className="panel flex flex-wrap items-center justify-between gap-3 border-good/40 bg-good/5 p-4 text-sm">
              <div className="flex items-center gap-2 text-good">
                <CheckCircle2 className="size-4" />
                <span>
                  Imported <strong>{result.imported}</strong> transaction(s)
                  {result.skippedDup > 0 ? ` · ${result.skippedDup} duplicates skipped` : ""}
                  {result.failed > 0 ? ` · ${result.failed} failed` : ""}
                  {result.firstError ? ` (${result.firstError})` : ""}
                </span>
              </div>
              <Link
                to="/transactions"
                className="text-xs font-semibold text-primary hover:underline"
              >
                View transactions →
              </Link>
            </div>
          ) : null}

          {parsed.entries.length > 0 ? (
            <section className="panel space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <FileSpreadsheet className="size-4 text-primary" />
                  <span>
                    <strong>{toImport.length}</strong> ready to import ·{" "}
                    {parsed.entries.length - toImport.length} duplicate/skipped
                  </span>
                </div>
                <button
                  type="button"
                  disabled={importing || toImport.length === 0 || !resolvedAcctId}
                  onClick={() => void handleImport()}
                  className="press rounded-xl bg-primary px-5 py-2 text-xs font-medium text-primary-foreground disabled:opacity-50"
                >
                  {importing ? "Importing…" : `Import ${toImport.length} row(s)`}
                </button>
              </div>

              <div className="max-h-96 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border">
                {parsed.entries.slice(0, 100).map((row) => {
                  const isDup = existingReqIds.has(row.clientRequestId);
                  const blockedCardInc = isCardTarget && row.txType === "income";
                  const checked = !deselected.has(row.clientRequestId) && !isDup && !blockedCardInc;
                  return (
                    <label
                      key={row.clientRequestId}
                      className={cn(
                        "flex items-center gap-3 px-3 py-2 text-xs",
                        (isDup || blockedCardInc) && "opacity-55",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isDup || blockedCardInc}
                        onChange={(e) => {
                          const next = new Set(deselected);
                          if (e.target.checked) next.delete(row.clientRequestId);
                          else next.add(row.clientRequestId);
                          setDeselected(next);
                        }}
                        className="size-3.5 rounded border-border text-primary"
                      />
                      <span className="w-20 shrink-0 tabular text-[11px] text-muted-foreground">
                        {row.date}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{row.title}</span>
                      {isDup ? (
                        <span className="rounded bg-warn/15 px-1.5 py-0.5 tabular text-[11px] text-warn">
                          Duplicate
                        </span>
                      ) : blockedCardInc ? (
                        <span className="rounded bg-muted px-1.5 py-0.5 tabular text-[11px]">
                          Use cashback
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          "shrink-0 tabular font-semibold tabular-nums",
                          row.txType === "income" && "text-good",
                        )}
                      >
                        {row.txType === "income" ? "+" : "-"}
                        {formatPaise(row.amountPaise)}
                      </span>
                    </label>
                  );
                })}
              </div>

              {parsed.skipped.length > 0 ? (
                <div className="flex items-start gap-2 rounded-xl bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-warn" />
                  <span>
                    {parsed.skipped.length} row(s) could not be parsed (e.g. Row{" "}
                    {parsed.skipped[0]?.rowIndex}: {parsed.skipped[0]?.reason}).
                  </span>
                </div>
              ) : null}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
