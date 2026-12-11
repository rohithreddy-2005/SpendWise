import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type PrivacyMode = "public" | "friends" | "private";

export type SearchResult = {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  privacy: PrivacyMode;
  friend_status: string;
};

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

export function normalizeUsername(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 20);
}

/** Debounced availability check. `state` is idle | checking | free | taken | invalid. */
export function useUsernameCheck(value: string, current?: string | null) {
  const [state, setState] = useState<"idle" | "checking" | "free" | "taken" | "invalid">("idle");

  useEffect(() => {
    const u = value.trim().toLowerCase();
    if (!u || u === (current ?? "").toLowerCase()) {
      setState("idle");
      return;
    }
    if (!USERNAME_RE.test(u)) {
      setState("invalid");
      return;
    }
    setState("checking");
    let alive = true;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc("username_available", { u });
      if (!alive) return;
      setState(error ? "idle" : data ? "free" : "taken");
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [value, current]);

  return state;
}

export function useSetUsername() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (username: string) => {
      const { data, error } = await supabase.rpc("set_username", { u: username });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["profile"] });
      void qc.invalidateQueries({ queryKey: ["private-profile"] });
    },
  });
}

/** Search-as-you-type (debounced) over usernames and display names. */
export function usePeopleSearch(query: string) {
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  return useQuery({
    queryKey: ["people-search", debounced],
    enabled: debounced.length >= 2,
    queryFn: async (): Promise<SearchResult[]> => {
      const { data, error } = await supabase.rpc("search_people", { q: debounced });
      if (error) throw error;
      return (data ?? []) as SearchResult[];
    },
  });
}

export function useBlocks(userId: string | undefined) {
  return useQuery({
    queryKey: ["blocks", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.from("blocks").select("*").eq("blocker_id", userId!);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useBlockActions(userId: string | undefined) {
  const qc = useQueryClient();
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["blocks"] });
    void qc.invalidateQueries({ queryKey: ["friends"] });
    void qc.invalidateQueries({ queryKey: ["people-search"] });
    void qc.invalidateQueries({ queryKey: ["leaderboard"] });
  };

  const block = useMutation({
    mutationFn: async (blockedId: string) => {
      // remove any existing friendship first, then block
      await supabase
        .from("friendships")
        .delete()
        .or(
          `and(requester_id.eq.${userId},addressee_id.eq.${blockedId}),and(requester_id.eq.${blockedId},addressee_id.eq.${userId})`,
        );
      const { error } = await supabase
        .from("blocks")
        .insert({ blocker_id: userId!, blocked_id: blockedId });
      if (error) throw error;
    },
    onSuccess: done,
  });

  const unblock = useMutation({
    mutationFn: async (blockedId: string) => {
      const { error } = await supabase
        .from("blocks")
        .delete()
        .eq("blocker_id", userId!)
        .eq("blocked_id", blockedId);
      if (error) throw error;
    },
    onSuccess: done,
  });

  return { block, unblock };
}

export const PRIVACY_COPY: Record<PrivacyMode, { label: string; hint: string }> = {
  public: { label: "Public", hint: "Anyone can find you and see your profile." },
  friends: { label: "Friends only", hint: "Only accepted friends can see your profile details." },
  private: { label: "Private", hint: "You appear in search, but details need your approval." },
};
