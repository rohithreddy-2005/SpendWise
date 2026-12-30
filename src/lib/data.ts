import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import { parseRupeesToPaise, todayIST } from "./money";
import {
  addMonths,
  isUuid,
  monthKey,
  monthStart,
  toISODate,
  type CategoryKind,
  type ShareLevel,
  type WishlistItem,
  type WishlistItemInsert,
  type WishlistItemUpdate,
  type WishlistStatus,
} from "./spendwise";

export type ExpenseWithCategory = {
  id: string;
  user_id: string;
  amount: number;
  note: string | null;
  spent_on: string;
  group_id: string | null;
  category_id: string;
  created_at: string;
  is_demo?: boolean;
  categories: { id: string; name: string; icon: string; kind: CategoryKind } | null;
};

/* ------------------------------- reads ---------------------------------- */

export type PrivateProfile = {
  id: string;
  monthly_income: number;
  username_changes: number;
  username_period_start: string;
};

const PROFILE_PUBLIC_COLUMNS =
  "id,display_name,avatar_url,anonymous_leaderboard,currency,privacy,bio,username,created_at,updated_at";

export function useProfile(userId: string | undefined) {
  return useQuery({
    queryKey: ["profile", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select(PROFILE_PUBLIC_COLUMNS)
        .eq("id", userId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function usePrivateProfile(userId: string | undefined) {
  return useQuery({
    queryKey: ["private-profile", userId],
    enabled: !!userId,
    queryFn: async (): Promise<PrivateProfile | null> => {
      const { data, error } = await (
        supabase as unknown as {
          rpc: (fn: "get_my_private_profile") => Promise<{
            data: PrivateProfile[] | null;
            error: { message: string; code?: string } | null;
          }>;
        }
      ).rpc("get_my_private_profile");

      if (error) {
        // Gracefully degrade if the Phase 1A migration has not been applied yet
        if (error.code === "PGRST202") return null;
        throw new Error(error.message);
      }

      return Array.isArray(data) ? (data[0] ?? null) : null;
    },
  });
}

export const DEFAULT_CATEGORIES = [
  {
    id: "default-food",
    name: "Food",
    icon: "UtensilsCrossed",
    kind: "essential" as CategoryKind,
    sort_order: 10,
    user_id: null,
    created_at: "",
  },
  {
    id: "default-transport",
    name: "Transport",
    icon: "Bus",
    kind: "essential" as CategoryKind,
    sort_order: 20,
    user_id: null,
    created_at: "",
  },
  {
    id: "default-rent",
    name: "Rent",
    icon: "Home",
    kind: "essential" as CategoryKind,
    sort_order: 30,
    user_id: null,
    created_at: "",
  },
  {
    id: "default-shopping",
    name: "Shopping",
    icon: "ShoppingBag",
    kind: "discretionary" as CategoryKind,
    sort_order: 40,
    user_id: null,
    created_at: "",
  },
  {
    id: "default-entertainment",
    name: "Entertainment",
    icon: "Clapperboard",
    kind: "discretionary" as CategoryKind,
    sort_order: 50,
    user_id: null,
    created_at: "",
  },
  {
    id: "default-health",
    name: "Health",
    icon: "HeartPulse",
    kind: "essential" as CategoryKind,
    sort_order: 60,
    user_id: null,
    created_at: "",
  },
  {
    id: "default-alcohol",
    name: "Alcohol",
    icon: "Wine",
    kind: "health_risk" as CategoryKind,
    sort_order: 70,
    user_id: null,
    created_at: "",
  },
  {
    id: "default-tobacco",
    name: "Tobacco",
    icon: "Cigarette",
    kind: "health_risk" as CategoryKind,
    sort_order: 80,
    user_id: null,
    created_at: "",
  },
  {
    id: "default-subscriptions",
    name: "Subscriptions",
    icon: "Repeat",
    kind: "discretionary" as CategoryKind,
    sort_order: 90,
    user_id: null,
    created_at: "",
  },
  {
    id: "default-other",
    name: "Other",
    icon: "CircleDashed",
    kind: "discretionary" as CategoryKind,
    sort_order: 100,
    user_id: null,
    created_at: "",
  },
];

export function useCategories() {
  const { user } = useSession();
  const userId = user?.id;
  return useQuery({
    queryKey: ["categories", userId ?? "guest-preview"],
    queryFn: async () => {
      // Avoid sending unauthenticated anon table requests (revoked under Phase 1A RLS)
      if (!userId) return DEFAULT_CATEGORIES;
      const { data, error } = await supabase
        .from("categories")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    placeholderData: DEFAULT_CATEGORIES,
  });
}

/** All of the current user's non-demo expenses since the given date (inclusive). */
export function useExpensesSince(
  userId: string | undefined,
  since: string,
  options?: { includeDemo?: boolean },
) {
  const includeDemo = options?.includeDemo ?? false;
  return useQuery({
    queryKey: ["expenses", userId, since, includeDemo ? "all" : "real"],
    enabled: !!userId,
    queryFn: async () => {
      let query = supabase
        .from("expenses")
        .select("*, categories(id,name,icon,kind)")
        .eq("user_id", userId!)
        .gte("spent_on", since);
      if (!includeDemo) {
        query = query.eq("is_demo", false);
      }
      const { data, error } = await query
        .order("spent_on", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as ExpenseWithCategory[];
    },
  });
}

/** Convenience: this month + the two previous months, for trends and insights (excludes demo rows by default). */
export function useRecentExpenses(userId: string | undefined, options?: { includeDemo?: boolean }) {
  const since = toISODate(addMonths(monthStart(), -2));
  return useExpensesSince(userId, since, options);
}

/** All non-demo expenses for a user in a date range (inclusive), ordered newest first. */
export function useExpensesRange(
  userId: string | undefined,
  start: string | undefined,
  end: string | undefined,
  options?: { includeDemo?: boolean },
) {
  const includeDemo = options?.includeDemo ?? false;
  return useQuery({
    queryKey: ["expenses", userId, start, end, includeDemo ? "all" : "real"],
    enabled: !!userId && !!start && !!end,
    queryFn: async () => {
      let query = supabase
        .from("expenses")
        .select("*, categories(id,name,icon,kind)")
        .eq("user_id", userId!)
        .gte("spent_on", start!)
        .lte("spent_on", end!);
      if (!includeDemo) {
        query = query.eq("is_demo", false);
      }
      const { data, error } = await query
        .order("spent_on", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as ExpenseWithCategory[];
    },
  });
}

export function useBudgets(userId: string | undefined, month: string = monthKey()) {
  return useQuery({
    queryKey: ["budgets", userId, month],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("budgets")
        .select("*")
        .eq("user_id", userId!)
        .eq("month", month);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function usePoints(userId: string | undefined) {
  return useQuery({
    queryKey: ["points", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("points_log")
        .select("*")
        .eq("user_id", userId!)
        .order("earned_on", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export type FriendEdge = {
  id: string;
  status: string;
  otherId: string;
  incoming: boolean;
  myShare: ShareLevel;
  theirShare: ShareLevel;
  profile: { id: string; display_name: string; avatar_url: string | null } | null;
};

export function useFriends(userId: string | undefined) {
  return useQuery({
    queryKey: ["friends", userId],
    enabled: !!userId,
    queryFn: async (): Promise<FriendEdge[]> => {
      const { data, error } = await supabase
        .from("friendships")
        .select("*")
        .or(`requester_id.eq.${userId!},addressee_id.eq.${userId!}`);
      if (error) throw error;
      const rows = data ?? [];
      const ids = rows.map((r) => (r.requester_id === userId ? r.addressee_id : r.requester_id));
      let profiles: { id: string; display_name: string; avatar_url: string | null }[] = [];
      if (ids.length) {
        const { data: p, error: pe } = await supabase
          .from("profiles")
          .select("id,display_name,avatar_url")
          .in("id", ids);
        if (pe) throw pe;
        profiles = p ?? [];
      }
      return rows.map((r) => {
        const outgoing = r.requester_id === userId;
        const otherId = outgoing ? r.addressee_id : r.requester_id;
        return {
          id: r.id,
          status: r.status,
          otherId,
          incoming: !outgoing,
          myShare: (outgoing ? r.requester_share : r.addressee_share) as ShareLevel,
          theirShare: (outgoing ? r.addressee_share : r.requester_share) as ShareLevel,
          profile: profiles.find((p) => p.id === otherId) ?? null,
        };
      });
    },
  });
}

export function useLeaderboard(period: "weekly" | "monthly") {
  return useQuery({
    queryKey: ["leaderboard", period],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("friends_leaderboard", { period });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useGroups(userId: string | undefined) {
  return useQuery({
    queryKey: ["groups", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("groups")
        .select("*, group_members(user_id, share)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

/* ------------------------------ mutations -------------------------------- */

function useInvalidate() {
  const qc = useQueryClient();
  return (keys: string[]) => keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
}

export function useAddExpense(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: {
      amount: number;
      category_id: string;
      account_id?: string | null;
      note?: string | null;
      spent_on: string;
      group_id?: string | null;
      client_request_id?: string;
    }) => {
      if (!isUuid(input.category_id)) {
        throw new Error("Categories are not ready in the database yet. Please try again shortly.");
      }
      if (!input.account_id || !isUuid(input.account_id)) {
        throw new Error("Please select an account before saving an expense.");
      }
      const amountPaise = parseRupeesToPaise(String(input.amount));
      const { data: txId, error } = await supabase.rpc("record_ledger_transaction", {
        p_tx_type: "expense",
        p_amount_paise: amountPaise,
        p_occurred_on: input.spent_on,
        p_title: (input.note?.trim() || "Expense").slice(0, 120),
        p_account_id: input.account_id,
        p_expense_category_id: input.category_id,
        ...(input.group_id ? { p_group_id: input.group_id } : {}),
        ...(input.note?.trim() ? { p_note: input.note.trim() } : {}),
        ...(input.client_request_id ? { p_client_request_id: input.client_request_id } : {}),
      });
      if (error) throw error;
      // Fetch linked legacy expense row for callers expecting Expense shape
      const { data: tx } = await supabase
        .from("ledger_transactions")
        .select("legacy_expense_id")
        .eq("id", txId)
        .single();
      if (!tx?.legacy_expense_id) {
        return {
          id: txId,
          user_id: userId ?? "",
          category_id: input.category_id,
          group_id: input.group_id ?? null,
          amount: amountPaise / 100,
          note: input.note ?? null,
          spent_on: input.spent_on,
          is_demo: false,
          created_at: new Date().toISOString(),
        };
      }
      const { data: exp, error: expErr } = await supabase
        .from("expenses")
        .select("*")
        .eq("id", tx.legacy_expense_id)
        .single();
      if (expErr) throw expErr;
      return exp;
    },
    onSuccess: () =>
      invalidate([
        "expenses",
        "budgets",
        "points",
        "gamification",
        "accounts",
        "ledger",
        "ledger-summary",
      ]),
  });
}

export function useUpdateExpense() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      amount?: number;
      category_id?: string;
      account_id?: string;
      note?: string | null;
      spent_on?: string;
    }) => {
      if (input.category_id !== undefined && !isUuid(input.category_id)) {
        throw new Error("Categories are not ready in the database yet. Please try again shortly.");
      }
      const { data: tx, error: txErr } = await supabase
        .from("ledger_transactions")
        .select(
          "id,amount_paise,occurred_on,title,note,expense_category_id,ledger_postings(account_id)",
        )
        .eq("legacy_expense_id", input.id)
        .eq("status", "posted")
        .single();
      if (txErr || !tx) throw txErr ?? new Error("Linked transaction not found");

      const currentAcct =
        input.account_id ||
        (tx.ledger_postings as Array<{ account_id: string }> | null)?.[0]?.account_id;
      if (!currentAcct) {
        throw new Error("Please assign an account to this legacy expense from Transactions.");
      }
      const amountPaise =
        input.amount !== undefined ? parseRupeesToPaise(String(input.amount)) : tx.amount_paise;
      const categoryId = input.category_id ?? tx.expense_category_id;
      if (!categoryId) throw new Error("Category is required");

      const { error: updErr } = await supabase.rpc("update_ledger_transaction", {
        p_tx_id: tx.id,
        p_amount_paise: amountPaise,
        p_occurred_on: input.spent_on ?? tx.occurred_on,
        p_title: ((input.note !== undefined ? input.note : tx.title) || "Expense").slice(0, 120),
        p_account_id: currentAcct,
        p_expense_category_id: categoryId,
        ...((input.note !== undefined ? input.note : tx.note)?.trim()
          ? { p_note: (input.note !== undefined ? input.note : tx.note)!.trim() }
          : {}),
      });
      if (updErr) throw updErr;

      const { data, error } = await supabase
        .from("expenses")
        .select("*, categories(id,name,icon,kind)")
        .eq("id", input.id)
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () =>
      invalidate([
        "expenses",
        "budgets",
        "points",
        "gamification",
        "accounts",
        "ledger",
        "ledger-summary",
      ]),
  });
}

export function useDeleteExpense() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data: tx, error: txErr } = await supabase
        .from("ledger_transactions")
        .select("id")
        .eq("legacy_expense_id", id)
        .maybeSingle();
      if (txErr) throw txErr;
      if (!tx) throw new Error("Transaction not found or already voided.");
      const { error } = await supabase.rpc("void_ledger_transaction", {
        p_tx_id: tx.id,
        p_reason: "Deleted by user",
      });
      if (error) throw error;
    },
    onSuccess: () =>
      invalidate([
        "expenses",
        "budgets",
        "points",
        "gamification",
        "accounts",
        "ledger",
        "ledger-summary",
        "wishlist",
      ]),
  });
}

export function useUpsertBudget(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: { category_id: string; month: string; limit_amount: number }) => {
      if (!isUuid(input.category_id)) {
        throw new Error("Categories are not ready in the database yet. Please try again shortly.");
      }
      const { error } = await supabase
        .from("budgets")
        .upsert(
          { ...input, user_id: userId!, is_demo: false },
          { onConflict: "user_id,category_id,month" },
        );
      if (error) throw error;
    },
    onSuccess: () => invalidate(["budgets", "gamification"]),
  });
}

export function useAddCategory(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: { name: string; icon: string; kind: CategoryKind }) => {
      const { error } = await supabase.from("categories").insert({ ...input, user_id: userId! });
      if (error) throw error;
    },
    onSuccess: () => invalidate(["categories"]),
  });
}

export type Gamification = {
  points: number;
  streak: number;
  expense_count: number;
  badges: { code: string; earned_on: string }[];
};

/**
 * Points and badges are awarded server-side. This syncs streak/budget/badge
 * rules for the signed-in user and returns the current standing.
 */
export function useGamification(userId: string | undefined) {
  return useQuery({
    queryKey: ["gamification", userId],
    enabled: !!userId,
    staleTime: 30_000,
    queryFn: async (): Promise<Gamification> => {
      const { data, error } = await supabase.rpc("sync_gamification");
      if (error) throw error;
      const g = (data ?? {}) as Partial<Gamification>;
      return {
        points: Number(g.points ?? 0),
        streak: Number(g.streak ?? 0),
        expense_count: Number(g.expense_count ?? 0),
        badges: Array.isArray(g.badges) ? g.badges : [],
      };
    },
  });
}

export function useUpdateProfile(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (patch: {
      display_name?: string;
      avatar_url?: string | null;
      anonymous_leaderboard?: boolean;
      currency?: string;
      privacy?: "public" | "friends" | "private";
      bio?: string | null;
    }) => {
      const { error } = await supabase.from("profiles").update(patch).eq("id", userId!);
      if (error) throw error;
    },
    onSuccess: () => invalidate(["profile", "leaderboard"]),
  });
}

export function useFriendActions(userId: string | undefined) {
  const invalidate = useInvalidate();

  const send = useMutation({
    mutationFn: async (addresseeId: string) => {
      const { error } = await supabase
        .from("friendships")
        .insert({ requester_id: userId!, addressee_id: addresseeId });
      if (error) throw error;
    },
    onSuccess: () => invalidate(["friends", "leaderboard"]),
  });

  const respond = useMutation({
    mutationFn: async ({ id, accept }: { id: string; accept: boolean }) => {
      const { error } = await supabase
        .from("friendships")
        .update({ status: accept ? "accepted" : "declined" })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => invalidate(["friends", "leaderboard"]),
  });

  const setPrivacy = useMutation({
    mutationFn: async ({
      id,
      incoming,
      level,
    }: {
      id: string;
      incoming: boolean;
      level: ShareLevel;
    }) => {
      const patch = incoming ? { addressee_share: level } : { requester_share: level };
      const { error } = await supabase.from("friendships").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => invalidate(["friends"]),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("friendships").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => invalidate(["friends", "leaderboard"]),
  });

  const cheer = useMutation({
    mutationFn: async ({ to, kind }: { to: string; kind: string }) => {
      const { error } = await supabase
        .from("reactions")
        .insert({ from_user: userId!, to_user: to, kind });
      if (error) throw error;
    },
  });

  return { send, respond, setPrivacy, remove, cheer };
}

export function useCreateGroup(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      category_id: string | null;
      limit_amount: number;
      split_mode: string;
      members: string[];
    }) => {
      const { data, error } = await supabase
        .from("groups")
        .insert({
          owner_id: userId!,
          name: input.name,
          category_id: input.category_id,
          limit_amount: input.limit_amount,
          split_mode: input.split_mode,
        })
        .select("id")
        .single();
      if (error) throw error;
      const members = Array.from(new Set([userId!, ...input.members]));
      const { error: me } = await supabase
        .from("group_members")
        .insert(members.map((m) => ({ group_id: data.id, user_id: m, share: 1 })));
      if (me) throw me;
      return data.id;
    },
    onSuccess: () => invalidate(["groups"]),
  });
}

export async function searchPeople(q: string) {
  const { data, error } = await supabase.rpc("search_people", { q });
  if (error) throw error;
  return data ?? [];
}

/* ------------------------------ wishlist --------------------------------- */

export type WishlistItemWithCategory = WishlistItem & {
  categories: { id: string; name: string; icon: string; kind: CategoryKind } | null;
};

export function useWishlistItems(userId: string | undefined, status?: WishlistStatus) {
  return useQuery({
    queryKey: ["wishlist", userId, status],
    enabled: !!userId,
    queryFn: async () => {
      let query = supabase
        .from("wishlist_items")
        .select("*, categories(id,name,icon,kind)")
        .eq("user_id", userId!);

      if (status) {
        query = query.eq("status", status);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as unknown as WishlistItemWithCategory[];
    },
  });
}

export function useAddWishlistItem(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      price: number;
      saved_amount?: number;
      priority?: "low" | "medium" | "high";
      target_date?: string | null;
      category_id?: string | null;
      url?: string | null;
      note?: string | null;
    }) => {
      if (input.category_id && !isUuid(input.category_id)) {
        throw new Error("Categories are not ready in the database yet. Please try again shortly.");
      }
      const { data, error } = await supabase
        .from("wishlist_items")
        .insert({
          ...input,
          user_id: userId!,
        })
        .select("*, categories(id,name,icon,kind)")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => invalidate(["wishlist"]),
  });
}

export function useUpdateWishlistItem() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      name?: string;
      price?: number;
      saved_amount?: number;
      priority?: "low" | "medium" | "high";
      target_date?: string | null;
      category_id?: string | null;
      url?: string | null;
      note?: string | null;
      status?: "planned" | "bought" | "dropped";
      bought_expense_id?: string | null;
    }) => {
      if (input.category_id && !isUuid(input.category_id)) {
        throw new Error("Categories are not ready in the database yet. Please try again shortly.");
      }
      const { id, ...patch } = input;
      const { data, error } = await supabase
        .from("wishlist_items")
        .update(patch)
        .eq("id", id)
        .select("*, categories(id,name,icon,kind)")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => invalidate(["wishlist"]),
  });
}

export function useDeleteWishlistItem() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("wishlist_items").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => invalidate(["wishlist"]),
  });
}

export function useSaveTowardWishlistItem() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({
      id,
      currentSaved,
      addAmount,
    }: {
      id: string;
      currentSaved: number;
      addAmount: number;
    }) => {
      const newAmount = Math.max(0, currentSaved + addAmount);
      const { data, error } = await supabase
        .from("wishlist_items")
        .update({ saved_amount: newAmount })
        .eq("id", id)
        .select("*, categories(id,name,icon,kind)")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => invalidate(["wishlist"]),
  });
}

export function useMarkWishlistBought(userId: string | undefined) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({
      itemId,
      logExpense,
      categoryId,
      spentOn,
      accountId,
      clientRequestId,
    }: {
      itemId: string;
      price: number;
      name: string;
      logExpense: boolean;
      categoryId?: string | null;
      spentOn?: string;
      accountId?: string | null;
      clientRequestId?: string;
    }) => {
      const rpcArgs: {
        item: string;
        log_expense: boolean;
        spent: string;
        expense_category?: string;
        account_id?: string;
        client_request_id?: string;
      } = {
        item: itemId,
        log_expense: logExpense,
        spent: spentOn || todayIST(),
      };
      if (logExpense && categoryId) {
        if (!isUuid(categoryId)) {
          throw new Error(
            "Categories are not ready in the database yet. Please try again shortly.",
          );
        }
        rpcArgs.expense_category = categoryId;
      }
      if (logExpense && accountId && isUuid(accountId)) {
        rpcArgs.account_id = accountId;
      }
      if (clientRequestId) {
        rpcArgs.client_request_id = clientRequestId;
      }

      const { data: expenseId, error: rpcError } = await supabase.rpc(
        "mark_wishlist_bought",
        rpcArgs,
      );

      if (rpcError) throw rpcError;

      const { data, error } = await supabase
        .from("wishlist_items")
        .select("*, categories(id,name,icon,kind)")
        .eq("id", itemId)
        .single();
      if (error) throw error;
      return { data, expenseId };
    },
    onSuccess: () =>
      invalidate([
        "wishlist",
        "expenses",
        "budgets",
        "gamification",
        "points",
        "accounts",
        "ledger",
        "ledger-summary",
      ]),
  });
}
