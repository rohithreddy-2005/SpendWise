import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENABLED_MODULES,
  normalizeModules,
  normalizePreferences,
  recommendModules,
} from "../src/lib/preferences";

describe("user preferences & module recommendations", () => {
  it("defaults all modules to enabled when raw preferences are missing or invalid", () => {
    expect(normalizeModules(null)).toEqual(DEFAULT_ENABLED_MODULES);
    expect(normalizeModules([])).toEqual(DEFAULT_ENABLED_MODULES);
    expect(normalizePreferences(undefined).enabled_modules).toEqual(DEFAULT_ENABLED_MODULES);
    expect(normalizePreferences({ lifestyle: "unknown_role" }).lifestyle).toBeNull();
  });

  it("preserves explicit boolean module overrides while filling missing keys with true", () => {
    expect(normalizeModules({ friends: false, rewards: false, bogus: false })).toEqual({
      ...DEFAULT_ENABLED_MODULES,
      friends: false,
      rewards: false,
    });
  });

  it("filters invalid goals and caps primary_goals at 8", () => {
    const out = normalizePreferences({
      onboarding_completed: true,
      lifestyle: "freelancer",
      primary_goals: [
        "track_expenses",
        "not_a_real_goal",
        "track_income",
        "manage_accounts",
        "stick_to_budget",
        "save_money",
        "plan_purchases",
        "social_accountability",
        "track_expenses",
        "save_money",
      ],
    });
    expect(out.onboarding_completed).toBe(true);
    expect(out.lifestyle).toBe("freelancer");
    expect(out.primary_goals).not.toContain("not_a_real_goal");
    expect(out.primary_goals.length).toBeLessThanOrEqual(8);
  });

  it("recommends tailored modules from goals without locking accounts or reports", () => {
    const rec = recommendModules(["stick_to_budget", "plan_purchases"], "professional");
    expect(rec.accounts).toBe(true);
    expect(rec.reports).toBe(true);
    expect(rec.budgets).toBe(true);
    expect(rec.insights).toBe(true);
    expect(rec.wishlist).toBe(true);
    expect(rec.friends).toBe(false);
    expect(rec.rewards).toBe(false);
  });

  it("keeps simple defaults when 'other' lifestyle is selected without extra goals", () => {
    const rec = recommendModules([], "other");
    expect(rec.accounts).toBe(true);
    expect(rec.reports).toBe(true);
    expect(rec.budgets).toBe(false);
    expect(rec.friends).toBe(false);
    expect(rec.rewards).toBe(false);
  });
});
