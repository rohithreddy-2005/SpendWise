import { describe, expect, it } from "vitest";
import {
  computeWishlistSavings,
  sortWishlistItems,
  type WishlistItem,
  type WishlistPriority,
} from "@/lib/spendwise";

describe("Wishlist monthly-saving math and edge cases", () => {
  const refDate = new Date("2026-10-16T12:00:00Z");

  it("calculates progress percentage and still needed accurately", () => {
    // 50% funded
    const res = computeWishlistSavings(10000, 5000, "2026-12-16", refDate);
    expect(res.stillNeeded).toBe(5000);
    expect(res.progressPct).toBe(50);
    expect(res.isPast).toBe(false);
    expect(res.isLessThanOneMonth).toBe(false);
    expect(res.monthsLeft).toBe(2);
    expect(res.monthlySaving).toBe(2500);
  });

  it("handles zero price and zero saved without division by zero", () => {
    const res = computeWishlistSavings(0, 0, null, refDate);
    expect(res.stillNeeded).toBe(0);
    expect(res.progressPct).toBe(100);
    expect(res.monthsLeft).toBeNull();
    expect(res.monthlySaving).toBeNull();
  });

  it("handles negative numbers safely by clamping to 0", () => {
    const res = computeWishlistSavings(-100, -50, null, refDate);
    expect(res.price).toBe(0);
    expect(res.savedAmount).toBe(0);
    expect(res.stillNeeded).toBe(0);
    expect(res.progressPct).toBe(100);
  });

  it("handles items with no target date", () => {
    const res = computeWishlistSavings(8000, 2000, null, refDate);
    expect(res.stillNeeded).toBe(6000);
    expect(res.progressPct).toBe(25);
    expect(res.targetDate).toBeNull();
    expect(res.isPast).toBe(false);
    expect(res.isLessThanOneMonth).toBe(false);
    expect(res.monthsLeft).toBeNull();
    expect(res.monthlySaving).toBeNull();
  });

  it("handles items where saved amount exceeds the target price", () => {
    const res = computeWishlistSavings(5000, 7000, "2026-12-31", refDate);
    expect(res.stillNeeded).toBe(0);
    expect(res.progressPct).toBe(100);
    expect(res.monthlySaving).toBe(0);
  });

  it("handles past target dates (targetDate < refDate)", () => {
    // Yesterday
    const resYesterday = computeWishlistSavings(10000, 3000, "2026-10-15", refDate);
    expect(resYesterday.isPast).toBe(true);
    expect(resYesterday.isLessThanOneMonth).toBe(false);
    expect(resYesterday.monthsLeft).toBe(0);
    expect(resYesterday.stillNeeded).toBe(7000);
    expect(resYesterday.monthlySaving).toBe(7000);

    // Two months ago
    const resPast = computeWishlistSavings(5000, 1000, "2026-08-01", refDate);
    expect(resPast.isPast).toBe(true);
    expect(resPast.monthsLeft).toBe(0);
    expect(resPast.monthlySaving).toBe(4000);
  });

  it("handles less than one month left (within 30 days or today)", () => {
    // Today
    const resToday = computeWishlistSavings(10000, 2000, "2026-10-16", refDate);
    expect(resToday.isPast).toBe(false);
    expect(resToday.isLessThanOneMonth).toBe(true);
    expect(resToday.monthsLeft).toBe(1);
    expect(resToday.monthlySaving).toBe(8000);

    // 10 days away
    const res10Days = computeWishlistSavings(10000, 2000, "2026-10-26", refDate);
    expect(res10Days.isPast).toBe(false);
    expect(res10Days.isLessThanOneMonth).toBe(true);
    expect(res10Days.monthsLeft).toBe(1);
    expect(res10Days.monthlySaving).toBe(8000);

    // Exactly 30 days away (2026-11-15)
    const res30Days = computeWishlistSavings(6000, 1000, "2026-11-15", refDate);
    expect(res30Days.isPast).toBe(false);
    expect(res30Days.isLessThanOneMonth).toBe(true);
    expect(res30Days.monthsLeft).toBe(1);
    expect(res30Days.monthlySaving).toBe(5000);
  });

  it("handles multi-month horizons and rounds up monthly savings", () => {
    // 3 months away (90 days): 2027-01-14
    // 7000 still needed / 3 months = 2333.33 => ceil to 2334
    const res3Mo = computeWishlistSavings(10000, 3000, "2027-01-14", refDate);
    expect(res3Mo.isPast).toBe(false);
    expect(res3Mo.isLessThanOneMonth).toBe(false);
    expect(res3Mo.monthsLeft).toBe(3);
    expect(res3Mo.monthlySaving).toBe(2334);
    // 2334 * 3 = 7002 >= 7000 (ensures full coverage)
    expect(res3Mo.monthlySaving! * res3Mo.monthsLeft!).toBeGreaterThanOrEqual(res3Mo.stillNeeded);
  });

  it("handles cross-year targets properly", () => {
    // Target 6 months into 2027: 2027-04-16
    const resNextYear = computeWishlistSavings(30000, 6000, "2027-04-16", refDate);
    expect(resNextYear.isPast).toBe(false);
    expect(resNextYear.monthsLeft).toBe(6);
    expect(resNextYear.monthlySaving).toBe(4000);
  });
});

describe("Wishlist item priority and target date sorting", () => {
  it("sorts strictly by priority (high > medium > low)", () => {
    const items = [
      { id: "1", priority: "low", target_date: null, created_at: "2026-10-01" },
      { id: "2", priority: "high", target_date: null, created_at: "2026-10-02" },
      { id: "3", priority: "medium", target_date: null, created_at: "2026-10-03" },
    ];
    const sorted = sortWishlistItems(items);
    expect(sorted.map((i) => i.id)).toEqual(["2", "3", "1"]);
  });

  it("sorts by earlier target date when priorities are identical", () => {
    const items = [
      { id: "1", priority: "high", target_date: "2026-12-01", created_at: "2026-10-01" },
      { id: "2", priority: "high", target_date: "2026-11-01", created_at: "2026-10-02" },
      { id: "3", priority: "high", target_date: null, created_at: "2026-10-03" },
    ];
    const sorted = sortWishlistItems(items);
    // 2 (Nov) comes before 1 (Dec), items without target date come last
    expect(sorted.map((i) => i.id)).toEqual(["2", "1", "3"]);
  });

  it("sorts by newest created_at when priority and target date status are identical", () => {
    const items = [
      { id: "old", priority: "medium", target_date: null, created_at: "2026-10-01T10:00:00Z" },
      { id: "new", priority: "medium", target_date: null, created_at: "2026-10-05T10:00:00Z" },
    ];
    const sorted = sortWishlistItems(items);
    expect(sorted.map((i) => i.id)).toEqual(["new", "old"]);
  });
});
