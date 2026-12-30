/**
 * Pure RFC-4180 CSV parser, Indian bank date/column detector, exact-paise mapper,
 * and deterministic idempotency key generator for Phase 3C CSV Bank Statement Import.
 * Zero automatic bank sync and zero floating-point math.
 */

import { parseRupeesToPaise } from "@/lib/money";

export type CsvColumnMapping = {
  dateCol: number;
  titleCol: number;
  amountCol: number | null;
  debitCol: number | null;
  creditCol: number | null;
};

export type ParsedCsvRow = {
  rowIndex: number;
  date: string;
  title: string;
  txType: "expense" | "income";
  amountPaise: number;
  clientRequestId: string;
};

const MONTH_MAP: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

/** Parse RFC-4180 CSV text (handles BOM, CRLF/LF, quoted fields, escaped quotes). */
export function parseCsvMatrix(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && text[i + 1] === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

export function detectCsvMapping(headers: string[]): CsvColumnMapping {
  const norm = headers.map((h) =>
    h
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim(),
  );
  const find = (patterns: RegExp[]): number =>
    norm.findIndex((h) => patterns.some((re) => re.test(h)));

  const dateCol = Math.max(0, find([/txn date/, /transaction date/, /value date/, /^date$/]));
  const titleCol = Math.max(
    0,
    find([/narration/, /description/, /particulars/, /remarks/, /merchant/, /title/]),
  );
  const debitColRaw = find([/debit/, /withdrawal/, /\bdr\b/]);
  const creditColRaw = find([/credit/, /deposit/, /\bcr\b/]);
  const amountColRaw = find([/^amount$/, /txn amount/, /transaction amount/]);

  const hasSplit = debitColRaw >= 0 || creditColRaw >= 0;
  return {
    dateCol,
    titleCol,
    amountCol: hasSplit ? null : amountColRaw >= 0 ? amountColRaw : null,
    debitCol: debitColRaw >= 0 ? debitColRaw : null,
    creditCol: creditColRaw >= 0 ? creditColRaw : null,
  };
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function formatValidatedDate(year: number, month: number, day: number): string | null {
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Normalize common Indian & ISO bank date formats to validated YYYY-MM-DD calendar dates. */
export function normalizeStatementDate(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) {
    return formatValidatedDate(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) {
    return formatValidatedDate(Number(m[3]), Number(m[2]), Number(m[1]));
  }
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2})$/.exec(s);
  if (m) {
    const yy = Number(m[3]);
    const year = yy >= 70 ? 1900 + yy : 2000 + yy;
    return formatValidatedDate(year, Number(m[2]), Number(m[1]));
  }
  m = /^(\d{1,2})[\s/-]([A-Za-z]{3})[\s/-](\d{4})$/.exec(s);
  if (m) {
    const mo = MONTH_MAP[m[2]!.toLowerCase()];
    if (mo) {
      return formatValidatedDate(Number(m[3]), Number(mo), Number(m[1]));
    }
  }
  return null;
}

function stableHashHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c * 31;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function buildCsvRequestId(
  accountId: string,
  date: string,
  txType: "expense" | "income",
  amountPaise: number,
  title: string,
  occurrenceIndex: number,
): string {
  const normTitle = title.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 80);
  const hash = stableHashHex(
    `${accountId}|${date}|${txType}|${amountPaise}|${normTitle}|${occurrenceIndex}`,
  );
  return `csv:${date}:${hash}`;
}

export function mapCsvRowsToEntries(
  dataRows: string[][],
  mapping: CsvColumnMapping,
  accountId: string,
): { entries: ParsedCsvRow[]; skipped: Array<{ rowIndex: number; reason: string }> } {
  const entries: ParsedCsvRow[] = [];
  const skipped: Array<{ rowIndex: number; reason: string }> = [];
  const seenCounts = new Map<string, number>();

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i]!;
    const rawDate = row[mapping.dateCol] ?? "";
    const date = normalizeStatementDate(rawDate);
    if (!date) {
      skipped.push({ rowIndex: i + 2, reason: `Unrecognized date "${rawDate}"` });
      continue;
    }

    const title =
      (row[mapping.titleCol] ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || "Bank entry";

    let txType: "expense" | "income" = "expense";
    let amountPaise = 0;

    try {
      if (mapping.amountCol !== null) {
        const rawAmt = row[mapping.amountCol] ?? "";
        const signed = parseRupeesToPaise(rawAmt, { allowZero: false, allowNegative: true });
        if (signed < 0) {
          txType = "expense";
          amountPaise = Math.abs(signed);
        } else {
          txType = "income";
          amountPaise = signed;
        }
      } else {
        const drRaw = mapping.debitCol !== null ? (row[mapping.debitCol] ?? "").trim() : "";
        const crRaw = mapping.creditCol !== null ? (row[mapping.creditCol] ?? "").trim() : "";
        const drVal = drRaw && drRaw !== "-" ? parseRupeesToPaise(drRaw, { allowZero: true }) : 0;
        const crVal = crRaw && crRaw !== "-" ? parseRupeesToPaise(crRaw, { allowZero: true }) : 0;
        if (drVal > 0 && crVal === 0) {
          txType = "expense";
          amountPaise = drVal;
        } else if (crVal > 0 && drVal === 0) {
          txType = "income";
          amountPaise = crVal;
        } else {
          skipped.push({ rowIndex: i + 2, reason: "Row has neither a valid debit nor credit" });
          continue;
        }
      }
    } catch (err) {
      skipped.push({
        rowIndex: i + 2,
        reason: err instanceof Error ? err.message : "Invalid amount",
      });
      continue;
    }

    const dupKey = `${date}|${txType}|${amountPaise}|${title.toLowerCase()}`;
    const occ = seenCounts.get(dupKey) ?? 0;
    seenCounts.set(dupKey, occ + 1);

    entries.push({
      rowIndex: i + 2,
      date,
      title,
      txType,
      amountPaise,
      clientRequestId: buildCsvRequestId(accountId, date, txType, amountPaise, title, occ),
    });
  }

  return { entries, skipped };
}
