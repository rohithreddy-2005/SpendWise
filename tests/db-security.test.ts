import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

const PROTECTED_PROD_REF = "oxsnubephyhdpjrldzqz";

const testUrl = process.env["TEST_SUPABASE_URL"];
const testAnonKey = process.env["TEST_SUPABASE_ANON_KEY"];
const testServiceKey = process.env["TEST_SUPABASE_SERVICE_ROLE_KEY"];
const testDbUrl = process.env["TEST_DATABASE_URL"];

// Safety hard-stop: NEVER allow DB security tests to target the production Supabase project
if (testUrl && testUrl.includes(PROTECTED_PROD_REF)) {
  throw new Error(
    `SECURITY ABORT: Refusing to execute DB security tests against protected project (${PROTECTED_PROD_REF}).`,
  );
}

const HAS_TEST_DB = Boolean(testUrl && testAnonKey && testServiceKey);

describe.skipIf(!HAS_TEST_DB)(
  "Phase 1A Live Database Security Suite (requires TEST_SUPABASE_* env vars)",
  () => {
    let admin: SupabaseClient<Database>;
    let anonClient: SupabaseClient<Database>;
    let userAClient: SupabaseClient<Database>;
    let userBClient: SupabaseClient<Database>;
    let guestClient: SupabaseClient<Database>;

    let userAId = "";
    let userBId = "";
    let guestId = "";
    let defaultCatId = "";
    let userBExpenseId = "";
    let groupAId = "";
    let groupBId = "";

    const pass = "TestPass!Phase1A#2026";
    const stamp = Date.now();
    const emailA = `phase1a-user-a-${stamp}@example.com`;
    const emailB = `phase1a-user-b-${stamp}@example.com`;

    beforeAll(async () => {
      admin = createClient<Database>(testUrl!, testServiceKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      anonClient = createClient<Database>(testUrl!, testAnonKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // Create User A, User B, and anonymous guest cleanly on the throwaway DB
      const aRes = await admin.auth.admin.createUser({
        email: emailA,
        password: pass,
        email_confirm: true,
        user_metadata: { display_name: "User Alpha" },
      });
      if (aRes.error || !aRes.data.user) throw aRes.error ?? new Error("Failed User A");
      userAId = aRes.data.user.id;

      const bRes = await admin.auth.admin.createUser({
        email: emailB,
        password: pass,
        email_confirm: true,
        user_metadata: { display_name: "User Beta" },
      });
      if (bRes.error || !bRes.data.user) throw bRes.error ?? new Error("Failed User B");
      userBId = bRes.data.user.id;

      userAClient = createClient<Database>(testUrl!, testAnonKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      await userAClient.auth.signInWithPassword({ email: emailA, password: pass });

      userBClient = createClient<Database>(testUrl!, testAnonKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      await userBClient.auth.signInWithPassword({ email: emailB, password: pass });

      guestClient = createClient<Database>(testUrl!, testAnonKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const gRes = await guestClient.auth.signInAnonymously();
      if (gRes.error || !gRes.data.user) throw gRes.error ?? new Error("Failed Guest");
      guestId = gRes.data.user.id;

      // Seed fixtures
      const { data: cat } = await userAClient.from("categories").select("id").limit(1).single();
      defaultCatId = cat!.id;

      await admin.from("profiles").update({ monthly_income: 123456 }).eq("id", userBId);

      const { data: bExp } = await userBClient
        .from("expenses")
        .insert({
          user_id: userBId,
          category_id: defaultCatId,
          amount: 500,
          spent_on: "2026-12-01",
        })
        .select("id")
        .single();
      userBExpenseId = bExp!.id;

      const { data: gA } = await userAClient
        .from("groups")
        .insert({ owner_id: userAId, name: "Group A" })
        .select("id")
        .single();
      groupAId = gA!.id;
      await userAClient
        .from("group_members")
        .insert({ group_id: groupAId, user_id: userAId, share: 1 });

      const { data: gB } = await userBClient
        .from("groups")
        .insert({ owner_id: userBId, name: "Group B" })
        .select("id")
        .single();
      groupBId = gB!.id;
    });

    afterAll(async () => {
      if (admin) {
        if (userAId) await admin.auth.admin.deleteUser(userAId);
        if (userBId) await admin.auth.admin.deleteUser(userBId);
        if (guestId) await admin.auth.admin.deleteUser(guestId);
      }
    });

    it("optional SQL catalog assertions (pg_policies & routine_privileges) pass if TEST_DATABASE_URL is set", () => {
      if (!testDbUrl) return;
      if (testDbUrl.includes(PROTECTED_PROD_REF)) {
        throw new Error("SECURITY ABORT: TEST_DATABASE_URL points to protected production ref!");
      }
      execFileSync(
        "psql",
        [testDbUrl, "-v", "ON_ERROR_STOP=1", "-f", "tests/phase1a-catalog-assertions.sql"],
        {
          stdio: "inherit",
        },
      );
    });

    it("anon cannot query tables or call revoked RPCs", async () => {
      const { error: profErr } = await anonClient.from("profiles").select("id");
      expect(profErr).toBeTruthy();

      const rpcs = [
        ["sync_gamification", undefined],
        ["friends_leaderboard", { period: "weekly" }],
        ["search_people", { q: "al" }],
        ["username_available", { u: "alpha_user" }],
        ["set_username", { u: "alpha_user" }],
        ["mark_wishlist_bought", { item: crypto.randomUUID(), log_expense: false }],
        ["get_my_private_profile", undefined],
      ] as const;

      for (const [fn, args] of rpcs) {
        const res = args
          ? await (
              anonClient.rpc as unknown as (f: string, a: object) => Promise<{ error: unknown }>
            )(fn, args)
          : await (anonClient.rpc as unknown as (f: string) => Promise<{ error: unknown }>)(fn);
        expect(res.error, `anon should not execute ${fn}`).toBeTruthy();
      }
    });

    it("user A cannot read or write user B expenses or private monthly_income", async () => {
      const { data: leakedExp } = await userAClient
        .from("expenses")
        .select("id")
        .eq("id", userBExpenseId);
      expect(leakedExp ?? []).toHaveLength(0);

      const { error: updErr } = await userAClient
        .from("expenses")
        .update({ amount: 1 })
        .eq("id", userBExpenseId);
      // Either RLS error or 0 updated rows
      const { data: bCheck } = await userBClient
        .from("expenses")
        .select("amount")
        .eq("id", userBExpenseId)
        .single();
      expect(Number(bCheck?.amount)).toBe(500);
      void updErr;

      // Direct SELECT on monthly_income must be denied at column privilege level
      const { error: incomeErr } = await userAClient
        .from("profiles")
        .select("monthly_income" as never)
        .eq("id", userBId);
      expect(incomeErr).toBeTruthy();

      // Calling get_my_private_profile() returns only caller's own id
      const { data: privA } = await (
        userAClient as unknown as {
          rpc: (fn: "get_my_private_profile") => Promise<{ data: Array<{ id: string }> | null }>;
        }
      ).rpc("get_my_private_profile");
      expect(privA).toHaveLength(1);
      expect(privA![0]?.id).toBe(userAId);
    });

    it("blocks username bypass via direct UPDATE while allowing set_username() and display_name edits", async () => {
      const { error: directErr } = await userAClient
        .from("profiles")
        .update({ username: "bypass_hack" })
        .eq("id", userAId);
      expect(directErr).toBeTruthy();

      const { error: quotaErr } = await userAClient
        .from("profiles")
        .update({ username_changes: 0 })
        .eq("id", userAId);
      expect(quotaErr).toBeTruthy();

      const { error: nameErr } = await userAClient
        .from("profiles")
        .update({ display_name: "Alpha Updated" })
        .eq("id", userAId);
      expect(nameErr).toBeNull();

      const newHandle = `alpha_${String(stamp).slice(-6)}`;
      const { data: claimed, error: rpcErr } = await userAClient.rpc("set_username", {
        u: newHandle,
      });
      expect(rpcErr).toBeNull();
      expect(claimed).toBe(newHandle);
    });

    it("blocks group_members cross-group move and unauthorized expenses.group_id injection", async () => {
      const { error: moveErr } = await userAClient
        .from("group_members")
        .update({ group_id: groupBId })
        .eq("group_id", groupAId)
        .eq("user_id", userAId);
      expect(moveErr).toBeTruthy();

      const { error: injErr } = await userAClient.from("expenses").insert({
        user_id: userAId,
        category_id: defaultCatId,
        amount: 99,
        group_id: groupBId,
        spent_on: "2026-12-01",
      });
      expect(injErr).toBeTruthy();
    });

    it("enforces guest restrictions while preserving guest personal usage and profile edits", async () => {
      // Guest cannot read User A's public profile
      const { data: otherProfiles } = await guestClient
        .from("profiles")
        .select("id")
        .eq("id", userAId);
      expect(otherProfiles ?? []).toHaveLength(0);

      // Guest cannot send friend request or set_username
      const { error: frErr } = await guestClient
        .from("friendships")
        .insert({ requester_id: guestId, addressee_id: userAId });
      expect(frErr).toBeTruthy();

      const { error: userErr } = await guestClient.rpc("set_username", { u: "guest_hack" });
      expect(userErr).toBeTruthy();

      // Guest can still update display_name & currency and call sync_gamification
      const { error: gUpd } = await guestClient
        .from("profiles")
        .update({ display_name: "Guest Saver", currency: "INR" })
        .eq("id", guestId);
      expect(gUpd).toBeNull();

      const { error: syncErr } = await guestClient.rpc("sync_gamification");
      expect(syncErr).toBeNull();
    });

    it("blocks friendship self-accept and participant tampering while preserving per-side share updates", async () => {
      const { data: fr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userAId, addressee_id: userBId })
        .select("id")
        .single();
      const friendshipId = fr!.id;

      // Requester cannot self-accept
      const { error: selfAccErr } = await userAClient
        .from("friendships")
        .update({ status: "accepted" })
        .eq("id", friendshipId);
      expect(selfAccErr).toBeTruthy();

      // Addressee cannot mutate requester_share
      const { error: tamperShareErr } = await userBClient
        .from("friendships")
        .update({ requester_share: "full" })
        .eq("id", friendshipId);
      expect(tamperShareErr).toBeTruthy();

      // Addressee CAN accept pending request
      const { error: acceptErr } = await userBClient
        .from("friendships")
        .update({ status: "accepted" })
        .eq("id", friendshipId);
      expect(acceptErr).toBeNull();

      // Both sides can update their own share levels
      const { error: reqShareErr } = await userAClient
        .from("friendships")
        .update({ requester_share: "full" })
        .eq("id", friendshipId);
      expect(reqShareErr).toBeNull();

      const { error: addShareErr } = await userBClient
        .from("friendships")
        .update({ addressee_share: "full" })
        .eq("id", friendshipId);
      expect(addShareErr).toBeNull();
    });
  },
);
