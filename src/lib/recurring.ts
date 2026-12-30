import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useInvalidateLedger } from "@/lib/ledger";
import type { RecurringFrequency, RecurringStatus } from "@/lib/recurring-math";

export type RecurringRuleRow = Database["public"]["Tables"]["recurring_rules"]["Row"];

export function useRecurringRules(userId: string | undefined) {
  return useQuery({
    queryKey: ["recurring-rules", userId],
    enabled: !!userId,
    queryFn: async (): Promise<RecurringRuleRow[]> => {
      const { data, error } = await supabase
        .from("recurring_rules")
        .select("*")
        .eq("user_id", userId!)
        .order("status", { ascending: true })
        .order("next_due_date", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useCreateRecurringRule(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      title: string;
      txType: "expense" | "income" | "transfer";
      amountPaise: number;
      frequency: RecurringFrequency;
      intervalCount: number;
      startDate: string;
      endDate?: string | null;
      accountId: string;
      toAccountId?: string | null;
      expenseCategoryId?: string | null;
      incomeSourceId?: string | null;
      note?: string | null;
      autoRecord: boolean;
      reminderDaysBefore: number;
    }) => {
      if (!userId) throw new Error("Sign in to create recurring rules.");
      const dayOfMonth =
        input.frequency === "monthly" || input.frequency === "yearly"
          ? Number(input.startDate.split("-")[2])
          : null;
      const { data, error } = await supabase
        .from("recurring_rules")
        .insert({
          user_id: userId,
          title: input.title.trim(),
          tx_type: input.txType,
          amount_paise: input.amountPaise,
          frequency: input.frequency,
          interval_count: input.intervalCount,
          day_of_month: dayOfMonth,
          start_date: input.startDate,
          next_due_date: input.startDate,
          end_date: input.endDate || null,
          account_id: input.accountId,
          to_account_id: input.txType === "transfer" ? input.toAccountId || null : null,
          expense_category_id: input.txType === "expense" ? input.expenseCategoryId || null : null,
          income_source_id: input.txType === "income" ? input.incomeSourceId || null : null,
          note: input.note?.trim() || null,
          auto_record: input.autoRecord,
          reminder_days_before: input.reminderDaysBefore,
          status: "active",
        })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring-rules"] });
    },
  });
}

export function useUpdateRecurringRule(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      title: string;
      txType: "expense" | "income" | "transfer";
      amountPaise: number;
      frequency: RecurringFrequency;
      intervalCount: number;
      startDate: string;
      nextDueDate: string;
      endDate?: string | null;
      accountId: string;
      toAccountId?: string | null;
      expenseCategoryId?: string | null;
      incomeSourceId?: string | null;
      note?: string | null;
      autoRecord: boolean;
      reminderDaysBefore: number;
    }) => {
      if (!userId) throw new Error("Sign in to update recurring rules.");
      const dayOfMonth =
        input.frequency === "monthly" || input.frequency === "yearly"
          ? Number(input.startDate.split("-")[2])
          : null;
      const { data, error } = await supabase
        .from("recurring_rules")
        .update({
          title: input.title.trim(),
          tx_type: input.txType,
          amount_paise: input.amountPaise,
          frequency: input.frequency,
          interval_count: input.intervalCount,
          day_of_month: dayOfMonth,
          start_date: input.startDate,
          next_due_date: input.nextDueDate,
          end_date: input.endDate || null,
          account_id: input.accountId,
          to_account_id: input.txType === "transfer" ? input.toAccountId || null : null,
          expense_category_id: input.txType === "expense" ? input.expenseCategoryId || null : null,
          income_source_id: input.txType === "income" ? input.incomeSourceId || null : null,
          note: input.note?.trim() || null,
          auto_record: input.autoRecord,
          reminder_days_before: input.reminderDaysBefore,
        })
        .eq("id", input.id)
        .eq("user_id", userId)
        .select("*")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring-rules"] });
    },
  });
}

export function useSetRecurringRuleStatus(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; status: RecurringStatus }) => {
      if (!userId) throw new Error("Sign in required.");
      const { error } = await supabase
        .from("recurring_rules")
        .update({ status: input.status })
        .eq("id", input.id)
        .eq("user_id", userId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring-rules"] });
    },
  });
}

export function useDeleteRecurringRule(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (!userId) throw new Error("Sign in required.");
      const { error } = await supabase
        .from("recurring_rules")
        .delete()
        .eq("id", id)
        .eq("user_id", userId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring-rules"] });
    },
  });
}

export function useRecordRecurringRule() {
  const invalidate = useInvalidateLedger();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { ruleId: string; dueDate?: string }) => {
      const args: Database["public"]["Functions"]["record_recurring_rule"]["Args"] = {
        p_rule_id: input.ruleId,
      };
      if (input.dueDate) args.p_due_date = input.dueDate;
      const { data, error } = await supabase.rpc("record_recurring_rule", args);
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      invalidate();
      void qc.invalidateQueries({ queryKey: ["recurring-rules"] });
    },
  });
}

export function useSkipRecurringRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ruleId: string) => {
      const { data, error } = await supabase.rpc("skip_recurring_rule", { p_rule_id: ruleId });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring-rules"] });
    },
  });
}

export function useProcessAutoRecurring() {
  const invalidate = useInvalidateLedger();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("process_due_auto_recurring");
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: (count) => {
      if (count > 0) {
        invalidate();
        void qc.invalidateQueries({ queryKey: ["recurring-rules"] });
      }
    },
  });
}
