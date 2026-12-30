import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type ModuleKey =
  | "accounts"
  | "budgets"
  | "reports"
  | "wishlist"
  | "insights"
  | "friends"
  | "rewards"
  | "cards"
  | "loans"
  | "recurring"
  | "investments";

export type EnabledModules = Record<ModuleKey, boolean>;

export type LifestyleKey =
  "student" | "professional" | "freelancer" | "business" | "household" | "other";

export type GoalKey =
  | "track_expenses"
  | "track_income"
  | "stick_to_budget"
  | "save_money"
  | "manage_accounts"
  | "manage_cards"
  | "manage_loans"
  | "track_recurring"
  | "plan_purchases"
  | "social_accountability";

export type UserPreferences = {
  onboarding_completed: boolean;
  onboarding_dismissed: boolean;
  lifestyle: LifestyleKey | null;
  primary_goals: GoalKey[];
  enabled_modules: EnabledModules;
};

export const ALL_MODULE_KEYS: ModuleKey[] = [
  "accounts",
  "budgets",
  "reports",
  "wishlist",
  "insights",
  "friends",
  "rewards",
  "cards",
  "loans",
  "recurring",
  "investments",
];

export const DEFAULT_ENABLED_MODULES: EnabledModules = {
  accounts: true,
  budgets: true,
  reports: true,
  wishlist: true,
  insights: true,
  friends: true,
  rewards: true,
  cards: false,
  loans: false,
  recurring: false,
  investments: false,
};

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  onboarding_completed: false,
  onboarding_dismissed: false,
  lifestyle: null,
  primary_goals: [],
  enabled_modules: { ...DEFAULT_ENABLED_MODULES },
};

export const MODULE_META: Record<ModuleKey, { label: string; description: string }> = {
  accounts: {
    label: "Accounts & balances",
    description: "Track bank accounts, cash, wallets, transfers, and reconciliation.",
  },
  budgets: {
    label: "Budgets",
    description: "Set monthly spending limits per category with progress bars.",
  },
  reports: {
    label: "Reports & CSV exports",
    description: "Weekly and monthly net charts, breakdowns, and exports.",
  },
  wishlist: {
    label: "Plan to buy",
    description: "Track planned purchases and save toward goals guilt-free.",
  },
  insights: {
    label: "Insights",
    description: "Rule-based spending nudges, budget tips, and spending Q&A.",
  },
  friends: {
    label: "Friends & leaderboard",
    description: "Optional private social accountability with explicit sharing.",
  },
  rewards: {
    label: "Rewards & streaks",
    description: "Points, tiers, streaks, and milestone badges.",
  },
  cards: {
    label: "Credit cards",
    description: "Limits, utilization, billing cycles, statements, repayments, and cashback.",
  },
  loans: {
    label: "Loans, EMIs & debts",
    description: "Borrowed loans, EMI schedules, personal debts, and money owed to you.",
  },
  recurring: {
    label: "Recurring & calendar",
    description: "Recurring bills, salary, reminders, and unified due-date calendar.",
  },
  investments: {
    label: "Investments & net worth",
    description: "Manual holdings, trades, dividends, valuations, and complete net worth.",
  },
};

export const LIFESTYLE_OPTIONS: Array<{ key: LifestyleKey; label: string; hint: string }> = [
  { key: "student", label: "Student", hint: "Simple daily tracking, allowance & goals" },
  {
    key: "professional",
    label: "Working professional",
    hint: "Salary, budgets, reports & accounts",
  },
  {
    key: "freelancer",
    label: "Freelancer",
    hint: "Irregular income, multiple accounts & reports",
  },
  {
    key: "business",
    label: "Self-employed",
    hint: "Cash flow, accounts & category tracking",
  },
  { key: "household", label: "Household", hint: "Shared budget awareness & monthly plans" },
  { key: "other", label: "Just keeping it simple", hint: "Everyday expense tracking first" },
];

export const GOAL_OPTIONS: Array<{ key: GoalKey; label: string; hint: string }> = [
  { key: "track_expenses", label: "Know where my money goes", hint: "Everyday expense log" },
  { key: "track_income", label: "Track income & surplus", hint: "Monthly cash flow" },
  { key: "manage_accounts", label: "Manage bank & cash balances", hint: "Accounts & transfers" },
  {
    key: "manage_cards",
    label: "Track credit cards & bills",
    hint: "Limits, cycles & cashback",
  },
  {
    key: "manage_loans",
    label: "Track loans, EMIs & debts",
    hint: "Payables, lending & schedules",
  },
  {
    key: "track_recurring",
    label: "Automate bills & reminders",
    hint: "Recurring rules & calendar",
  },
  { key: "stick_to_budget", label: "Stick to monthly budgets", hint: "Category limits & alerts" },
  { key: "save_money", label: "Build saving habits", hint: "Streaks, tips & progress" },
  { key: "plan_purchases", label: "Plan big purchases", hint: "Wishlist & goal jars" },
  {
    key: "social_accountability",
    label: "Compare with friends",
    hint: "Optional private leaderboard",
  },
];

const VALID_LIFESTYLES = new Set<string>(LIFESTYLE_OPTIONS.map((o) => o.key));
const VALID_GOALS = new Set<string>(GOAL_OPTIONS.map((o) => o.key));

export function normalizeModules(raw: unknown): EnabledModules {
  const next: EnabledModules = { ...DEFAULT_ENABLED_MODULES };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return next;
  }
  const obj = raw as Record<string, unknown>;
  for (const key of ALL_MODULE_KEYS) {
    if (typeof obj[key] === "boolean") {
      next[key] = obj[key];
    }
  }
  return next;
}

export function normalizePreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== "object") {
    return {
      ...DEFAULT_USER_PREFERENCES,
      enabled_modules: { ...DEFAULT_ENABLED_MODULES },
    };
  }
  const r = raw as Record<string, unknown>;
  const lifestyle =
    typeof r["lifestyle"] === "string" && VALID_LIFESTYLES.has(r["lifestyle"])
      ? (r["lifestyle"] as LifestyleKey)
      : null;
  const primary_goals = Array.isArray(r["primary_goals"])
    ? r["primary_goals"]
        .filter((g): g is GoalKey => typeof g === "string" && VALID_GOALS.has(g))
        .slice(0, 8)
    : [];
  return {
    onboarding_completed: Boolean(r["onboarding_completed"]),
    onboarding_dismissed: Boolean(r["onboarding_dismissed"]),
    lifestyle,
    primary_goals,
    enabled_modules: normalizeModules(r["enabled_modules"]),
  };
}

/**
 * Recommends default module visibility from selected goals & optional lifestyle.
 * Users can override every single module freely — nothing is ever locked.
 */
export function recommendModules(goals: GoalKey[], lifestyle: LifestyleKey | null): EnabledModules {
  if (goals.length === 0 && !lifestyle) {
    return { ...DEFAULT_ENABLED_MODULES };
  }

  const base: EnabledModules = {
    accounts: true,
    budgets: false,
    reports: true,
    wishlist: false,
    insights: false,
    friends: false,
    rewards: false,
    cards: false,
    loans: false,
    recurring: false,
    investments: false,
  };

  if (goals.includes("track_income") || goals.includes("manage_accounts")) {
    base.accounts = true;
    base.reports = true;
  }
  if (goals.includes("manage_cards")) {
    base.cards = true;
    base.accounts = true;
  }
  if (goals.includes("manage_loans")) {
    base.loans = true;
    base.accounts = true;
  }
  if (goals.includes("track_recurring")) {
    base.recurring = true;
    base.accounts = true;
  }
  if (goals.includes("stick_to_budget")) {
    base.budgets = true;
    base.insights = true;
  }
  if (goals.includes("save_money")) {
    base.insights = true;
    base.rewards = true;
  }
  if (goals.includes("plan_purchases")) {
    base.wishlist = true;
  }
  if (goals.includes("social_accountability")) {
    base.friends = true;
    base.rewards = true;
  }
  if (goals.includes("track_expenses") && goals.length === 1) {
    base.budgets = true;
    base.reports = true;
  }

  if (lifestyle === "student" && goals.length === 0) {
    return {
      accounts: true,
      budgets: true,
      reports: true,
      wishlist: true,
      insights: true,
      friends: false,
      rewards: true,
      cards: false,
      loans: false,
      recurring: false,
      investments: false,
    };
  }
  if (lifestyle === "professional" && goals.length === 0) {
    return {
      accounts: true,
      budgets: true,
      reports: true,
      wishlist: true,
      insights: true,
      friends: false,
      rewards: false,
      cards: false,
      loans: false,
      recurring: false,
      investments: false,
    };
  }
  if ((lifestyle === "freelancer" || lifestyle === "business") && goals.length === 0) {
    return {
      accounts: true,
      budgets: true,
      reports: true,
      wishlist: false,
      insights: true,
      friends: false,
      rewards: false,
      cards: false,
      loans: false,
      recurring: false,
      investments: false,
    };
  }
  if (lifestyle === "other" && goals.length === 0) {
    return {
      accounts: true,
      budgets: false,
      reports: true,
      wishlist: false,
      insights: false,
      friends: false,
      rewards: false,
      cards: false,
      loans: false,
      recurring: false,
      investments: false,
    };
  }

  return base;
}

export function useUserPreferences(userId: string | undefined) {
  return useQuery({
    queryKey: ["user-preferences", userId],
    enabled: !!userId,
    queryFn: async (): Promise<UserPreferences> => {
      const { data, error } = await supabase
        .from("user_preferences")
        .select("onboarding_completed,onboarding_dismissed,lifestyle,primary_goals,enabled_modules")
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        return {
          ...DEFAULT_USER_PREFERENCES,
          enabled_modules: { ...DEFAULT_ENABLED_MODULES },
        };
      }
      return normalizePreferences(data);
    },
  });
}

export function useSaveUserPreferences(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<UserPreferences>): Promise<UserPreferences> => {
      if (!userId) throw new Error("Sign in to save preferences");
      const current =
        qc.getQueryData<UserPreferences>(["user-preferences", userId]) ?? DEFAULT_USER_PREFERENCES;

      const next: UserPreferences = {
        onboarding_completed: patch.onboarding_completed ?? current.onboarding_completed,
        onboarding_dismissed: patch.onboarding_dismissed ?? current.onboarding_dismissed,
        lifestyle: patch.lifestyle !== undefined ? patch.lifestyle : current.lifestyle,
        primary_goals: patch.primary_goals ?? current.primary_goals,
        enabled_modules: patch.enabled_modules
          ? normalizeModules(patch.enabled_modules)
          : current.enabled_modules,
      };

      const { data, error } = await supabase
        .from("user_preferences")
        .upsert(
          {
            user_id: userId,
            onboarding_completed: next.onboarding_completed,
            onboarding_dismissed: next.onboarding_dismissed,
            lifestyle: next.lifestyle,
            primary_goals: next.primary_goals.slice(0, 8),
            enabled_modules: { ...next.enabled_modules },
          },
          { onConflict: "user_id" },
        )
        .select("onboarding_completed,onboarding_dismissed,lifestyle,primary_goals,enabled_modules")
        .single();
      if (error) throw error;
      return normalizePreferences(data);
    },
    onMutate: (patch) => {
      void qc.cancelQueries({ queryKey: ["user-preferences", userId] });
      const prev = qc.getQueryData<UserPreferences>(["user-preferences", userId]);
      const base = prev ?? DEFAULT_USER_PREFERENCES;
      const optimistic: UserPreferences = {
        onboarding_completed: patch.onboarding_completed ?? base.onboarding_completed,
        onboarding_dismissed: patch.onboarding_dismissed ?? base.onboarding_dismissed,
        lifestyle: patch.lifestyle !== undefined ? patch.lifestyle : base.lifestyle,
        primary_goals: patch.primary_goals ?? base.primary_goals,
        enabled_modules: patch.enabled_modules
          ? normalizeModules(patch.enabled_modules)
          : base.enabled_modules,
      };
      qc.setQueryData(["user-preferences", userId], optimistic);
      return { prev };
    },
    onError: (_err, _patch, context) => {
      if (context?.prev !== undefined) {
        qc.setQueryData(["user-preferences", userId], context.prev);
      } else {
        qc.removeQueries({ queryKey: ["user-preferences", userId] });
      }
    },
    onSuccess: (saved) => {
      qc.setQueryData(["user-preferences", userId], saved);
    },
  });
}
