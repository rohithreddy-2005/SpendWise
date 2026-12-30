import { describe, expect, it } from "vitest";
import {
  detectCsvMapping,
  mapCsvRowsToEntries,
  normalizeStatementDate,
  parseCsvMatrix,
} from "@/lib/csv-import";

describe("Phase 3C CSV bank statement parser & mapper", () => {
  it("parses RFC-4180 CSV with BOM, quoted commas, and escaped quotes", () => {
    const raw =
      '\uFEFFDate,Narration,Debit,Credit\r\n"15/12/2026","UPI, ""Swiggy""",450.50,\r\n16-Dec-2026,Salary Credit,,30000\r\n';
    const matrix = parseCsvMatrix(raw);
    expect(matrix).toHaveLength(3);
    expect(matrix[1]).toEqual(["15/12/2026", 'UPI, "Swiggy"', "450.50", ""]);
  });

  it("auto-detects Indian bank debit/credit headers and normalizes date formats", () => {
    expect(normalizeStatementDate("2026-12-15")).toBe("2026-12-15");
    expect(normalizeStatementDate("15/12/2026")).toBe("2026-12-15");
    expect(normalizeStatementDate("15-12-26")).toBe("2026-12-15");
    expect(normalizeStatementDate("15-Dec-2026")).toBe("2026-12-15");
    expect(normalizeStatementDate("not-a-date")).toBeNull();

    const mapping = detectCsvMapping(["Txn Date", "Particulars", "Withdrawal Amt", "Deposit Amt"]);
    expect(mapping).toEqual({
      dateCol: 0,
      titleCol: 1,
      amountCol: null,
      debitCol: 2,
      creditCol: 3,
    });
  });

  it("maps debit/credit rows to exact paise with deterministic idempotency keys", () => {
    const mapping = { dateCol: 0, titleCol: 1, amountCol: null, debitCol: 2, creditCol: 3 };
    const rows = [
      ["15/12/2026", "Coffee", "250.25", ""],
      ["15/12/2026", "Coffee", "250.25", ""], // second identical purchase same day gets distinct occurrence index!
      ["16/12/2026", "Refund/Salary", "", "1,500.00"],
      ["bad", "Broken row", "100", ""],
    ];
    const res = mapCsvRowsToEntries(rows, mapping, "acct-1");
    expect(res.entries).toHaveLength(3);
    expect(res.skipped).toHaveLength(1);
    expect(res.entries[0]?.txType).toBe("expense");
    expect(res.entries[0]?.amountPaise).toBe(25_025);
    expect(res.entries[1]?.clientRequestId).not.toBe(res.entries[0]?.clientRequestId);
    expect(res.entries[2]?.txType).toBe("income");
    expect(res.entries[2]?.amountPaise).toBe(150_000);

    // Re-parsing exact same file yields exact same clientRequestIds (safe re-import!)
    const retry = mapCsvRowsToEntries(rows, mapping, "acct-1");
    expect(retry.entries.map((e) => e.clientRequestId)).toEqual(
      res.entries.map((e) => e.clientRequestId),
    );
  });
});
