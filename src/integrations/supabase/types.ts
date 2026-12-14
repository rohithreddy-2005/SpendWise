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
      [_ in never]: never;
    };
    Functions: {
      award_points: {
        Args: { _on: string; _points: number; _reason: string; _user: string };
        Returns: undefined;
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
          expense_category?: string;
          item: string;
          log_expense?: boolean;
          spent?: string;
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
      set_username: { Args: { u: string }; Returns: string };
      sync_gamification: { Args: Record<PropertyKey, never>; Returns: Json };
      username_available: { Args: { u: string }; Returns: boolean };
    };
    Enums: {
      category_kind: "essential" | "discretionary" | "health_risk";
      friend_status: "pending" | "accepted" | "declined" | "blocked";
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
      category_kind: ["essential", "discretionary", "health_risk"],
      friend_status: ["pending", "accepted", "declined", "blocked"],
      privacy_mode: ["public", "friends", "private"],
      share_level: ["full", "summary"],
    },
  },
} as const;
