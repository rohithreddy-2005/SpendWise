import { describe, expect, it } from "vitest";
import {
  formatPaise,
  paiseToInputString,
  parseRupeesToPaise,
  sumPaise,
  todayIST,
} from "@/lib/money";

describe("Exact integer-paise monetary utilities", () => {
  it("parses exact INR strings without floating-point errors", () => {
    expect(parseRupeesToPaise("100")).toBe(10000);
    expect(parseRupeesToPaise("100.5")).toBe(10050);
    expect(parseRupeesToPaise("0.1")).toBe(10);
    expect(parseRupeesToPaise("0.2")).toBe(20);
    expect(sumPaise([parseRupeesToPaise("0.1"), parseRupeesToPaise("0.2")])).toBe(30);
    expect(parseRupeesToPaise("₹1,23,456.78")).toBe(12345678);
    expect(parseRupeesToPaise("19.99")).toBe(1999);
    expect(parseRupeesToPaise("0", { allowZero: true })).toBe(0);
    expect(parseRupeesToPaise("-500.25", { allowNegative: true })).toBe(-50025);
  });

  it("rejects invalid, negative, zero (default), >2 decimal, and overflowing amounts", () => {
    expect(() => parseRupeesToPaise("")).toThrow();
    expect(() => parseRupeesToPaise("0")).toThrow();
    expect(() => parseRupeesToPaise("-1")).toThrow();
    expect(() => parseRupeesToPaise("12.345")).toThrow();
    expect(() => parseRupeesToPaise("abc")).toThrow();
    expect(() => parseRupeesToPaise("10000000000")).toThrow();
  });

  it("formats paise cleanly using Indian en-IN grouping", () => {
    expect(formatPaise(3750000)).toBe("₹37,500");
    expect(formatPaise(280000)).toBe("₹2,800");
    expect(formatPaise(4030000)).toBe("₹40,300");
    expect(formatPaise(12345678)).toBe("₹1,23,456.78");
    expect(formatPaise(-50050)).toBe("-₹500.50");
    expect(paiseToInputString(125000)).toBe("1250");
    expect(paiseToInputString(125050)).toBe("1250.50");
    expect(paiseToInputString(-5000)).toBe("-50");
  });

  it("reproduces the mandatory Phase 2A/2B accounting scenario exactly", () => {
    const bankOpen = parseRupeesToPaise("10000");
    const cashOpen = parseRupeesToPaise("1000");
    const salary = parseRupeesToPaise("30000");
    const bankExpense = parseRupeesToPaise("500");
    const transfer = parseRupeesToPaise("2000");
    const cashExpense = parseRupeesToPaise("200");

    const bankBalance = sumPaise([bankOpen, salary, -bankExpense, -transfer]);
    const cashBalance = sumPaise([cashOpen, transfer, -cashExpense]);
    const totalAvailable = sumPaise([bankBalance, cashBalance]);
    const monthlyIncome = salary;
    const monthlyExpenses = sumPaise([bankExpense, cashExpense]);
    const monthlySurplus = monthlyIncome - monthlyExpenses;

    expect(bankBalance).toBe(3750000);
    expect(cashBalance).toBe(280000);
    expect(totalAvailable).toBe(4030000);
    expect(monthlyIncome).toBe(3000000);
    expect(monthlyExpenses).toBe(70000);
    expect(monthlySurplus).toBe(2930000);
  });

  it("computes IST business date accurately across UTC midnight boundary", () => {
    // 2026-12-14T20:00:00Z is 2026-12-15 01:30 IST
    expect(todayIST(new Date("2026-12-14T20:00:00Z"))).toBe("2026-12-15");
    // 2026-12-14T18:00:00Z is 2026-12-14 23:30 IST
    expect(todayIST(new Date("2026-12-14T18:00:00Z"))).toBe("2026-12-14");
  });
});
