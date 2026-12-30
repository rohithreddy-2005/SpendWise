import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { monthStartISO, todayIST } from "@/lib/money";
import { isUuid } from "@/lib/spendwise";

export type AccountType = Database["public"]["Enums"]["account_type"];
export type AccountClass = Database["public"]["Enums"]["account_class"];
export type AccountStatus = Database["public"]["Enums"]["account_status"];
export type LedgerTxType = Database["public"]["Enums"]["ledger_tx_type"];
export type LedgerTxStatus = Database["public"]["Enums"]["ledger_tx_status"];

export type AccountBalanceRow = Database["public"]["Views"]["account_balances"]["Row"];
export type MonthlySummaryRow = Database["public"]["Views"]["ledger_monthly_summary"]["Row"];
export type IncomeSourceRow = Database["public"]["Tables"]["income_sources"]["Row"];

export type LedgerPostingDetail = {
  id: string;
  account_id: string;
  signed_amount_paise: number;
  posting_role: string;
  financial_accounts: {
    id: string;
    name: string;
    account_type: AccountType;
    status: AccountStatus;
  } | null;
};

export type LedgerTransactionDetail = {
  id: string;
  user_id: string;
  tx_type: LedgerTxType;
  status: LedgerTxStatus;
  occurred_on: string;
  amount_paise: number;
  currency: string;
  title: string;
  note: string | null;
  expense_category_id: string | null;
  income_source_id: string | null;
  legacy_expense_id: string | null;
  related_tx_id: string | null;
  payment_group_id: string | null;
  metadata: Record<string, unknown> | null;
  client_request_id: string | null;
  is_demo: boolean;
  revision: number;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
  updated_at: string;
  categories: { id: string; name: string; icon: string } | null;
  income_sources: { id: string; name: string; icon: string } | null;
  ledger_postings: LedgerPostingDetail[];
};

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  cash: "Cash",
  savings_bank: "Savings bank",
  current_bank: "Current bank",
  digital_wallet: "Digital wallet",
  custom: "Custom account",
  credit_card: "Credit card",
  loan_payable: "Loan payable",
  loan_receivable: "Receivable",
  personal_debt: "Personal debt",
  investment_account: "Investment account",
};

export type NetWorthSummaryRow = Database["public"]["Views"]["net_worth_summary"]["Row"];

export function isAssetAccount(a: Pick<AccountBalanceRow, "account_class">): boolean {
  return a.account_class === "asset";
}

export function isCreditCardAccount(a: Pick<AccountBalanceRow, "account_type">): boolean {
  return a.account_type === "credit_card";
}

export function isSpendAccount(
  a: Pick<AccountBalanceRow, "account_class" | "account_type">,
): boolean {
  return a.account_class === "asset" || a.account_type === "credit_card";
}

export type CashbackKind =
  "card_cashback" | "bank_cashback" | "statement_credit" | "reward_redemption" | "purchase_rebate";

export const CASHBACK_KIND_LABEL: Record<CashbackKind, string> = {
  card_cashback: "Card cashback",
  bank_cashback: "Bank cashback",
  statement_credit: "Statement credit",
  reward_redemption: "Redeemed rewards",
  purchase_rebate: "Purchase rebate",
};

export const TX_TYPE_LABEL: Record<LedgerTxType, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  refund: "Refund",
  adjustment: "Adjustment",
};

const LEDGER_INVALIDATION_KEYS = [
  "accounts",
  "ledger",
  "ledger-summary",
  "expenses",
  "budgets",
  "points",
  "gamification",
  "wishlist",
  "cards",
  "card-statements",
  "loans",
  "loan-installments",
  "payment-groups",
  "net-worth",
] as const;

export function useInvalidateLedger() {
  const qc = useQueryClient();
  return () => {
    for (const key of LEDGER_INVALIDATION_KEYS) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };
}

export function useAccounts(userId: string | undefined) {
  return useQuery({
    queryKey: ["accounts", userId],
    enabled: !!userId,
    queryFn: async (): Promise<AccountBalanceRow[]> => {
      const { data, error } = await supabase
        .from("account_balances")
        .select("*")
        .eq("user_id", userId!)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useIncomeSources(userId: string | undefined) {
  return useQuery({
    queryKey: ["income-sources", userId ?? "guest-preview"],
    enabled: !!userId,
    queryFn: async (): Promise<IncomeSourceRow[]> => {
      const { data, error } = await supabase
        .from("income_sources")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useLedgerSummary(userId: string | undefined, month: string = monthStartISO()) {
  return useQuery({
    queryKey: ["ledger-summary", userId, month],
    enabled: !!userId,
    queryFn: async (): Promise<MonthlySummaryRow | null> => {
      const { data, error } = await supabase
        .from("ledger_monthly_summary")
        .select("*")
        .eq("user_id", userId!)
        .eq("month", month)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

/** Fetches multiple monthly ledger summaries in a single REST request (avoids Home roundtrip duplication). */
export function useLedgerMonthlyRange(userId: string | undefined, months: readonly string[]) {
  const key = [...months].sort().join(",");
  return useQuery({
    queryKey: ["ledger-summary", userId, "batch", key],
    enabled: !!userId && months.length > 0,
    queryFn: async (): Promise<MonthlySummaryRow[]> => {
      const { data, error } = await supabase
        .from("ledger_monthly_summary")
        .select("*")
        .eq("user_id", userId!)
        .in("month", [...months]);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export type LedgerFilterOptions = {
  type?: LedgerTxType | "all";
  status?: "active" | "all";
  accountId?: string;
  categoryId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  sort?: "newest" | "oldest" | "highest" | "lowest";
  limit?: number;
};

export function useLedgerTransactions(
  userId: string | undefined,
  filters: LedgerFilterOptions = {},
) {
  const {
    type = "all",
    status = "active",
    accountId = "all",
    categoryId = "all",
    dateFrom = "",
    dateTo = "",
    search = "",
    sort = "newest",
    limit = 25,
  } = filters;

  return useQuery({
    queryKey: [
      "ledger",
      userId,
      type,
      status,
      accountId,
      categoryId,
      dateFrom,
      dateTo,
      search,
      sort,
      limit,
    ],
    enabled: !!userId,
    queryFn: async (): Promise<LedgerTransactionDetail[]> => {
      let query = supabase
        .from("ledger_transactions")
        .select(
          "id,user_id,tx_type,status,occurred_on,amount_paise,currency,title,note,expense_category_id,income_source_id,legacy_expense_id,related_tx_id,payment_group_id,metadata,client_request_id,is_demo,revision,voided_at,void_reason,created_at,updated_at,categories(id,name,icon),income_sources(id,name,icon),ledger_postings(id,account_id,signed_amount_paise,posting_role,financial_accounts(id,name,account_type,status))",
        )
        .eq("user_id", userId!)
        .eq("is_demo", false);

      if (type !== "all") {
        query = query.eq("tx_type", type);
      }
      if (status === "active") {
        query = query.eq("status", "posted");
      }
      if (categoryId !== "all" && isUuid(categoryId)) {
        query = query.eq("expense_category_id", categoryId);
      }
      if (dateFrom) {
        query = query.gte("occurred_on", dateFrom);
      }
      if (dateTo) {
        query = query.lte("occurred_on", dateTo);
      }

      if (sort === "oldest") {
        query = query
          .order("occurred_on", { ascending: true })
          .order("created_at", { ascending: true });
      } else if (sort === "highest") {
        query = query
          .order("amount_paise", { ascending: false })
          .order("occurred_on", { ascending: false });
      } else if (sort === "lowest") {
        query = query
          .order("amount_paise", { ascending: true })
          .order("occurred_on", { ascending: false });
      } else {
        query = query
          .order("occurred_on", { ascending: false })
          .order("created_at", { ascending: false });
      }

      // Fetch extra headroom when filtering client-side by account or search term
      const fetchLimit = accountId !== "all" || search.trim() ? Math.min(limit * 4, 1000) : limit;
      query = query.limit(fetchLimit);

      const { data, error } = await query;
      if (error) throw error;

      let rows = (data ?? []) as unknown as LedgerTransactionDetail[];

      if (accountId !== "all") {
        if (accountId === "unassigned") {
          rows = rows.filter((r) => r.ledger_postings.length === 0);
        } else {
          rows = rows.filter((r) => r.ledger_postings.some((p) => p.account_id === accountId));
        }
      }

      const q = search.trim().toLowerCase();
      if (q) {
        rows = rows.filter((r) => {
          const matchTitle = r.title.toLowerCase().includes(q);
          const matchNote = (r.note ?? "").toLowerCase().includes(q);
          const matchCat = (r.categories?.name ?? "").toLowerCase().includes(q);
          const matchSrc = (r.income_sources?.name ?? "").toLowerCase().includes(q);
          const matchAcct = r.ledger_postings.some((p) =>
            (p.financial_accounts?.name ?? "").toLowerCase().includes(q),
          );
          return matchTitle || matchNote || matchCat || matchSrc || matchAcct;
        });
      }

      return rows.slice(0, limit);
    },
  });
}

export function useRefundsRange(
  userId: string | undefined,
  start: string | undefined,
  end?: string | undefined,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: ["ledger", "refunds-range", userId, start, end ?? "open"],
    enabled: !!userId && !!start && (options?.enabled ?? true),
    queryFn: async () => {
      let query = supabase
        .from("ledger_transactions")
        .select("id,amount_paise,occurred_on,expense_category_id,related_tx_id,title,note")
        .eq("user_id", userId!)
        .eq("tx_type", "refund")
        .eq("status", "posted")
        .eq("is_demo", false)
        .gte("occurred_on", start!);
      if (end) {
        query = query.lte("occurred_on", end);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useLinkedRefundTotal(txId: string | undefined) {
  return useQuery({
    queryKey: ["ledger", "refunds", txId],
    enabled: !!txId && isUuid(txId),
    queryFn: async (): Promise<number> => {
      const { data, error } = await supabase
        .from("ledger_transactions")
        .select("amount_paise")
        .eq("related_tx_id", txId!)
        .eq("tx_type", "refund")
        .eq("status", "posted");
      if (error) throw error;
      return (data ?? []).reduce((sum, r) => sum + Number(r.amount_paise), 0);
    },
  });
}

export function useCreateAccount(userId: string | undefined) {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      account_type: AccountType;
      opening_balance_paise: number;
      opening_balance_date?: string;
      institution_name?: string | null;
      description?: string | null;
    }) => {
      if (!userId) throw new Error("Sign in to create an account");
      const { data, error } = await supabase
        .from("financial_accounts")
        .insert({
          user_id: userId,
          name: input.name.trim(),
          account_type: input.account_type,
          account_class: "asset",
          currency: "INR",
          opening_balance_paise: input.opening_balance_paise,
          opening_balance_date: input.opening_balance_date || todayIST(),
          institution_name: input.institution_name?.trim() || null,
          description: input.description?.trim() || null,
        })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateAccount() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      name: string;
      account_type: AccountType;
      institution_name?: string | null;
      description?: string | null;
      opening_balance_paise?: number;
      opening_balance_date?: string;
    }) => {
      const patch: Database["public"]["Tables"]["financial_accounts"]["Update"] = {
        name: input.name.trim(),
        account_type: input.account_type,
        institution_name: input.institution_name?.trim() || null,
        description: input.description?.trim() || null,
      };
      if (input.opening_balance_paise !== undefined) {
        patch.opening_balance_paise = input.opening_balance_paise;
      }
      if (input.opening_balance_date !== undefined) {
        patch.opening_balance_date = input.opening_balance_date;
      }
      const { data, error } = await supabase
        .from("financial_accounts")
        .update(patch)
        .eq("id", input.id)
        .select("*")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useSetAccountStatus() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: { id: string; status: AccountStatus }) => {
      const { error } = await supabase.rpc("set_financial_account_status", {
        p_account_id: input.id,
        p_status: input.status,
      });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

export function useReconcileAccount() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      accountId: string;
      actualBalancePaise: number;
      occurredOn?: string;
      note?: string | null;
      clientRequestId?: string;
    }) => {
      const args: Database["public"]["Functions"]["reconcile_account_balance"]["Args"] = {
        p_account_id: input.accountId,
        p_actual_balance_paise: input.actualBalancePaise,
        p_occurred_on: input.occurredOn || todayIST(),
      };
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.clientRequestId) args.p_client_request_id = input.clientRequestId;
      const { data, error } = await supabase.rpc("reconcile_account_balance", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useRecordTransaction() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      txType: Exclude<LedgerTxType, "adjustment">;
      amountPaise: number;
      occurredOn: string;
      title: string;
      accountId: string;
      toAccountId?: string | null;
      expenseCategoryId?: string | null;
      incomeSourceId?: string | null;
      relatedTxId?: string | null;
      groupId?: string | null;
      note?: string | null;
      clientRequestId?: string;
    }) => {
      const args: Database["public"]["Functions"]["record_ledger_transaction"]["Args"] = {
        p_tx_type: input.txType,
        p_amount_paise: input.amountPaise,
        p_occurred_on: input.occurredOn,
        p_title: input.title.trim(),
        p_account_id: input.accountId,
      };
      if (input.toAccountId) args.p_to_account_id = input.toAccountId;
      if (input.expenseCategoryId) args.p_expense_category_id = input.expenseCategoryId;
      if (input.incomeSourceId) args.p_income_source_id = input.incomeSourceId;
      if (input.relatedTxId) args.p_related_tx_id = input.relatedTxId;
      if (input.groupId) args.p_group_id = input.groupId;
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.clientRequestId) args.p_client_request_id = input.clientRequestId;
      const { data, error } = await supabase.rpc("record_ledger_transaction", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateTransaction() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      txId: string;
      amountPaise: number;
      occurredOn: string;
      title: string;
      accountId: string;
      toAccountId?: string | null;
      expenseCategoryId?: string | null;
      incomeSourceId?: string | null;
      note?: string | null;
      reason?: string | null;
    }) => {
      const args: Database["public"]["Functions"]["update_ledger_transaction"]["Args"] = {
        p_tx_id: input.txId,
        p_amount_paise: input.amountPaise,
        p_occurred_on: input.occurredOn,
        p_title: input.title.trim(),
        p_account_id: input.accountId,
      };
      if (input.toAccountId) args.p_to_account_id = input.toAccountId;
      if (input.expenseCategoryId) args.p_expense_category_id = input.expenseCategoryId;
      if (input.incomeSourceId) args.p_income_source_id = input.incomeSourceId;
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.reason?.trim()) args.p_reason = input.reason.trim();
      const { data, error } = await supabase.rpc("update_ledger_transaction", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useVoidTransaction() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: { txId: string; reason?: string | null }) => {
      const args: Database["public"]["Functions"]["void_ledger_transaction"]["Args"] = {
        p_tx_id: input.txId,
      };
      if (input.reason?.trim()) args.p_reason = input.reason.trim();
      const { data, error } = await supabase.rpc("void_ledger_transaction", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useAddIncomeSource(userId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { name: string; icon?: string }) => {
      if (!userId) throw new Error("Sign in to add custom income sources");
      const { data, error } = await supabase
        .from("income_sources")
        .insert({
          user_id: userId,
          name: input.name.trim(),
          icon: input.icon || "Wallet",
        })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["income-sources"] });
    },
  });
}

/** Convenience: read the last-used account ID stored in localStorage. */
export function useNetWorthSummary(userId: string | undefined) {
  return useQuery({
    queryKey: ["net-worth", userId],
    enabled: !!userId,
    queryFn: async (): Promise<NetWorthSummaryRow | null> => {
      const { data, error } = await supabase
        .from("net_worth_summary")
        .select("*")
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function useVoidPaymentGroup() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: { groupId: string; reason?: string | null }) => {
      const args: Database["public"]["Functions"]["void_payment_group"]["Args"] = {
        p_group_id: input.groupId,
      };
      if (input.reason?.trim()) args.p_reason = input.reason.trim();
      const { data, error } = await supabase.rpc("void_payment_group", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useRecordCardCashback() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      cashbackKind: CashbackKind;
      accountId: string;
      amountPaise: number;
      occurredOn: string;
      title?: string | null;
      incomeSourceId?: string | null;
      relatedTxId?: string | null;
      rewardProgram?: string | null;
      note?: string | null;
      clientRequestId?: string;
    }) => {
      const args: Database["public"]["Functions"]["record_card_cashback"]["Args"] = {
        p_cashback_kind: input.cashbackKind,
        p_account_id: input.accountId,
        p_amount_paise: input.amountPaise,
        p_occurred_on: input.occurredOn,
      };
      if (input.title?.trim()) args.p_title = input.title.trim();
      if (input.incomeSourceId) args.p_income_source_id = input.incomeSourceId;
      if (input.relatedTxId) args.p_related_tx_id = input.relatedTxId;
      if (input.rewardProgram?.trim()) args.p_reward_program = input.rewardProgram.trim();
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.clientRequestId) args.p_client_request_id = input.clientRequestId;
      const { data, error } = await supabase.rpc("record_card_cashback", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateCardCashback() {
  const invalidate = useInvalidateLedger();
  return useMutation({
    mutationFn: async (input: {
      txId: string;
      accountId: string;
      amountPaise: number;
      occurredOn: string;
      title: string;
      incomeSourceId?: string | null;
      rewardProgram?: string | null;
      note?: string | null;
      reason?: string | null;
    }) => {
      const args: Database["public"]["Functions"]["update_card_cashback"]["Args"] = {
        p_tx_id: input.txId,
        p_account_id: input.accountId,
        p_amount_paise: input.amountPaise,
        p_occurred_on: input.occurredOn,
        p_title: input.title.trim(),
      };
      if (input.incomeSourceId) args.p_income_source_id = input.incomeSourceId;
      if (input.rewardProgram !== undefined) {
        args.p_reward_program = input.rewardProgram?.trim() || "";
      }
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.reason?.trim()) args.p_reason = input.reason.trim();
      const { data, error } = await supabase.rpc("update_card_cashback", args);
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function getPreferredAccountId(userId: string | undefined): string | null {
  if (!userId || typeof window === "undefined") return null;
  try {
    return localStorage.getItem(`spenditwise_last_account_${userId}`);
  } catch {
    return null;
  }
}

export function setPreferredAccountId(userId: string | undefined, accountId: string) {
  if (!userId || typeof window === "undefined") return;
  try {
    localStorage.setItem(`spenditwise_last_account_${userId}`, accountId);
  } catch {
    // ignore storage errors
  }
}
