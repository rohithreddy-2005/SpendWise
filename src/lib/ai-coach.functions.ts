import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { callAI } from "@/lib/ai.server";
import { dayOfMonthIST, daysInMonthISO, monthStartISO, shiftISOMonth, todayIST } from "@/lib/money";

/* ------------------------------- types ---------------------------------- */

export type CoachAction = { label: string; detail: string };
export type CoachBriefing = {
  headline: string;
  summary: string;
  observations: string[];
  actions: CoachAction[];
};

export type BudgetSuggestion = {
  category_id: string;
  category: string;
  suggested: number;
  current: number;
  average: number;
  rationale: string;
};

type CategoryStat = {
  id: string;
  name: string;
  kind: string;
  thisMonth: number;
  lastMonth: number;
  twoMonthsAgo: number;
  average: number;
  count: number;
  budget: number;
};

type Snapshot = {
  currency: string;
  monthKey: string;
  dayOfMonth: number;
  daysInMonth: number;
  totalThisMonth: number;
  totalLastMonth: number;
  income: number;
  categories: CategoryStat[];
};

/* ----------------------------- helpers ----------------------------------- */

export type PrivateProfileRow = {
  id: string;
  monthly_income: number;
  username_changes: number;
  username_period_start: string;
};

export async function buildSnapshot(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<Snapshot> {
  const today = todayIST();
  const thisStart = monthStartISO(today);
  const lastStart = shiftISOMonth(thisStart, -1);
  const start = shiftISOMonth(thisStart, -2);
  const month = thisStart.slice(0, 7);

  const [
    { data: expenses },
    { data: refunds },
    { data: categories },
    { data: budgets },
    { data: ledgerMonth },
  ] = await Promise.all([
    supabase
      .from("expenses")
      .select("amount,spent_on,category_id")
      .eq("user_id", userId)
      .eq("is_demo", false)
      .gte("spent_on", start),
    supabase
      .from("ledger_transactions")
      .select("amount_paise,occurred_on,expense_category_id")
      .eq("user_id", userId)
      .eq("tx_type", "refund")
      .eq("status", "posted")
      .eq("is_demo", false)
      .gte("occurred_on", start),
    supabase.from("categories").select("id,name,kind").or(`user_id.is.null,user_id.eq.${userId}`),
    supabase
      .from("budgets")
      .select("category_id,limit_amount")
      .eq("user_id", userId)
      .eq("is_demo", false)
      .eq("month", thisStart),
    supabase
      .from("ledger_monthly_summary")
      .select("income_paise")
      .eq("user_id", userId)
      .eq("month", thisStart)
      .maybeSingle(),
  ]);

  const rows = (expenses ?? []) as { amount: number; spent_on: string; category_id: string }[];
  const refundRows = (refunds ?? []) as {
    amount_paise: number;
    occurred_on: string;
    expense_category_id: string | null;
  }[];
  const budgetBy = new Map<string, number>(
    ((budgets ?? []) as { category_id: string; limit_amount: number }[]).map((b) => [
      b.category_id,
      Number(b.limit_amount),
    ]),
  );

  const stats: CategoryStat[] = ((categories ?? []) as { id: string; name: string; kind: string }[])
    .map((c) => {
      const mine = rows.filter((r) => r.category_id === c.id);
      const myRefunds = refundRows.filter((r) => r.expense_category_id === c.id);
      const netFor = (
        expFilter: (r: (typeof rows)[number]) => boolean,
        refFilter: (r: (typeof refundRows)[number]) => boolean,
      ) => {
        const gross = mine.filter(expFilter).reduce((s, r) => s + Number(r.amount), 0);
        const ref = myRefunds
          .filter(refFilter)
          .reduce((s, r) => s + Number(r.amount_paise) / 100, 0);
        return Math.max(0, gross - ref);
      };
      const thisMonth = netFor(
        (r) => r.spent_on >= thisStart,
        (r) => r.occurred_on >= thisStart,
      );
      const lastMonth = netFor(
        (r) => r.spent_on >= lastStart && r.spent_on < thisStart,
        (r) => r.occurred_on >= lastStart && r.occurred_on < thisStart,
      );
      const twoMonthsAgo = netFor(
        (r) => r.spent_on < lastStart,
        (r) => r.occurred_on < lastStart,
      );
      const months = [thisMonth, lastMonth, twoMonthsAgo].filter((v) => v > 0);
      return {
        id: c.id,
        name: c.name,
        kind: c.kind,
        thisMonth,
        lastMonth,
        twoMonthsAgo,
        average: months.length ? months.reduce((s, v) => s + v, 0) / months.length : 0,
        count: mine.filter((r) => r.spent_on >= thisStart).length,
        budget: budgetBy.get(c.id) ?? 0,
      };
    })
    .filter((c) => c.thisMonth > 0 || c.lastMonth > 0 || c.twoMonthsAgo > 0 || c.budget > 0);

  return {
    currency: "INR",
    monthKey: month,
    dayOfMonth: dayOfMonthIST(),
    daysInMonth: daysInMonthISO(thisStart),
    totalThisMonth: stats.reduce((s, c) => s + c.thisMonth, 0),
    totalLastMonth: stats.reduce((s, c) => s + c.lastMonth, 0),
    income: Number(ledgerMonth?.income_paise ?? 0) / 100,
    categories: stats,
  };
}

function extractJson<T = Record<string, unknown>>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (fenced ? fenced[1] : text) ?? text;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("Coach returned no JSON");
  return JSON.parse(raw.slice(start, end + 1)) as T;
}

function money(n: number) {
  return Math.round(n * 100) / 100;
}

function snapshotForPrompt(s: Snapshot) {
  return JSON.stringify({
    currency: s.currency,
    month: s.monthKey,
    day_of_month: s.dayOfMonth,
    days_in_month: s.daysInMonth,
    spent_this_month: money(s.totalThisMonth),
    spent_last_month: money(s.totalLastMonth),
    monthly_income: money(s.income),
    categories: s.categories.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.kind,
      this_month: money(c.thisMonth),
      last_month: money(c.lastMonth),
      two_months_ago: money(c.twoMonthsAgo),
      monthly_average: money(c.average),
      transactions_this_month: c.count,
      current_budget: money(c.budget),
    })),
  });
}

/* ---------------------------- server fns --------------------------------- */

const ALLOWED_GOALS = new Set(["tighten", "balanced", "relaxed"] as const);
const MAX_QUESTION_LEN = 300;
const MAX_CHAT_INPUT_TURNS = 40;
const MAX_CHAT_HISTORY_TURNS = 14;
const MAX_CHAT_MESSAGE_LEN = 2000;
const MAX_CHAT_TOTAL_CHARS = 12000;

function stripControlChars(text: string, allowNewlinesAndTabs: boolean): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const isControl = code < 32 || code === 127;
    if (!isControl) {
      out += text[i];
      continue;
    }
    if (allowNewlinesAndTabs) {
      if (code === 9 || code === 10 || code === 13) {
        out += text[i];
      }
    } else {
      out += " ";
    }
  }
  return out.trim();
}

export function validateCoachQuestionInput(input: { question?: unknown } | undefined): {
  question: string;
} {
  if (input?.question == null) return { question: "" };
  if (typeof input.question !== "string") {
    throw new Error("Question must be text.");
  }
  const cleaned = stripControlChars(input.question, false);
  if (cleaned.length > MAX_QUESTION_LEN) {
    throw new Error(`Question must be ${MAX_QUESTION_LEN} characters or less.`);
  }
  return { question: cleaned };
}

export function validateSuggestBudgetsInput(input: { goal?: unknown } | undefined): {
  goal: "tighten" | "balanced" | "relaxed";
} {
  const goal = input?.goal ?? "balanced";
  if (typeof goal !== "string" || !ALLOWED_GOALS.has(goal as "tighten" | "balanced" | "relaxed")) {
    throw new Error("Invalid budget goal. Choose tighten, balanced, or relaxed.");
  }
  return { goal: goal as "tighten" | "balanced" | "relaxed" };
}

export function validateChatMessagesInput(input: { messages?: unknown } | undefined): {
  messages: ChatTurn[];
} {
  const turns = Array.isArray(input?.messages) ? input.messages : [];
  if (turns.length > MAX_CHAT_INPUT_TURNS) {
    throw new Error(`Conversation history exceeds maximum of ${MAX_CHAT_INPUT_TURNS} messages.`);
  }

  const clean: ChatTurn[] = [];
  for (const rawTurn of turns) {
    if (!rawTurn || typeof rawTurn !== "object") continue;
    const turn = rawTurn as { role?: unknown; content?: unknown };
    if (turn.role !== "user" && turn.role !== "assistant") {
      throw new Error("Invalid chat message role.");
    }
    if (typeof turn.content !== "string") {
      throw new Error("Invalid chat message content.");
    }
    const content = stripControlChars(turn.content, true);
    if (!content) continue;
    if (content.length > MAX_CHAT_MESSAGE_LEN) {
      throw new Error(`Message exceeds maximum length of ${MAX_CHAT_MESSAGE_LEN} characters.`);
    }
    clean.push({ role: turn.role, content });
  }

  const bounded = clean.slice(-MAX_CHAT_HISTORY_TURNS);
  if (bounded.length === 0) throw new Error("Ask a question first.");

  const totalChars = bounded.reduce((sum, m) => sum + m.content.length, 0);
  if (totalChars > MAX_CHAT_TOTAL_CHARS) {
    throw new Error(`Conversation exceeds total character limit (${MAX_CHAT_TOTAL_CHARS}).`);
  }

  return { messages: bounded };
}

export const getCoachBriefing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { question?: string } | undefined) => validateCoachQuestionInput(input))
  .handler(async ({ data, context }): Promise<CoachBriefing & { snapshotEmpty: boolean }> => {
    const snapshot = await buildSnapshot(context.supabase, context.userId);
    if (snapshot.totalThisMonth === 0 && snapshot.totalLastMonth === 0) {
      return {
        headline: "Log a few expenses first",
        summary:
          "There isn't enough spending history yet for the coach to say anything useful. Log a handful of expenses and check back.",
        observations: [],
        actions: [],
        snapshotEmpty: true,
      };
    }

    const system = [
      "You are SpendItWise's personal finance coach: warm, concise, specific, never preachy.",
      "You are given one user's real spending snapshot. Use only those numbers — never invent figures.",
      "Write in second person, plain natural language, mentioning concrete category names and amounts.",
      "Amounts are in the snapshot's currency; write them as plain numbers with the currency code.",
      "Keep the summary under 45 words, each observation under 30 words, each action detail under 25 words.",
      'Respond with JSON only: {"headline": string, "summary": string, "observations": string[3-4], "actions": [{"label": string, "detail": string}] (2-3 items)}',
    ].join(" ");

    const user = data.question
      ? `Snapshot:\n${snapshotForPrompt(snapshot)}\n\nThe user asks: "${data.question}". Answer it directly in the summary, and let observations/actions support that answer.`
      : `Snapshot:\n${snapshotForPrompt(snapshot)}\n\nGive this month's coaching briefing.`;

    const aiRes = await callAI({
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      json: true,
    });

    if (!aiRes.configured) {
      return {
        headline: "AI Coach coming soon",
        summary:
          "AI features are not configured yet. Set up your AI provider to enable personalized spending briefings and insights.",
        observations: [],
        actions: [],
        snapshotEmpty: false,
      };
    }

    const out = extractJson<{
      headline?: string;
      summary?: string;
      observations?: string[];
      actions?: Array<{ label?: string; detail?: string }>;
    }>(aiRes.text);

    return {
      headline: String(out.headline ?? "Your month so far"),
      summary: String(out.summary ?? ""),
      observations: Array.isArray(out.observations) ? out.observations.map(String).slice(0, 4) : [],
      actions: Array.isArray(out.actions)
        ? out.actions
            .slice(0, 3)
            .map((a) => ({ label: String(a?.label ?? ""), detail: String(a?.detail ?? "") }))
            .filter((a: CoachAction) => Boolean(a.label))
        : [],
      snapshotEmpty: false,
    };
  });

export const suggestBudgets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { goal?: "tighten" | "balanced" | "relaxed" } | undefined) =>
    validateSuggestBudgetsInput(input),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ suggestions: BudgetSuggestion[]; note: string; currency: string }> => {
      const snapshot = await buildSnapshot(context.supabase, context.userId);
      const withHistory = snapshot.categories.filter((c) => c.average > 0);
      if (withHistory.length === 0) {
        return {
          suggestions: [],
          note: "Log expenses for a couple of weeks and the coach can shape budgets around your real habits.",
          currency: snapshot.currency,
        };
      }

      const system = [
        "You are SpendItWise's budgeting engine. Build a realistic monthly budget from a user's actual spending history.",
        "Rules: base every limit on that category's monthly_average; essentials get gentle limits (about average, rounded up),",
        "discretionary categories get trimmed, health_risk categories get trimmed hardest.",
        "'tighten' aims for roughly 15% lower total than the average month, 'balanced' roughly matches it, 'relaxed' allows about 10% more.",
        "If monthly_income is above 0, keep total suggested spending below it.",
        "Round every limit to a sensible whole number. Use the exact category ids given.",
        'Respond with JSON only: {"note": string (under 30 words), "suggestions": [{"category_id": string, "suggested": number, "rationale": string (under 20 words)}]}',
      ].join(" ");

      const aiRes = await callAI({
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: `Goal: ${data.goal}\nSnapshot:\n${snapshotForPrompt(snapshot)}`,
          },
        ],
        json: true,
      });

      if (!aiRes.configured) {
        return {
          suggestions: [],
          note: "AI budget suggestions are coming soon. Set up your AI provider to automatically suggest budgets based on your spending habits.",
          currency: snapshot.currency,
        };
      }

      const out = extractJson<{
        note?: string;
        suggestions?: Array<{
          category_id?: string;
          suggested?: number;
          rationale?: string;
        }>;
      }>(aiRes.text);

      const byId = new Map(snapshot.categories.map((c) => [c.id, c]));
      const suggestions: BudgetSuggestion[] = (
        Array.isArray(out.suggestions) ? out.suggestions : []
      )
        .map((s) => {
          const cat = byId.get(String(s?.category_id));
          const amount = Number(s?.suggested);
          if (!cat || !Number.isFinite(amount) || amount <= 0) return null;
          return {
            category_id: cat.id,
            category: cat.name,
            suggested: Math.round(amount),
            current: money(cat.budget),
            average: money(cat.average),
            rationale: String(s?.rationale ?? ""),
          };
        })
        .filter((x): x is BudgetSuggestion => x !== null);

      return {
        suggestions,
        note: String(out.note ?? ""),
        currency: snapshot.currency,
      };
    },
  );

/* ------------------------------ chat ------------------------------------- */

export type ChatTurn = { role: "user" | "assistant"; content: string };

export const chatWithCoach = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { messages?: ChatTurn[] } | undefined) => validateChatMessagesInput(input))
  .handler(async ({ data, context }): Promise<{ reply: string }> => {
    const snapshot = await buildSnapshot(context.supabase, context.userId);
    const empty = snapshot.totalThisMonth === 0 && snapshot.totalLastMonth === 0;

    const system = [
      "You are SpendItWise's money coach, chatting with one user inside their finance app.",
      "You are given that user's real spending snapshot as JSON. Use only those numbers — never invent figures or transactions.",
      "Answer in second person, warm and direct, no lectures, no disclaimers about being an AI.",
      "Name concrete categories and amounts, with the currency code from the snapshot.",
      "Keep replies under 120 words. Use short plain-text lines or simple dashes for lists — no markdown headings or tables.",
      empty
        ? "The user has almost no spending logged yet, so say that plainly and suggest logging a few expenses."
        : "",
      `Snapshot: ${snapshotForPrompt(snapshot)}`,
    ]
      .filter(Boolean)
      .join(" ");

    const aiRes = await callAI({
      messages: [{ role: "system", content: system }, ...data.messages],
    });

    if (!aiRes.configured) {
      return {
        reply: "AI chat is coming soon! An AI provider has not been configured yet.",
      };
    }

    const reply = aiRes.text.trim();
    if (!reply) {
      return {
        reply: "The coach had nothing to say — try asking again.",
      };
    }
    return { reply };
  });
