import { useMutation, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { DueDateMode } from "@/lib/finance-math";
import { useInvalidateLedger } from "@/lib/ledger";
import { todayIST } from "@/lib/money";

export type CreditCardSummaryRow = Database["public"]["Views"]["credit_card_summary"]["Row"];
export type CreditCardStatementRow = Database["public"]["Tables"]["credit_card_statements"]["Row"];

export const CARD_NETWORK_LABEL: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  rupay: "RuPay",
  amex: "American Express",
  other: "Other",
};

export function useCreditCards(userId: string | undefined, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ["cards", userId],
    enabled: !!userId && (options?.enabled ?? true),
    queryFn: async (): Promise<CreditCardSummaryRow[]> => {
      const { data, error } = await supabase
        .from("credit_card_summary")
        .select("*")
        .eq("user_id", userId!)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useCardStatements(userId: string | undefined, accountId: string | undefined) {
  return useQuery({
    queryKey: ["card-statements", userId, accountId],
    enabled: !!userId && !!accountId,
    queryFn: async (): Promise<CreditCardStatementRow[]> => {
      const { data, error } = await supabase
        .from("credit_card_statements")
        .select("*")
        .eq("user_id", userId!)
        .eq("account_id", accountId!)
        .order("period_end", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useCreateCreditCard() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      creditLimitPaise: number;
      statementDay: number;
      dueMode: DueDateMode;
      dueDay?: number | null;
      dueOffsetDays?: number | null;
      openingOwedPaise?: number;
      openingBalanceDate?: string;
      issuerName?: string | null;
      last4?: string | null;
      network?: string | null;
      annualFeePaise?: number;
      description?: string | null;
    }) => {
      const args: Database["public"]["Functions"]["create_credit_card"]["Args"] = {
        p_name: input.name.trim(),
        p_credit_limit_paise: input.creditLimitPaise,
        p_statement_day: input.statementDay,
        p_due_mode: input.dueMode,
        p_opening_owed_paise: input.openingOwedPaise ?? 0,
        p_opening_balance_date: input.openingBalanceDate || todayIST(),
        p_annual_fee_paise: input.annualFeePaise ?? 0,
      };
      if (input.dueMode === "fixed_day" && input.dueDay) args.p_due_day = input.dueDay;
      if (input.dueMode === "offset_days" && input.dueOffsetDays) {
        args.p_due_offset_days = input.dueOffsetDays;
      }
      if (input.issuerName?.trim()) args.p_issuer_name = input.issuerName.trim();
      if (input.last4?.trim()) args.p_last4 = input.last4.trim();
      if (input.network) args.p_network = input.network;
      if (input.description?.trim()) args.p_description = input.description.trim();

      const { data, error } = await supabase.rpc("create_credit_card", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateCreditCard() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      accountId: string;
      name: string;
      creditLimitPaise: number;
      statementDay: number;
      dueMode: DueDateMode;
      dueDay?: number | null;
      dueOffsetDays?: number | null;
      issuerName?: string | null;
      last4?: string | null;
      network?: string | null;
      annualFeePaise?: number;
      description?: string | null;
    }) => {
      const args: Database["public"]["Functions"]["update_credit_card_settings"]["Args"] = {
        p_account_id: input.accountId,
        p_name: input.name.trim(),
        p_credit_limit_paise: input.creditLimitPaise,
        p_statement_day: input.statementDay,
        p_due_mode: input.dueMode,
        p_annual_fee_paise: input.annualFeePaise ?? 0,
      };
      if (input.dueMode === "fixed_day" && input.dueDay) args.p_due_day = input.dueDay;
      if (input.dueMode === "offset_days" && input.dueOffsetDays) {
        args.p_due_offset_days = input.dueOffsetDays;
      }
      if (input.issuerName?.trim()) args.p_issuer_name = input.issuerName.trim();
      if (input.last4?.trim()) args.p_last4 = input.last4.trim();
      if (input.network) args.p_network = input.network;
      if (input.description?.trim()) args.p_description = input.description.trim();

      const { data, error } = await supabase.rpc("update_credit_card_settings", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useUpsertCardStatement() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      accountId: string;
      periodEnd: string;
      userStatementBalancePaise: number | null;
      periodStart?: string | null;
      dueDate?: string | null;
      minDuePaise?: number | null;
      notes?: string | null;
      recalculateSnapshot?: boolean;
    }) => {
      const args: Database["public"]["Functions"]["upsert_card_statement"]["Args"] = {
        p_account_id: input.accountId,
        p_period_end: input.periodEnd,
        p_user_statement_balance_paise: input.userStatementBalancePaise as number,
        p_recalculate_snapshot: Boolean(input.recalculateSnapshot),
      };
      if (input.periodStart) args.p_period_start = input.periodStart;
      if (input.dueDate) args.p_due_date = input.dueDate;
      if (input.minDuePaise !== undefined && input.minDuePaise !== null) {
        args.p_min_due_paise = input.minDuePaise;
      }
      if (input.notes?.trim()) args.p_notes = input.notes.trim();

      const { data, error } = await supabase.rpc("upsert_card_statement", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useRecordCardRepayment() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      cardAccountId: string;
      fromAccountId: string;
      amountPaise: number;
      occurredOn: string;
      title?: string | null;
      note?: string | null;
      clientRequestId?: string;
    }) => {
      const args: Database["public"]["Functions"]["record_card_repayment"]["Args"] = {
        p_card_account_id: input.cardAccountId,
        p_from_account_id: input.fromAccountId,
        p_amount_paise: input.amountPaise,
        p_occurred_on: input.occurredOn,
      };
      if (input.title?.trim()) args.p_title = input.title.trim();
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.clientRequestId) args.p_client_request_id = input.clientRequestId;
      const { data, error } = await supabase.rpc("record_card_repayment", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}
