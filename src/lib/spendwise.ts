import type { Database } from "@/integrations/supabase/types";

export type CategoryKind = Database["public"]["Enums"]["category_kind"];
export type ShareLevel = Database["public"]["Enums"]["share_level"];
export type FriendStatus = Database["public"]["Enums"]["friend_status"];

export type Category = Database["public"]["Tables"]["categories"]["Row"];
export type Expense = Database["public"]["Tables"]["expenses"]["Row"];
export type Budget = Database["public"]["Tables"]["budgets"]["Row"];
export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Friendship = Database["public"]["Tables"]["friendships"]["Row"];
export type PointsRow = Database["public"]["Tables"]["points_log"]["Row"];
export type Group = Database["public"]["Tables"]["groups"]["Row"];

export const KIND_LABEL: Record<CategoryKind, string> = {
  essential: "Essential",
  discretionary: "Discretionary",
  health_risk: "Health-risk",
};

/* ------------------------------- dates ---------------------------------- */

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function monthStart(d: Date = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function monthKey(d: Date = new Date()): string {
  return toISODate(monthStart(d));
}

export function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

export function monthEnd(d: Date = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

export function monthLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

/** Monday-based week start. */
export function weekStart(d: Date = new Date()): Date {
  const base = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const shift = (base.getDay() + 6) % 7;
  base.setDate(base.getDate() - shift);
  return base;
}

export function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

export function daysInMonth(d: Date): number {
  return monthEnd(d).getDate();
}

/* ------------------------------- money ---------------------------------- */

export const CURRENCY_LOCALES: Record<string, string> = {
  USD: "en-US",
  EUR: "de-DE",
  GBP: "en-GB",
  INR: "en-IN",
  AUD: "en-AU",
  CAD: "en-CA",
  SEK: "sv-SE",
  BRL: "pt-BR",
};

export function formatMoney(value: number, currency = "INR", compact = false): string {
  const code = (currency || "INR").toUpperCase();
  const locale = CURRENCY_LOCALES[code] ?? "en-IN";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    maximumFractionDigits: compact || Number.isInteger(value) ? 0 : 2,
    minimumFractionDigits: compact || Number.isInteger(value) ? 0 : 2,
    notation: compact ? "compact" : "standard",
  }).format(value);
}

export function getCurrencySymbol(currency = "INR"): string {
  const code = (currency || "INR").toUpperCase();
  const locale = CURRENCY_LOCALES[code] ?? "en-IN";
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
    }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

export function pct(part: number, whole: number): number {
  if (whole <= 0) return part > 0 ? 100 : 0;
  return (part / whole) * 100;
}

export type BudgetTone = "good" | "warn" | "bad" | "neutral";

export function budgetTone(spent: number, limit: number): BudgetTone {
  if (limit <= 0) return "neutral";
  const p = pct(spent, limit);
  if (p >= 100) return "bad";
  if (p >= 80) return "warn";
  return "good";
}

export const TONE_BAR: Record<BudgetTone, string> = {
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
  neutral: "bg-muted-foreground/40",
};

export const TONE_TEXT: Record<BudgetTone, string> = {
  good: "text-good",
  warn: "text-warn",
  bad: "text-bad",
  neutral: "text-muted-foreground",
};

/* ------------------------------- points --------------------------------- */

export type TierName = "Bronze" | "Silver" | "Gold" | "Platinum" | "Diamond";
export type Tier = { name: TierName; floor: number; next: number | null };

export const TIERS: { name: TierName; floor: number }[] = [
  { name: "Bronze", floor: 0 },
  { name: "Silver", floor: 750 },
  { name: "Gold", floor: 2000 },
  { name: "Platinum", floor: 5000 },
  { name: "Diamond", floor: 10000 },
];

export function tierFor(points: number): Tier {
  let index = 0;
  for (let i = 0; i < TIERS.length; i += 1) {
    if (points >= TIERS[i]!.floor) index = i;
  }
  const current = TIERS[index]!;
  const upcoming = TIERS[index + 1];
  return { name: current.name, floor: current.floor, next: upcoming ? upcoming.floor : null };
}

/** 0–100 progress through the current tier. */
export function tierProgress(points: number): number {
  const t = tierFor(points);
  if (t.next === null) return 100;
  return Math.max(0, Math.min(100, ((points - t.floor) / (t.next - t.floor)) * 100));
}

export const TIER_CLASS: Record<TierName, string> = {
  Bronze: "bg-primary/12 text-primary",
  Silver: "bg-muted text-foreground",
  Gold: "bg-warn/20 text-warn",
  Platinum: "bg-good/15 text-good",
  Diamond: "bg-gold/20 text-gold",
};


/**
 * Points for staying under a category budget: reward is proportional to how
 * far under the limit the user finished, capped at 100 per category.
 */
export function underBudgetPoints(spent: number, limit: number): number {
  if (limit <= 0 || spent >= limit) return 0;
  return Math.round(((limit - spent) / limit) * 100);
}

/** Points for spending less than the previous month overall. */
export function improvementPoints(thisMonth: number, lastMonth: number): number {
  if (lastMonth <= 0 || thisMonth >= lastMonth) return 0;
  return Math.round(((lastMonth - thisMonth) / lastMonth) * 150);
}

/** Longest run of consecutive days ending today (or yesterday) with a log. */
export function loggingStreak(dates: string[]): number {
  const set = new Set(dates);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  let cursor = set.has(toISODate(today)) ? today : addDays(today, -1);
  if (!set.has(toISODate(cursor))) return 0;
  let streak = 0;
  while (set.has(toISODate(cursor))) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/* ------------------------------- insights -------------------------------- */

export type Insight = {
  id: string;
  tone: "positive" | "watch" | "info";
  title: string;
  body: string;
  category?: string;
};

type PeriodTotals = { name: string; kind: CategoryKind; now: number; before: number; count: number };

export function buildInsights(rows: PeriodTotals[], currency = "INR"): Insight[] {
  const out: Insight[] = [];
  const minDelta = (currency || "INR").toUpperCase() === "INR" ? 200 : 5;

  for (const r of rows) {
    const delta = r.now - r.before;
    const change = r.before > 0 ? (delta / r.before) * 100 : r.now > 0 ? 100 : 0;

    if (r.kind === "health_risk") {
      if (r.before > 0 && change >= 20 && Math.abs(delta) >= minDelta) {
        out.push({
          id: `hr-up-${r.name}`,
          tone: "watch",
          category: r.name,
          title: `${r.name} is up ${Math.round(change)}% this month`,
          body: `You've logged ${r.count} ${r.name.toLowerCase()} purchases so far. Swapping two of them for something else would put roughly ${formatMoney(Math.round(delta), currency, true)} back in your pocket — and your body notices the change before your balance does.`,
        });
      } else if (r.before > 0 && change <= -15 && Math.abs(delta) >= minDelta) {
        out.push({
          id: `hr-down-${r.name}`,
          tone: "positive",
          category: r.name,
          title: `${r.name} spending is down ${Math.abs(Math.round(change))}%`,
          body: `That's a real reduction versus last month. Keep the pace and it compounds — both in savings and in how you feel.`,
        });
      }
      continue;
    }

    if (r.kind === "discretionary" && r.before > 0 && change >= 35 && delta >= minDelta) {
      out.push({
        id: `disc-up-${r.name}`,
        tone: "watch",
        category: r.name,
        title: `${r.name} spiked ${Math.round(change)}% vs last month`,
        body: `One small change: set a weekly cap for ${r.name.toLowerCase()} and log it first thing. Most spikes come from three or four purchases, not thirty.`,
      });
    }

    if (r.before > 0 && change <= -20 && r.kind !== "essential" && Math.abs(delta) >= minDelta) {
      out.push({
        id: `disc-down-${r.name}`,
        tone: "positive",
        category: r.name,
        title: `Nice work on ${r.name}`,
        body: `Down ${Math.abs(Math.round(change))}% from last month. That's the kind of change that sticks because you barely noticed it.`,
      });
    }
  }

  if (out.length === 0) {
    out.push({
      id: "steady",
      tone: "info",
      title: "Everything is holding steady",
      body: "No notable swings between this month and last. Steady is underrated — keep logging and the picture will keep getting sharper.",
    });
  }

  return out.slice(0, 6);
}
