import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { InvestmentAssetKind } from "@/lib/investments-math";
import { useInvalidateLedger } from "@/lib/ledger";
import { todayIST } from "@/lib/money";

export type InvestmentSummaryRow = Database["public"]["Views"]["investment_summary"]["Row"];
export type CompleteNetWorthRow = Database["public"]["Views"]["complete_net_worth_summary"]["Row"];

export function useInvestments(userId: string | undefined) {
  return useQuery({
    queryKey: ["investments", userId],
    enabled: !!userId,
    queryFn: async (): Promise<InvestmentSummaryRow[]> => {
      const { data, error } = await supabase
        .from("investment_summary")
        .select("*")
        .eq("user_id", userId!)
        .order("status", { ascending: true })
        .order("symbol", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useCompleteNetWorth(userId: string | undefined) {
  return useQuery({
    queryKey: ["complete-net-worth", userId],
    enabled: !!userId,
    queryFn: async (): Promise<CompleteNetWorthRow | null> => {
      const { data, error } = await supabase
        .from("complete_net_worth_summary")
        .select("*")
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function useCreateInvestmentHolding() {
  const invalidate = useInvalidateLedger();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      symbol: string;
      name: string;
      assetKind: InvestmentAssetKind;
      quantityMicros: number;
      costBasisPaise: number;
      currentPricePaise: number;
      occurredOn?: string;
      cashAccountId?: string | null;
      note?: string | null;
      clientRequestId?: string;
    }) => {
      const args: Database["public"]["Functions"]["create_investment_holding"]["Args"] = {
        p_symbol: input.symbol.trim().toUpperCase(),
        p_name: input.name.trim(),
        p_asset_kind: input.assetKind,
        p_quantity_micros: input.quantityMicros,
        p_cost_basis_paise: input.costBasisPaise,
        p_current_price_paise: input.currentPricePaise,
        p_occurred_on: input.occurredOn || todayIST(),
      };
      if (input.cashAccountId) args.p_cash_account_id = input.cashAccountId;
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.clientRequestId) args.p_client_request_id = input.clientRequestId;
      const { data, error } = await supabase.rpc("create_investment_holding", args);
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      invalidate();
      void qc.invalidateQueries({ queryKey: ["investments"] });
      void qc.invalidateQueries({ queryKey: ["complete-net-worth"] });
    },
  });
}

export function useRecordInvestmentTrade() {
  const invalidate = useInvalidateLedger();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      holdingId: string;
      eventKind: "buy" | "sell" | "dividend" | "valuation";
      occurredOn?: string;
      quantityMicros?: number;
      amountPaise?: number;
      unitPricePaise?: number;
      cashAccountId?: string | null;
      note?: string | null;
      clientRequestId?: string;
    }) => {
      const args: Database["public"]["Functions"]["record_investment_trade"]["Args"] = {
        p_holding_id: input.holdingId,
        p_event_kind: input.eventKind,
        p_occurred_on: input.occurredOn || todayIST(),
        p_quantity_micros: input.quantityMicros ?? 0,
        p_amount_paise: input.amountPaise ?? 0,
        p_unit_price_paise: input.unitPricePaise ?? 0,
      };
      if (input.cashAccountId) args.p_cash_account_id = input.cashAccountId;
      if (input.note?.trim()) args.p_note = input.note.trim();
      if (input.clientRequestId) args.p_client_request_id = input.clientRequestId;
      const { data, error } = await supabase.rpc("record_investment_trade", args);
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      invalidate();
      void qc.invalidateQueries({ queryKey: ["investments"] });
      void qc.invalidateQueries({ queryKey: ["complete-net-worth"] });
    },
  });
}
