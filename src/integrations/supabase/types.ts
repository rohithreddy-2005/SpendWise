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
            referencedRelation: "financial_accounts";
            referencedColumns: ["id"];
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
            referencedRelation: "financial_accounts";
            referencedColumns: ["id", "user_id"];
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
            foreignKeyName: "ledger_transactions_related_tx_id_fkey";
            columns: ["related_tx_id"];
            isOneToOne: false;
            referencedRelation: "ledger_transactions";
            referencedColumns: ["id"];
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
    };
    Functions: {
      award_points: {
        Args: { _on: string; _points: number; _reason: string; _user: string };
        Returns: undefined;
      };
      clear_demo_expenses: { Args: Record<PropertyKey, never>; Returns: number };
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
      sync_gamification: { Args: Record<PropertyKey, never>; Returns: Json };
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
      username_available: { Args: { u: string }; Returns: boolean };
      void_ledger_transaction: {
        Args: { p_reason?: string; p_tx_id: string };
        Returns: string;
      };
    };
    Enums: {
      account_class: "asset" | "liability" | "investment";
      account_status: "active" | "archived";
      account_type: "cash" | "savings_bank" | "current_bank" | "digital_wallet" | "custom";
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
      account_class: ["asset", "liability", "investment"],
      account_status: ["active", "archived"],
      account_type: ["cash", "savings_bank", "current_bank", "digital_wallet", "custom"],
      category_kind: ["essential", "discretionary", "health_risk"],
      friend_status: ["pending", "accepted", "declined", "blocked"],
      ledger_tx_status: ["posted", "voided"],
      ledger_tx_type: ["income", "expense", "transfer", "refund", "adjustment"],
      privacy_mode: ["public", "friends", "private"],
      share_level: ["full", "summary"],
    },
  },
} as const;
