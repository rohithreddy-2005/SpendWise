import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getCoachBriefing, suggestBudgets } from "./ai-coach.functions";
import type { BudgetSuggestion, CoachAction, CoachBriefing } from "./ai-coach.functions";

export type { BudgetSuggestion, CoachAction, CoachBriefing };
export type BudgetGoal = "tighten" | "balanced" | "relaxed";

export const GOAL_COPY: Record<BudgetGoal, { label: string; hint: string }> = {
  tighten: { label: "Tighten", hint: "Trim about 15% off a typical month" },
  balanced: { label: "Balanced", hint: "Match how you usually spend" },
  relaxed: { label: "Relaxed", hint: "A little more breathing room" },
};

export function useCoach() {
  const fn = useServerFn(getCoachBriefing);
  return useMutation({
    mutationFn: (question?: string) => fn({ data: { question: question ?? "" } }),
  });
}

export function useBudgetSuggestions() {
  const fn = useServerFn(suggestBudgets);
  return useMutation({
    mutationFn: (goal: BudgetGoal) => fn({ data: { goal } }),
  });
}
