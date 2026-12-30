export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1";
  };
  public: {
    Tables: {
      blocks: {
        Row: {
          blocked_id: string;
          blocker_id: string;
          created_at: string;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          blocked_id: string;
          blocker_id: string;
          created_at?: string;
          id?: string;
        };
        Update: {
          blocked_id?: string;
          blocker_id?: string;
          created_at?: string;
          id?: string;
        };
        Relationships: [];
      };
      budgets: {
        Row: {
          category_id: string;
          created_at: string;
          id: string;
          is_demo: boolean;
          limit_amount: number;
          month: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          created_at?: string;
          id?: string;
          is_demo?: boolean;
          limit_amount: number;
          month: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          category_id?: string;
          created_at?: string;
          id?: string;
          is_demo?: boolean;
          limit_amount?: number;
          month?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "budgets_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      categories: {
        Row: {
          created_at: string;
          icon: string;
          id: string;
          kind: Database["public"]["Enums"]["category_kind"];
          name: string;
          sort_order: number;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          icon?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["category_kind"];
          name: string;
          sort_order?: number;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          icon?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["category_kind"];
          name?: string;
          sort_order?: number;
          user_id?: string | null;
        };
        Relationships: [];
      };
      credit_card_details: {
        Row: {
          account_id: string;
          annual_fee_paise: number;
          created_at: string;
          credit_limit_paise: number;
          due_day: number | null;
          due_mode: string;
          due_offset_days: number | null;
          issuer_name: string | null;
          last4: string | null;
          network: string | null;
          statement_day: number;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          annual_fee_paise?: number;
          created_at?: string;
          credit_limit_paise: number;
          due_day?: number | null;
          due_mode?: string;
          due_offset_days?: number | null;
          issuer_name?: string | null;
          last4?: string | null;
          network?: string | null;
          statement_day: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          account_id?: string;
          annual_fee_paise?: number;
          created_at?: string;
          credit_limit_paise?: number;
          due_day?: number | null;
          due_mode?: string;
          due_offset_days?: number | null;
          issuer_name?: string | null;
          last4?: string | null;
          network?: string | null;
          statement_day?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "credit_card_details_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: true;
            referencedRelation: "account_balances";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "credit_card_details_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: true;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "credit_card_details_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: true;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "credit_card_details_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: true;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id", "user_id"];
          },
        ];
      };
      credit_card_statements: {
        Row: {
          account_id: string;
          calculated_balance_paise: number;
          created_at: string;
          due_date: string;
          id: string;
          min_due_paise: number | null;
          notes: string | null;
          period_end: string;
          period_start: string | null;
          snapshot_reconciled_at: string | null;
          updated_at: string;
          user_id: string;
          user_statement_balance_paise: number | null;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          calculated_balance_paise?: number;
          created_at?: string;
          due_date: string;
          id?: string;
          min_due_paise?: number | null;
          notes?: string | null;
          period_end: string;
          period_start?: string | null;
          snapshot_reconciled_at?: string | null;
          updated_at?: string;
          user_id: string;
          user_statement_balance_paise?: number | null;
        };
        Update: {
          account_id?: string;
          calculated_balance_paise?: number;
          created_at?: string;
          due_date?: string;
          id?: string;
          min_due_paise?: number | null;
          notes?: string | null;
          period_end?: string;
          period_start?: string | null;
          snapshot_reconciled_at?: string | null;
          updated_at?: string;
          user_id?: string;
          user_statement_balance_paise?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "credit_card_statements_card_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_details";
            referencedColumns: ["account_id", "user_id"];
          },
        ];
      };
      expenses: {
        Row: {
          amount: number;
          category_id: string;
          created_at: string;
          group_id: string | null;
          id: string;
          is_demo: boolean;
          note: string | null;
          spent_on: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          category_id: string;
          created_at?: string;
          group_id?: string | null;
          id?: string;
          is_demo?: boolean;
          note?: string | null;
          spent_on?: string;
          user_id: string;
        };
        Update: {
          amount?: number;
          category_id?: string;
          created_at?: string;
          group_id?: string | null;
          id?: string;
          is_demo?: boolean;
          note?: string | null;
          spent_on?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "expenses_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "expenses_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
      financial_accounts: {
        Row: {
          account_class: Database["public"]["Enums"]["account_class"];
          account_type: Database["public"]["Enums"]["account_type"];
          created_at: string;
          currency: string;
          description: string | null;
          id: string;
          institution_name: string | null;
          is_default: boolean;
          name: string;
          opening_balance_date: string;
          opening_balance_paise: number;
          sort_order: number;
          status: Database["public"]["Enums"]["account_status"];
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_class?: Database["public"]["Enums"]["account_class"];
          account_type: Database["public"]["Enums"]["account_type"];
          created_at?: string;
          currency?: string;
          description?: string | null;
          id?: string;
          institution_name?: string | null;
          is_default?: boolean;
          name: string;
          opening_balance_date?: string;
          opening_balance_paise?: number;
          sort_order?: number;
          status?: Database["public"]["Enums"]["account_status"];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          account_class?: Database["public"]["Enums"]["account_class"];
          account_type?: Database["public"]["Enums"]["account_type"];
          created_at?: string;
          currency?: string;
          description?: string | null;
          id?: string;
          institution_name?: string | null;
          is_default?: boolean;
          name?: string;
          opening_balance_date?: string;
          opening_balance_paise?: number;
          sort_order?: number;
          status?: Database["public"]["Enums"]["account_status"];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      friendships: {
        Row: {
          addressee_id: string;
          addressee_share: Database["public"]["Enums"]["share_level"];
          created_at: string;
          id: string;
          requester_id: string;
          requester_share: Database["public"]["Enums"]["share_level"];
          status: Database["public"]["Enums"]["friend_status"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          addressee_id: string;
          addressee_share?: Database["public"]["Enums"]["share_level"];
          created_at?: string;
          id?: string;
          requester_id: string;
          requester_share?: Database["public"]["Enums"]["share_level"];
          status?: Database["public"]["Enums"]["friend_status"];
          updated_at?: string;
        };
        Update: {
          addressee_id?: string;
          addressee_share?: Database["public"]["Enums"]["share_level"];
          created_at?: string;
          id?: string;
          requester_id?: string;
          requester_share?: Database["public"]["Enums"]["share_level"];
          status?: Database["public"]["Enums"]["friend_status"];
          updated_at?: string;
        };
        Relationships: [];
      };
      group_members: {
        Row: {
          group_id: string;
          share: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          group_id: string;
          share?: number;
          user_id: string;
        };
        Update: {
          group_id?: string;
          share?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "group_members_group_id_fkey";
            columns: ["group_id"];
            isOneToOne: false;
            referencedRelation: "groups";
            referencedColumns: ["id"];
          },
        ];
      };
      groups: {
        Row: {
          category_id: string | null;
          created_at: string;
          id: string;
          limit_amount: number;
          name: string;
          owner_id: string;
          split_mode: string;
        };
        ComputedFields: never;
        Insert: {
          category_id?: string | null;
          created_at?: string;
          id?: string;
          limit_amount?: number;
          name: string;
          owner_id: string;
          split_mode?: string;
        };
        Update: {
          category_id?: string | null;
          created_at?: string;
          id?: string;
          limit_amount?: number;
          name?: string;
          owner_id?: string;
          split_mode?: string;
        };
        Relationships: [
          {
            foreignKeyName: "groups_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      income_sources: {
        Row: {
          created_at: string;
          icon: string;
          id: string;
          name: string;
          sort_order: number;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          icon?: string;
          id?: string;
          name: string;
          sort_order?: number;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          icon?: string;
          id?: string;
          name?: string;
          sort_order?: number;
          user_id?: string | null;
        };
        Relationships: [];
      };
      investment_events: {
        Row: {
          amount_paise: number;
          cash_account_id: string | null;
          client_request_id: string | null;
          created_at: string;
          event_kind: string;
          holding_id: string;
          id: string;
          ledger_tx_id: string | null;
          note: string | null;
          occurred_on: string;
          quantity_micros: number;
          realized_gain_paise: number;
          unit_price_paise: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount_paise?: number;
          cash_account_id?: string | null;
          client_request_id?: string | null;
          created_at?: string;
          event_kind: string;
          holding_id: string;
          id?: string;
          ledger_tx_id?: string | null;
          note?: string | null;
          occurred_on: string;
          quantity_micros?: number;
          realized_gain_paise?: number;
          unit_price_paise?: number;
          user_id: string;
        };
        Update: {
          amount_paise?: number;
          cash_account_id?: string | null;
          client_request_id?: string | null;
          created_at?: string;
          event_kind?: string;
          holding_id?: string;
          id?: string;
          ledger_tx_id?: string | null;
          note?: string | null;
          occurred_on?: string;
          quantity_micros?: number;
          realized_gain_paise?: number;
          unit_price_paise?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "investment_events_cash_acct_fk";
            columns: ["cash_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "account_balances";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "investment_events_cash_acct_fk";
            columns: ["cash_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "investment_events_cash_acct_fk";
            columns: ["cash_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "investment_events_cash_acct_fk";
            columns: ["cash_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "investment_events_holding_fk";
            columns: ["holding_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "investment_holdings";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "investment_events_holding_fk";
            columns: ["holding_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "investment_summary";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "investment_events_ledger_tx_id_fkey";
            columns: ["ledger_tx_id"];
            isOneToOne: false;
            referencedRelation: "ledger_transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      investment_holdings: {
        Row: {
          account_id: string;
          asset_kind: string;
          cost_basis_paise: number;
          created_at: string;
          current_price_paise: number;
          id: string;
          last_valued_on: string;
          name: string;
          note: string | null;
          quantity_micros: number;
          status: string;
          symbol: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          asset_kind: string;
          cost_basis_paise?: number;
          created_at?: string;
          current_price_paise?: number;
          id?: string;
          last_valued_on: string;
          name: string;
          note?: string | null;
          quantity_micros?: number;
          status?: string;
          symbol: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          account_id?: string;
          asset_kind?: string;
          cost_basis_paise?: number;
          created_at?: string;
          current_price_paise?: number;
          id?: string;
          last_valued_on?: string;
          name?: string;
          note?: string | null;
          quantity_micros?: number;
          status?: string;
          symbol?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "investment_holdings_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "account_balances";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "investment_holdings_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "investment_holdings_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "investment_holdings_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id", "user_id"];
          },
        ];
      };
      ledger_audit_log: {
        Row: {
          account_id: string | null;
          action: string;
          created_at: string;
          id: string;
          new_values: Json | null;
          old_values: Json | null;
          reason: string | null;
          transaction_id: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_id?: string | null;
          action: string;
          created_at?: string;
          id?: string;
          new_values?: Json | null;
          old_values?: Json | null;
          reason?: string | null;
          transaction_id?: string | null;
          user_id: string;
        };
        Update: {
          account_id?: string | null;
          action?: string;
          created_at?: string;
          id?: string;
          new_values?: Json | null;
          old_values?: Json | null;
          reason?: string | null;
          transaction_id?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ledger_audit_log_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "account_balances";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_audit_log_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id"];
          },
          {
            foreignKeyName: "ledger_audit_log_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_audit_log_account_id_fkey";
            columns: ["account_id"];
            isOneToOne: false;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id"];
          },
          {
            foreignKeyName: "ledger_audit_log_transaction_id_fkey";
            columns: ["transaction_id"];
            isOneToOne: false;
            referencedRelation: "ledger_transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      ledger_payment_groups: {
        Row: {
          client_request_id: string | null;
          created_at: string;
          fee_paise: number;
          group_kind: string;
          id: string;
          interest_paise: number;
          loan_installment_id: string | null;
          note: string | null;
          occurred_on: string;
          primary_account_id: string;
          principal_paise: number;
          request_fingerprint: string | null;
          status: string;
          updated_at: string;
          user_id: string;
          void_reason: string | null;
          voided_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          client_request_id?: string | null;
          created_at?: string;
          fee_paise?: number;
          group_kind: string;
          id?: string;
          interest_paise?: number;
          loan_installment_id?: string | null;
          note?: string | null;
          occurred_on: string;
          primary_account_id: string;
          principal_paise?: number;
          request_fingerprint?: string | null;
          status?: string;
          updated_at?: string;
          user_id: string;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Update: {
          client_request_id?: string | null;
          created_at?: string;
          fee_paise?: number;
          group_kind?: string;
          id?: string;
          interest_paise?: number;
          loan_installment_id?: string | null;
          note?: string | null;
          occurred_on?: string;
          primary_account_id?: string;
          principal_paise?: number;
          request_fingerprint?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ledger_payment_groups_acct_fk";
            columns: ["primary_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "account_balances";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "ledger_payment_groups_acct_fk";
            columns: ["primary_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "ledger_payment_groups_acct_fk";
            columns: ["primary_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "ledger_payment_groups_acct_fk";
            columns: ["primary_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "ledger_payment_groups_installment_fk";
            columns: ["loan_installment_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "loan_installments";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      ledger_postings: {
        Row: {
          account_id: string;
          created_at: string;
          id: string;
          posting_role: string;
          signed_amount_paise: number;
          transaction_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          created_at?: string;
          id?: string;
          posting_role: string;
          signed_amount_paise: number;
          transaction_id: string;
          user_id: string;
        };
        Update: {
          account_id?: string;
          created_at?: string;
          id?: string;
          posting_role?: string;
          signed_amount_paise?: number;
          transaction_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ledger_postings_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "account_balances";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "ledger_postings_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "ledger_postings_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "ledger_postings_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "ledger_postings_tx_fk";
            columns: ["transaction_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "ledger_transactions";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      ledger_transactions: {
        Row: {
          amount_paise: number;
          client_request_id: string | null;
          created_at: string;
          currency: string;
          expense_category_id: string | null;
          id: string;
          income_source_id: string | null;
          is_demo: boolean;
          legacy_expense_id: string | null;
          metadata: NonNullable<Json>;
          note: string | null;
          occurred_on: string;
          payment_group_id: string | null;
          related_tx_id: string | null;
          request_fingerprint: string | null;
          revision: number;
          status: Database["public"]["Enums"]["ledger_tx_status"];
          title: string;
          tx_type: Database["public"]["Enums"]["ledger_tx_type"];
          updated_at: string;
          user_id: string;
          void_reason: string | null;
          voided_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount_paise: number;
          client_request_id?: string | null;
          created_at?: string;
          currency?: string;
          expense_category_id?: string | null;
          id?: string;
          income_source_id?: string | null;
          is_demo?: boolean;
          legacy_expense_id?: string | null;
          metadata?: NonNullable<Json>;
          note?: string | null;
          occurred_on?: string;
          payment_group_id?: string | null;
          related_tx_id?: string | null;
          request_fingerprint?: string | null;
          revision?: number;
          status?: Database["public"]["Enums"]["ledger_tx_status"];
          title: string;
          tx_type: Database["public"]["Enums"]["ledger_tx_type"];
          updated_at?: string;
          user_id: string;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Update: {
          amount_paise?: number;
          client_request_id?: string | null;
          created_at?: string;
          currency?: string;
          expense_category_id?: string | null;
          id?: string;
          income_source_id?: string | null;
          is_demo?: boolean;
          legacy_expense_id?: string | null;
          metadata?: NonNullable<Json>;
          note?: string | null;
          occurred_on?: string;
          payment_group_id?: string | null;
          related_tx_id?: string | null;
          request_fingerprint?: string | null;
          revision?: number;
          status?: Database["public"]["Enums"]["ledger_tx_status"];
          title?: string;
          tx_type?: Database["public"]["Enums"]["ledger_tx_type"];
          updated_at?: string;
          user_id?: string;
          void_reason?: string | null;
          voided_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ledger_transactions_expense_category_id_fkey";
            columns: ["expense_category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_transactions_income_source_id_fkey";
            columns: ["income_source_id"];
            isOneToOne: false;
            referencedRelation: "income_sources";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_transactions_legacy_expense_id_fkey";
            columns: ["legacy_expense_id"];
            isOneToOne: true;
            referencedRelation: "expenses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ledger_transactions_payment_group_fk";
            columns: ["payment_group_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "ledger_payment_groups";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "ledger_transactions_related_tx_id_fkey";
            columns: ["related_tx_id"];
            isOneToOne: false;
            referencedRelation: "ledger_transactions";
            referencedColumns: ["id"];
          },
        ];
      };
      loan_installments: {
        Row: {
          actual_fee_paise: number;
          actual_interest_paise: number;
          actual_paid_on: string | null;
          actual_principal_paise: number;
          created_at: string;
          due_date: string;
          estimated_closing_paise: number;
          estimated_interest_paise: number;
          estimated_opening_paise: number;
          estimated_principal_paise: number;
          estimated_total_paise: number;
          id: string;
          installment_no: number;
          loan_account_id: string;
          skip_reason: string | null;
          status: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          actual_fee_paise?: number;
          actual_interest_paise?: number;
          actual_paid_on?: string | null;
          actual_principal_paise?: number;
          created_at?: string;
          due_date: string;
          estimated_closing_paise: number;
          estimated_interest_paise: number;
          estimated_opening_paise: number;
          estimated_principal_paise: number;
          estimated_total_paise: number;
          id?: string;
          installment_no: number;
          loan_account_id: string;
          skip_reason?: string | null;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          actual_fee_paise?: number;
          actual_interest_paise?: number;
          actual_paid_on?: string | null;
          actual_principal_paise?: number;
          created_at?: string;
          due_date?: string;
          estimated_closing_paise?: number;
          estimated_interest_paise?: number;
          estimated_opening_paise?: number;
          estimated_principal_paise?: number;
          estimated_total_paise?: number;
          id?: string;
          installment_no?: number;
          loan_account_id?: string;
          skip_reason?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "loan_installments_loan_fk";
            columns: ["loan_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "loans";
            referencedColumns: ["account_id", "user_id"];
          },
        ];
      };
      loans: {
        Row: {
          account_id: string;
          annual_interest_bps: number;
          client_request_id: string | null;
          computed_emi_paise: number | null;
          counterparty_name: string;
          created_at: string;
          direction: string;
          emi_day: number | null;
          interest_type: string;
          loan_category: string;
          loan_kind: string;
          next_due_date: string | null;
          note: string | null;
          opening_outstanding_paise: number;
          original_principal_paise: number;
          payment_frequency: string;
          request_fingerprint: string | null;
          start_date: string;
          status: string;
          tenure_months: number | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          annual_interest_bps?: number;
          client_request_id?: string | null;
          computed_emi_paise?: number | null;
          counterparty_name: string;
          created_at?: string;
          direction: string;
          emi_day?: number | null;
          interest_type?: string;
          loan_category: string;
          loan_kind: string;
          next_due_date?: string | null;
          note?: string | null;
          opening_outstanding_paise?: number;
          original_principal_paise: number;
          payment_frequency?: string;
          request_fingerprint?: string | null;
          start_date: string;
          status?: string;
          tenure_months?: number | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          account_id?: string;
          annual_interest_bps?: number;
          client_request_id?: string | null;
          computed_emi_paise?: number | null;
          counterparty_name?: string;
          created_at?: string;
          direction?: string;
          emi_day?: number | null;
          interest_type?: string;
          loan_category?: string;
          loan_kind?: string;
          next_due_date?: string | null;
          note?: string | null;
          opening_outstanding_paise?: number;
          original_principal_paise?: number;
          payment_frequency?: string;
          request_fingerprint?: string | null;
          start_date?: string;
          status?: string;
          tenure_months?: number | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "loans_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: true;
            referencedRelation: "account_balances";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "loans_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: true;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "loans_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: true;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "loans_acct_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: true;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id", "user_id"];
          },
        ];
      };
      points_log: {
        Row: {
          created_at: string;
          earned_on: string;
          id: string;
          points: number;
          reason: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          earned_on?: string;
          id?: string;
          points: number;
          reason: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          earned_on?: string;
          id?: string;
          points?: number;
          reason?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          anonymous_leaderboard: boolean;
          avatar_url: string | null;
          bio: string | null;
          created_at: string;
          currency: string;
          display_name: string;
          id: string;
          monthly_income: number;
          privacy: Database["public"]["Enums"]["privacy_mode"];
          updated_at: string;
          username: string;
          username_changes: number;
          username_period_start: string;
        };
        ComputedFields: never;
        Insert: {
          anonymous_leaderboard?: boolean;
          avatar_url?: string | null;
          bio?: string | null;
          created_at?: string;
          currency?: string;
          display_name?: string;
          id: string;
          monthly_income?: number;
          privacy?: Database["public"]["Enums"]["privacy_mode"];
          updated_at?: string;
          username: string;
          username_changes?: number;
          username_period_start?: string;
        };
        Update: {
          anonymous_leaderboard?: boolean;
          avatar_url?: string | null;
          bio?: string | null;
          created_at?: string;
          currency?: string;
          display_name?: string;
          id?: string;
          monthly_income?: number;
          privacy?: Database["public"]["Enums"]["privacy_mode"];
          updated_at?: string;
          username?: string;
          username_changes?: number;
          username_period_start?: string;
        };
        Relationships: [];
      };
      reactions: {
        Row: {
          created_at: string;
          from_user: string;
          id: string;
          kind: string;
          message: string | null;
          to_user: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          from_user: string;
          id?: string;
          kind?: string;
          message?: string | null;
          to_user: string;
        };
        Update: {
          created_at?: string;
          from_user?: string;
          id?: string;
          kind?: string;
          message?: string | null;
          to_user?: string;
        };
        Relationships: [];
      };
      recurring_rules: {
        Row: {
          account_id: string;
          amount_paise: number;
          auto_record: boolean;
          created_at: string;
          day_of_month: number | null;
          end_date: string | null;
          expense_category_id: string | null;
          frequency: string;
          id: string;
          income_source_id: string | null;
          interval_count: number;
          last_recorded_on: string | null;
          next_due_date: string;
          note: string | null;
          reminder_days_before: number;
          start_date: string;
          status: string;
          title: string;
          to_account_id: string | null;
          tx_type: Database["public"]["Enums"]["ledger_tx_type"];
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          account_id: string;
          amount_paise: number;
          auto_record?: boolean;
          created_at?: string;
          day_of_month?: number | null;
          end_date?: string | null;
          expense_category_id?: string | null;
          frequency: string;
          id?: string;
          income_source_id?: string | null;
          interval_count?: number;
          last_recorded_on?: string | null;
          next_due_date: string;
          note?: string | null;
          reminder_days_before?: number;
          start_date: string;
          status?: string;
          title: string;
          to_account_id?: string | null;
          tx_type: Database["public"]["Enums"]["ledger_tx_type"];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          account_id?: string;
          amount_paise?: number;
          auto_record?: boolean;
          created_at?: string;
          day_of_month?: number | null;
          end_date?: string | null;
          expense_category_id?: string | null;
          frequency?: string;
          id?: string;
          income_source_id?: string | null;
          interval_count?: number;
          last_recorded_on?: string | null;
          next_due_date?: string;
          note?: string | null;
          reminder_days_before?: number;
          start_date?: string;
          status?: string;
          title?: string;
          to_account_id?: string | null;
          tx_type?: Database["public"]["Enums"]["ledger_tx_type"];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "recurring_rules_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "account_balances";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "recurring_rules_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "recurring_rules_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "recurring_rules_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "recurring_rules_expense_category_id_fkey";
            columns: ["expense_category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recurring_rules_income_source_id_fkey";
            columns: ["income_source_id"];
            isOneToOne: false;
            referencedRelation: "income_sources";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recurring_rules_to_account_fk";
            columns: ["to_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "account_balances";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "recurring_rules_to_account_fk";
            columns: ["to_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "recurring_rules_to_account_fk";
            columns: ["to_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "recurring_rules_to_account_fk";
            columns: ["to_account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id", "user_id"];
          },
        ];
      };
      reports: {
        Row: {
          created_at: string;
          id: string;
          period_end: string;
          period_start: string;
          period_type: string;
          summary: NonNullable<Json>;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          period_end: string;
          period_start: string;
          period_type: string;
          summary?: NonNullable<Json>;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          period_end?: string;
          period_start?: string;
          period_type?: string;
          summary?: NonNullable<Json>;
          user_id?: string;
        };
        Relationships: [];
      };
      user_badges: {
        Row: {
          code: string;
          created_at: string;
          earned_on: string;
          id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          earned_on?: string;
          id?: string;
          user_id: string;
        };
        Update: {
          code?: string;
          created_at?: string;
          earned_on?: string;
          id?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_preferences: {
        Row: {
          created_at: string;
          enabled_modules: NonNullable<Json>;
          lifestyle: string | null;
          onboarding_completed: boolean;
          onboarding_dismissed: boolean;
          primary_goals: string[];
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          enabled_modules?: NonNullable<Json>;
          lifestyle?: string | null;
          onboarding_completed?: boolean;
          onboarding_dismissed?: boolean;
          primary_goals?: string[];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          enabled_modules?: NonNullable<Json>;
          lifestyle?: string | null;
          onboarding_completed?: boolean;
          onboarding_dismissed?: boolean;
          primary_goals?: string[];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      wishlist_items: {
        Row: {
          bought_expense_id: string | null;
          category_id: string | null;
          created_at: string;
          id: string;
          name: string;
          note: string | null;
          price: number;
          priority: string;
          saved_amount: number;
          status: string;
          target_date: string | null;
          updated_at: string;
          url: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          bought_expense_id?: string | null;
          category_id?: string | null;
          created_at?: string;
          id?: string;
          name: string;
          note?: string | null;
          price: number;
          priority?: string;
          saved_amount?: number;
          status?: string;
          target_date?: string | null;
          updated_at?: string;
          url?: string | null;
          user_id?: string;
        };
        Update: {
          bought_expense_id?: string | null;
          category_id?: string | null;
          created_at?: string;
          id?: string;
          name?: string;
          note?: string | null;
          price?: number;
          priority?: string;
          saved_amount?: number;
          status?: string;
          target_date?: string | null;
          updated_at?: string;
          url?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "wishlist_items_bought_expense_id_fkey";
            columns: ["bought_expense_id"];
            isOneToOne: false;
            referencedRelation: "expenses";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "wishlist_items_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      account_balances: {
        Row: {
          account_class: Database["public"]["Enums"]["account_class"] | null;
          account_type: Database["public"]["Enums"]["account_type"] | null;
          created_at: string | null;
          currency: string | null;
          current_balance_paise: number | null;
          description: string | null;
          id: string | null;
          institution_name: string | null;
          is_default: boolean | null;
          name: string | null;
          opening_balance_date: string | null;
          opening_balance_paise: number | null;
          posting_count: number | null;
          posting_total_paise: number | null;
          sort_order: number | null;
          status: Database["public"]["Enums"]["account_status"] | null;
          updated_at: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      complete_net_worth_summary: {
        Row: {
          complete_net_worth_paise: number | null;
          investment_cost_basis_paise: number | null;
          investment_market_value_paise: number | null;
          investment_unrealized_gain_paise: number | null;
          non_investment_net_paise: number | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      credit_card_summary: {
        Row: {
          account_id: string | null;
          annual_fee_paise: number | null;
          available_credit_paise: number | null;
          cashback_credits_after_stmt_paise: number | null;
          credit_limit_paise: number | null;
          current_cycle_end: string | null;
          current_cycle_start: string | null;
          description: string | null;
          due_day: number | null;
          due_mode: string | null;
          due_offset_days: number | null;
          institution_name: string | null;
          issuer_name: string | null;
          last4: string | null;
          latest_stmt_end: string | null;
          latest_stmt_start: string | null;
          live_stmt_recomputed_paise: number | null;
          min_due_paise: number | null;
          name: string | null;
          network: string | null;
          next_due_date: string | null;
          opening_balance_date: string | null;
          opening_balance_paise: number | null;
          over_limit: boolean | null;
          overpaid_paise: number | null;
          owed_paise: number | null;
          payments_after_stmt_paise: number | null;
          posting_count: number | null;
          raw_balance_paise: number | null;
          refunds_after_stmt_paise: number | null;
          remaining_statement_due_paise: number | null;
          snapshot_calculated_balance_paise: number | null;
          sort_order: number | null;
          statement_balance_paise: number | null;
          statement_day: number | null;
          statement_snapshot_differs: boolean | null;
          statement_source: string | null;
          status: Database["public"]["Enums"]["account_status"] | null;
          unbilled_net_paise: number | null;
          unbilled_spend_paise: number | null;
          user_id: string | null;
          user_statement_balance_paise: number | null;
          utilization_bps: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      investment_summary: {
        Row: {
          account_id: string | null;
          asset_kind: string | null;
          cost_basis_paise: number | null;
          current_price_paise: number | null;
          dividends_paise: number | null;
          id: string | null;
          last_valued_on: string | null;
          market_value_paise: number | null;
          name: string | null;
          note: string | null;
          quantity_micros: number | null;
          realized_gain_paise: number | null;
          return_bps: number | null;
          status: string | null;
          symbol: string | null;
          unrealized_gain_paise: number | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "investment_holdings_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "account_balances";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "investment_holdings_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "credit_card_summary";
            referencedColumns: ["account_id", "user_id"];
          },
          {
            foreignKeyName: "investment_holdings_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "investment_holdings_account_fk";
            columns: ["account_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "loan_summary";
            referencedColumns: ["account_id", "user_id"];
          },
        ];
      };
      ledger_monthly_summary: {
        Row: {
          currency: string | null;
          gross_expense_paise: number | null;
          income_paise: number | null;
          month: string | null;
          net_expense_paise: number | null;
          refund_paise: number | null;
          surplus_paise: number | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      loan_summary: {
        Row: {
          account_class: Database["public"]["Enums"]["account_class"] | null;
          account_id: string | null;
          account_status: Database["public"]["Enums"]["account_status"] | null;
          account_type: Database["public"]["Enums"]["account_type"] | null;
          annual_interest_bps: number | null;
          computed_emi_paise: number | null;
          counterparty_name: string | null;
          direction: string | null;
          emi_day: number | null;
          fees_paid_paise: number | null;
          institution_name: string | null;
          interest_paid_paise: number | null;
          interest_type: string | null;
          is_schedule_estimated: boolean | null;
          loan_category: string | null;
          loan_kind: string | null;
          loan_status: string | null;
          name: string | null;
          next_due_date: string | null;
          next_installment_paise: number | null;
          note: string | null;
          opening_balance_date: string | null;
          opening_balance_paise: number | null;
          opening_outstanding_paise: number | null;
          original_principal_paise: number | null;
          payment_frequency: string | null;
          posting_count: number | null;
          principal_repaid_paise: number | null;
          raw_balance_paise: number | null;
          remaining_principal_paise: number | null;
          start_date: string | null;
          tenure_months: number | null;
          upcoming_installments_count: number | null;
          user_id: string | null;
          write_off_paise: number | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      net_worth_summary: {
        Row: {
          active_net_position_paise: number | null;
          archived_assets_paise: number | null;
          archived_card_owed_paise: number | null;
          card_credit_paise: number | null;
          card_owed_paise: number | null;
          liquid_assets_paise: number | null;
          loan_owed_paise: number | null;
          other_payable_paise: number | null;
          receivables_paise: number | null;
          total_credit_limit_paise: number | null;
          tracked_net_position_paise: number | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      award_points: {
        Args: { _on: string; _points: number; _reason: string; _user: string };
        Returns: undefined;
      };
      clear_demo_expenses: { Args: Record<PropertyKey, never>; Returns: number };
      create_credit_card: {
        Args: {
          p_annual_fee_paise?: number;
          p_credit_limit_paise: number;
          p_description?: string;
          p_due_day?: number;
          p_due_mode: string;
          p_due_offset_days?: number;
          p_issuer_name?: string;
          p_last4?: string;
          p_name: string;
          p_network?: string;
          p_opening_balance_date?: string;
          p_opening_owed_paise?: number;
          p_statement_day: number;
        };
        Returns: string;
      };
      create_investment_holding: {
        Args: {
          p_asset_kind: string;
          p_cash_account_id?: string;
          p_client_request_id?: string;
          p_cost_basis_paise: number;
          p_current_price_paise: number;
          p_name: string;
          p_note?: string;
          p_occurred_on?: string;
          p_quantity_micros: number;
          p_symbol: string;
        };
        Returns: string;
      };
      create_loan_with_schedule: {
        Args: {
          p_annual_interest_bps?: number;
          p_client_request_id?: string;
          p_counterparty_name: string;
          p_direction: string;
          p_disbursal_account_id?: string;
          p_emi_day?: number;
          p_interest_type?: string;
          p_loan_category: string;
          p_loan_kind: string;
          p_name: string;
          p_next_due_date?: string;
          p_note?: string;
          p_opening_outstanding_paise?: number;
          p_original_principal_paise: number;
          p_payment_frequency?: string;
          p_processing_fee_paise?: number;
          p_record_disbursal?: boolean;
          p_start_date: string;
          p_tenure_months?: number;
        };
        Returns: string;
      };
      friends_leaderboard: {
        Args: { period: string };
        Returns: {
          avatar_url: string;
          display_name: string;
          is_self: boolean;
          points: number;
          user_id: string;
        }[];
      };
      get_my_private_profile: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          monthly_income: number;
          username_changes: number;
          username_period_start: string;
        }[];
      };
      grant_badge: {
        Args: { _code: string; _user: string };
        Returns: undefined;
      };
      mark_wishlist_bought: {
        Args: {
          account_id?: string;
          client_request_id?: string;
          expense_category?: string;
          item: string;
          log_expense?: boolean;
          spent?: string;
        };
        Returns: string;
      };
      process_due_auto_recurring: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      reconcile_account_balance: {
        Args: {
          p_account_id: string;
          p_actual_balance_paise: number;
          p_client_request_id?: string;
          p_note?: string;
          p_occurred_on?: string;
        };
        Returns: string;
      };
      record_card_cashback: {
        Args: {
          p_account_id: string;
          p_amount_paise: number;
          p_cashback_kind: string;
          p_client_request_id?: string;
          p_income_source_id?: string;
          p_note?: string;
          p_occurred_on: string;
          p_related_tx_id?: string;
          p_reward_program?: string;
          p_title?: string;
        };
        Returns: string;
      };
      record_card_repayment: {
        Args: {
          p_amount_paise: number;
          p_card_account_id: string;
          p_client_request_id?: string;
          p_from_account_id: string;
          p_note?: string;
          p_occurred_on: string;
          p_title?: string;
        };
        Returns: string;
      };
      record_debt_write_off: {
        Args: {
          p_amount_paise: number;
          p_client_request_id?: string;
          p_loan_account_id: string;
          p_occurred_on?: string;
          p_reason?: string;
        };
        Returns: string;
      };
      record_investment_trade: {
        Args: {
          p_amount_paise?: number;
          p_cash_account_id?: string;
          p_client_request_id?: string;
          p_event_kind: string;
          p_holding_id: string;
          p_note?: string;
          p_occurred_on: string;
          p_quantity_micros?: number;
          p_unit_price_paise?: number;
        };
        Returns: string;
      };
      record_ledger_transaction: {
        Args: {
          p_account_id?: string;
          p_amount_paise: number;
          p_client_request_id?: string;
          p_expense_category_id?: string;
          p_group_id?: string;
          p_income_source_id?: string;
          p_metadata?: Json;
          p_note?: string;
          p_occurred_on: string;
          p_related_tx_id?: string;
          p_title: string;
          p_to_account_id?: string;
          p_tx_type: Database["public"]["Enums"]["ledger_tx_type"];
        };
        Returns: string;
      };
      record_loan_payment: {
        Args: {
          p_cash_account_id: string;
          p_client_request_id?: string;
          p_fee_paise?: number;
          p_installment_id?: string;
          p_interest_category_id?: string;
          p_interest_income_source_id?: string;
          p_interest_paise?: number;
          p_loan_account_id: string;
          p_note?: string;
          p_occurred_on?: string;
          p_principal_paise: number;
        };
        Returns: string;
      };
      record_recurring_rule: {
        Args: { p_due_date?: string; p_rule_id: string };
        Returns: string;
      };
      search_people: {
        Args: { q: string };
        Returns: {
          avatar_url: string;
          display_name: string;
          friend_status: string;
          id: string;
          privacy: Database["public"]["Enums"]["privacy_mode"];
          username: string;
        }[];
      };
      seed_demo_expenses: { Args: { p_rows: Json }; Returns: number };
      set_financial_account_status: {
        Args: {
          p_account_id: string;
          p_status: Database["public"]["Enums"]["account_status"];
        };
        Returns: undefined;
      };
      set_username: { Args: { u: string }; Returns: string };
      skip_recurring_rule: { Args: { p_rule_id: string }; Returns: string };
      sync_gamification: { Args: Record<PropertyKey, never>; Returns: Json };
      update_card_cashback: {
        Args: {
          p_account_id: string;
          p_amount_paise: number;
          p_income_source_id?: string;
          p_note?: string;
          p_occurred_on: string;
          p_reason?: string;
          p_reward_program?: string;
          p_title: string;
          p_tx_id: string;
        };
        Returns: string;
      };
      update_credit_card_settings: {
        Args: {
          p_account_id: string;
          p_annual_fee_paise?: number;
          p_credit_limit_paise: number;
          p_description?: string;
          p_due_day?: number;
          p_due_mode: string;
          p_due_offset_days?: number;
          p_issuer_name?: string;
          p_last4?: string;
          p_name: string;
          p_network?: string;
          p_statement_day: number;
        };
        Returns: string;
      };
      update_ledger_transaction: {
        Args: {
          p_account_id?: string;
          p_amount_paise: number;
          p_expense_category_id?: string;
          p_income_source_id?: string;
          p_note?: string;
          p_occurred_on: string;
          p_reason?: string;
          p_title: string;
          p_to_account_id?: string;
          p_tx_id: string;
        };
        Returns: string;
      };
      update_loan_settings: {
        Args: {
          p_account_id: string;
          p_counterparty_name: string;
          p_name: string;
          p_next_due_date?: string;
          p_note?: string;
        };
        Returns: string;
      };
      upsert_card_statement: {
        Args: {
          p_account_id: string;
          p_due_date?: string;
          p_min_due_paise?: number;
          p_notes?: string;
          p_period_end: string;
          p_period_start?: string;
          p_recalculate_snapshot?: boolean;
          p_user_statement_balance_paise: number;
        };
        Returns: string;
      };
      username_available: { Args: { u: string }; Returns: boolean };
      void_ledger_transaction: {
        Args: { p_reason?: string; p_tx_id: string };
        Returns: string;
      };
      void_payment_group: {
        Args: { p_group_id: string; p_reason?: string };
        Returns: string;
      };
    };
    Enums: {
      account_class: "asset" | "liability" | "investment" | "receivable";
      account_status: "active" | "archived";
      account_type:
        | "cash"
        | "savings_bank"
        | "current_bank"
        | "digital_wallet"
        | "custom"
        | "credit_card"
        | "loan_payable"
        | "loan_receivable"
        | "personal_debt"
        | "investment_account";
      category_kind: "essential" | "discretionary" | "health_risk";
      friend_status: "pending" | "accepted" | "declined" | "blocked";
      ledger_tx_status: "posted" | "voided";
      ledger_tx_type: "income" | "expense" | "transfer" | "refund" | "adjustment";
      privacy_mode: "public" | "friends" | "private";
      share_level: "full" | "summary";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      account_class: ["asset", "liability", "investment", "receivable"],
      account_status: ["active", "archived"],
      account_type: [
        "cash",
        "savings_bank",
        "current_bank",
        "digital_wallet",
        "custom",
        "credit_card",
        "loan_payable",
        "loan_receivable",
        "personal_debt",
        "investment_account",
      ],
      category_kind: ["essential", "discretionary", "health_risk"],
      friend_status: ["pending", "accepted", "declined", "blocked"],
      ledger_tx_status: ["posted", "voided"],
      ledger_tx_type: ["income", "expense", "transfer", "refund", "adjustment"],
      privacy_mode: ["public", "friends", "private"],
      share_level: ["full", "summary"],
    },
  },
} as const;
