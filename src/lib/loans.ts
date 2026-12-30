import { useMutation, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { InterestType, PaymentFrequency } from "@/lib/finance-math";
import { useInvalidateLedger } from "@/lib/ledger";
import { todayIST } from "@/lib/money";

export type LoanSummaryRow = Database["public"]["Views"]["loan_summary"]["Row"];
export type LoanInstallmentRow = Database["public"]["Tables"]["loan_installments"]["Row"];
export type PaymentGroupRow = Database["public"]["Tables"]["ledger_payment_groups"]["Row"];

export type LoanDirection = "borrowed" | "lent";
export type LoanKind = "emi_loan" | "personal_debt";
export type LoanCategory =
  "personal" | "education" | "vehicle" | "home" | "consumer_emi" | "custom" | "individual";

export const LOAN_CATEGORY_LABEL: Record<LoanCategory, string> = {
  personal: "Personal loan",
  education: "Education loan",
  vehicle: "Vehicle loan",
  home: "Home loan",
  consumer_emi: "Consumer EMI",
  custom: "Custom loan",
  individual: "Individual / Friend",
};

export function useLoans(userId: string | undefined, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ["loans", userId],
    enabled: !!userId && (options?.enabled ?? true),
    queryFn: async (): Promise<LoanSummaryRow[]> => {
      const { data, error } = await supabase
        .from("loan_summary")
        .select("*")
        .eq("user_id", userId!)
        .order("loan_status", { ascending: true })
        .order("name", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useLoanInstallments(userId: string | undefined, loanAccountId: string | undefined) {
  return useQuery({
    queryKey: ["loan-installments", userId, loanAccountId],
    enabled: !!userId && !!loanAccountId,
    queryFn: async (): Promise<LoanInstallmentRow[]> => {
      const { data, error } = await supabase
        .from("loan_installments")
        .select("*")
        .eq("user_id", userId!)
        .eq("loan_account_id", loanAccountId!)
        .order("installment_no", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function usePaymentGroups(userId: string | undefined, primaryAccountId: string | undefined) {
  return useQuery({
    queryKey: ["payment-groups", userId, primaryAccountId],
    enabled: !!userId && !!primaryAccountId,
    queryFn: async (): Promise<PaymentGroupRow[]> => {
      const { data, error } = await supabase
        .from("ledger_payment_groups")
        .select("*")
        .eq("user_id", userId!)
        .eq("primary_account_id", primaryAccountId!)
        .order("occurred_on", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useCreateLoan() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      direction: LoanDirection;
      loanKind: LoanKind;
      loanCategory: LoanCategory;
      counterpartyName: string;
      originalPrincipalPaise: number;
      startDate: string;
      openingOutstandingPaise?: number;
      recordDisbursal?: boolean;
      disbursalAccountId?: string | null;
      processingFeePaise?: number;
      annualInterestBps?: number;
      interestType?: InterestType;
      paymentFrequency?: PaymentFrequency;
      tenureMonths?: number | null;
      emiDay?: number | null;
      nextDueDate?: string | null;
      note?: string | null;
      clientRequestId?: string;
    }) => {
      const args: Database["public"]["Functions"]["create_loan_with_schedule"]["Args"] = {
        p_name: input.name.trim(),
        p_direction: input.direction,
        p_loan_kind: input.loanKind,
        p_loan_category: input.loanCategory,
        p_counterparty_name: input.counterpartyName.trim(),
        p_original_principal_paise: input.originalPrincipalPaise,
        p_start_date: input.startDate || todayIST(),
        p_opening_outstanding_paise: input.openingOutstandingPaise ?? 0,
        p_record_disbursal: Boolean(input.recordDisbursal),
        p_processing_fee_paise: input.processingFeePaise ?? 0,
        p_annual_interest_bps: input.annualInterestBps ?? 0,
        p_interest_type: input.interestType ?? "none",
        p_payment_frequency: input.paymentFrequency ?? "monthly",
      };
      if (input.disbursalAccountId) args.p_disbursal_account_id = input.disbursalAccountId;
      if (input.tenureMonths) args.p_tenure_months = input.tenureMonths;
      if (input.emiDay) args.p_emi_day = input.emiDay;
      if (input.nextDueDate) args.p_next_due_date = input.nextDueDate;
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.clientRequestId) args.p_client_request_id = input.clientRequestId;
      const { data, error } = await supabase.rpc("create_loan_with_schedule", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateLoanSettings() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      accountId: string;
      name: string;
      counterpartyName: string;
      nextDueDate?: string | null;
      note?: string | null;
    }) => {
      const args: Database["public"]["Functions"]["update_loan_settings"]["Args"] = {
        p_account_id: input.accountId,
        p_name: input.name.trim(),
        p_counterparty_name: input.counterpartyName.trim(),
      };
      if (input.nextDueDate) args.p_next_due_date = input.nextDueDate;
      if (input.note?.trim()) args.p_note = input.note.trim();
      const { data, error } = await supabase.rpc("update_loan_settings", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useRecordLoanPayment() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      loanAccountId: string;
      cashAccountId: string;
      principalPaise: number;
      interestPaise?: number;
      feePaise?: number;
      occurredOn?: string;
      installmentId?: string | null;
      interestCategoryId?: string | null;
      interestIncomeSourceId?: string | null;
      note?: string | null;
      clientRequestId?: string;
    }) => {
      const args: Database["public"]["Functions"]["record_loan_payment"]["Args"] = {
        p_loan_account_id: input.loanAccountId,
        p_cash_account_id: input.cashAccountId,
        p_principal_paise: input.principalPaise,
        p_interest_paise: input.interestPaise ?? 0,
        p_fee_paise: input.feePaise ?? 0,
        p_occurred_on: input.occurredOn || todayIST(),
      };
      if (input.installmentId) args.p_installment_id = input.installmentId;
      if (input.interestCategoryId) args.p_interest_category_id = input.interestCategoryId;
      if (input.interestIncomeSourceId) {
        args.p_interest_income_source_id = input.interestIncomeSourceId;
      }
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.clientRequestId) args.p_client_request_id = input.clientRequestId;
      const { data, error } = await supabase.rpc("record_loan_payment", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useRecordDebtWriteOff() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      loanAccountId: string;
      amountPaise: number;
      occurredOn?: string;
      reason?: string | null;
      clientRequestId?: string;
    }) => {
      const args: Database["public"]["Functions"]["record_debt_write_off"]["Args"] = {
        p_loan_account_id: input.loanAccountId,
        p_amount_paise: input.amountPaise,
        p_occurred_on: input.occurredOn || todayIST(),
      };
      if (input.reason?.trim()) args.p_reason = input.reason.trim();
      if (input.clientRequestId) args.p_client_request_id = input.clientRequestId;
      const { data, error } = await supabase.rpc("record_debt_write_off", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}
