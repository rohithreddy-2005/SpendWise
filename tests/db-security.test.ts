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
if (
  (testUrl && testUrl.includes(PROTECTED_PROD_REF)) ||
  (testDbUrl && testDbUrl.includes(PROTECTED_PROD_REF))
) {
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
    let userCClient: SupabaseClient<Database>;
    let guestClient: SupabaseClient<Database>;

    let userAId = "";
    let userBId = "";
    let userCId = "";
    let guestId = "";
    let defaultCatId = "";
    let userACatId = "";
    let userBCatId = "";
    let userBExpenseId = "";
    let groupAId = "";
    let groupBId = "";

    const pass = "TestPass!Phase1A#2026";
    const stamp = Date.now();
    const emailA = `phase1a-user-a-${stamp}@example.com`;
    const emailB = `phase1a-user-b-${stamp}@example.com`;
    const emailC = `phase1a-user-c-${stamp}@example.com`;

    beforeAll(async () => {
      admin = createClient<Database>(testUrl!, testServiceKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      anonClient = createClient<Database>(testUrl!, testAnonKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // Create User A, User B, User C, and an anonymous guest cleanly on the throwaway DB
      const createConfirmed = async (email: string, name: string) => {
        const res = await admin.auth.admin.createUser({
          email,
          password: pass,
          email_confirm: true,
          user_metadata: { display_name: name },
        });
        if (res.error || !res.data.user) throw res.error ?? new Error(`Failed ${name}`);
        return res.data.user.id;
      };

      userAId = await createConfirmed(emailA, "User Alpha");
      userBId = await createConfirmed(emailB, "User Beta");
      userCId = await createConfirmed(emailC, "User Gamma");

      const signIn = async (email: string) => {
        const c = createClient<Database>(testUrl!, testAnonKey!, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const { error } = await c.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;
        return c;
      };

      userAClient = await signIn(emailA);
      userBClient = await signIn(emailB);
      userCClient = await signIn(emailC);

      guestClient = createClient<Database>(testUrl!, testAnonKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const gRes = await guestClient.auth.signInAnonymously();
      if (gRes.error || !gRes.data.user) throw gRes.error ?? new Error("Failed Guest");
      guestId = gRes.data.user.id;

      // Seed fixtures: default category + per-user custom categories
      const { data: cat } = await userAClient
        .from("categories")
        .select("id")
        .is("user_id", null)
        .limit(1)
        .single();
      defaultCatId = cat!.id;

      const { data: catA } = await userAClient
        .from("categories")
        .insert({
          user_id: userAId,
          name: `AlphaPriv-${stamp}`,
          icon: "Tag",
          kind: "discretionary",
        })
        .select("id")
        .single();
      userACatId = catA!.id;

      const { data: catB } = await userBClient
        .from("categories")
        .insert({ user_id: userBId, name: `BetaPriv-${stamp}`, icon: "Tag", kind: "discretionary" })
        .select("id")
        .single();
      userBCatId = catB!.id;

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
      await userBClient
        .from("group_members")
        .insert({ group_id: groupBId, user_id: userBId, share: 1 });
    });

    afterAll(async () => {
      if (admin) {
        if (userAId) await admin.auth.admin.deleteUser(userAId);
        if (userBId) await admin.auth.admin.deleteUser(userBId);
        if (userCId) await admin.auth.admin.deleteUser(userCId);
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
        { stdio: "inherit" },
      );
    });

    it("anon cannot query tables or call revoked RPCs; internal RPCs reject authenticated users", async () => {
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
        ["award_points", { _user: userAId, _points: 10, _reason: "x", _on: "2026-12-01" }],
        ["grant_badge", { _user: userAId, _code: "x" }],
      ] as const;

      for (const [fn, args] of rpcs) {
        const res = args
          ? await (
              anonClient.rpc as unknown as (f: string, a: object) => Promise<{ error: unknown }>
            )(fn, args)
          : await (anonClient.rpc as unknown as (f: string) => Promise<{ error: unknown }>)(fn);
        expect(res.error, `anon should not execute ${fn}`).toBeTruthy();
      }

      const authAward = await (
        userAClient.rpc as unknown as (f: string, a: object) => Promise<{ error: unknown }>
      )("award_points", { _user: userAId, _points: 10, _reason: "x", _on: "2026-12-01" });
      expect(authAward.error).toBeTruthy();

      const authBadge = await (
        userAClient.rpc as unknown as (f: string, a: object) => Promise<{ error: unknown }>
      )("grant_badge", { _user: userAId, _code: "x" });
      expect(authBadge.error).toBeTruthy();
    });

    it("blocks cross-user expense access and enforces private profile RPC & column restrictions", async () => {
      const { data: leakedExp } = await userAClient
        .from("expenses")
        .select("id")
        .eq("id", userBExpenseId);
      expect(leakedExp ?? []).toHaveLength(0);

      await userAClient.from("expenses").update({ amount: 1 }).eq("id", userBExpenseId);
      const { data: bCheck } = await userBClient
        .from("expenses")
        .select("amount")
        .eq("id", userBExpenseId)
        .single();
      expect(Number(bCheck?.amount)).toBe(500);

      // Cross-user direct SELECT on private profile columns must be denied
      for (const privateCol of ["monthly_income", "username_changes", "username_period_start"]) {
        const { error: otherErr } = await userAClient
          .from("profiles")
          .select(privateCol as never)
          .eq("id", userBId);
        expect(otherErr, `cross-user SELECT on ${privateCol} must be denied`).toBeTruthy();

        const { error: selfErr } = await userAClient
          .from("profiles")
          .select(privateCol as never)
          .eq("id", userAId);
        expect(selfErr, `owner direct SELECT on ${privateCol} must be denied`).toBeTruthy();
      }

      // get_my_private_profile() returns strictly caller's own private row (valid for normal users & guests)
      const callPrivateProfile = async (client: SupabaseClient<Database>) =>
        (
          client as unknown as {
            rpc: (fn: "get_my_private_profile") => Promise<{
              data: Array<{ id: string; monthly_income: number; username_changes: number }> | null;
              error: unknown;
            }>;
          }
        ).rpc("get_my_private_profile");

      const privA = await callPrivateProfile(userAClient);
      expect(privA.error).toBeNull();
      expect(privA.data).toHaveLength(1);
      expect(privA.data![0]?.id).toBe(userAId);

      const privB = await callPrivateProfile(userBClient);
      expect(privB.error).toBeNull();
      expect(privB.data).toHaveLength(1);
      expect(privB.data![0]?.id).toBe(userBId);
      expect(Number(privB.data![0]?.monthly_income)).toBe(123456);

      const privGuest = await callPrivateProfile(guestClient);
      expect(privGuest.error).toBeNull();
      expect(privGuest.data).toHaveLength(1);
      expect(privGuest.data![0]?.id).toBe(guestId);
    });

    it("blocks username bypass and enforces atomic FOR UPDATE concurrency and input rules", async () => {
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

      const { error: periodErr } = await userAClient
        .from("profiles")
        .update({ username_period_start: "2020-01-01T00:00:00Z" })
        .eq("id", userAId);
      expect(periodErr).toBeTruthy();

      const { error: incomeMutErr } = await userAClient
        .from("profiles")
        .update({ monthly_income: 999999 })
        .eq("id", userAId);
      expect(incomeMutErr).toBeTruthy();

      const { error: nameErr } = await userAClient
        .from("profiles")
        .update({ display_name: "Alpha Updated" })
        .eq("id", userAId);
      expect(nameErr).toBeNull();

      // NULL and invalid inputs rejected
      const nullRes = await userAClient.rpc("set_username", { u: null as never });
      expect(nullRes.error).toBeTruthy();
      const shortRes = await userAClient.rpc("set_username", { u: "ab" });
      expect(shortRes.error).toBeTruthy();
      const symRes = await userAClient.rpc("set_username", { u: "bad!handle" });
      expect(symRes.error).toBeTruthy();

      // Claim a handle, then verify idempotent same-name update does not consume quota
      const newHandle = `alpha_${String(stamp).slice(-6)}`;
      const { data: claimed, error: rpcErr } = await userAClient.rpc("set_username", {
        u: newHandle,
      });
      expect(rpcErr).toBeNull();
      expect(claimed).toBe(newHandle);

      const { data: sameRes, error: sameErr } = await userAClient.rpc("set_username", {
        u: newHandle.toUpperCase(),
      });
      expect(sameErr).toBeNull();
      expect(sameRes).toBe(newHandle);

      const { data: privAfterSame } = await (
        userAClient as unknown as {
          rpc: (
            fn: "get_my_private_profile",
          ) => Promise<{ data: Array<{ username_changes: number }> | null }>;
        }
      ).rpc("get_my_private_profile");
      expect(privAfterSame![0]?.username_changes).toBe(1);

      // Uniqueness conflict rejected cleanly
      const conflictRes = await userBClient.rpc("set_username", { u: newHandle });
      expect(conflictRes.error).toBeTruthy();

      // Concurrency: set User C at username_changes = 2, then fire 5 simultaneous requests
      await admin.from("profiles").update({ username_changes: 2 }).eq("id", userCId);
      const raceHandles = [0, 1, 2, 3, 4].map((n) => `race_${n}_${String(stamp).slice(-5)}`);
      const raceResults = await Promise.all(
        raceHandles.map((h) => userCClient.rpc("set_username", { u: h })),
      );
      const successes = raceResults.filter((r) => !r.error);
      const failures = raceResults.filter((r) => Boolean(r.error));
      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(4);

      const { data: privC } = await (
        userCClient as unknown as {
          rpc: (
            fn: "get_my_private_profile",
          ) => Promise<{ data: Array<{ username_changes: number }> | null }>;
        }
      ).rpc("get_my_private_profile");
      expect(privC![0]?.username_changes).toBe(3);

      // Missing profile produces controlled error
      const ghostEmail = `phase1a-no-profile-${stamp}@example.com`;
      const ghostRes = await admin.auth.admin.createUser({
        email: ghostEmail,
        password: pass,
        email_confirm: true,
      });
      const ghostId = ghostRes.data.user!.id;
      await admin.from("profiles").delete().eq("id", ghostId);
      const ghostClient = createClient<Database>(testUrl!, testAnonKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      await ghostClient.auth.signInWithPassword({ email: ghostEmail, password: pass });
      const missingProfRes = await ghostClient.rpc("set_username", {
        u: `ghost_${String(stamp).slice(-5)}`,
      });
      expect(missingProfRes.error).toBeTruthy();
      await admin.auth.admin.deleteUser(ghostId);
    });

    it("enforces category ownership across expenses, budgets, groups, wishlist_items, and mark_wishlist_bought", async () => {
      // Positive writes: default system category and own custom category
      const { data: ownExp, error: ownExpErr } = await userAClient
        .from("expenses")
        .insert({
          user_id: userAId,
          category_id: userACatId,
          amount: 25,
          spent_on: "2026-12-01",
        })
        .select("id")
        .single();
      expect(ownExpErr).toBeNull();

      const { error: ownBudgetErr } = await userAClient.from("budgets").insert({
        user_id: userAId,
        category_id: userACatId,
        month: "2026-12-01",
        limit_amount: 1000,
      });
      expect(ownBudgetErr).toBeNull();

      const { data: ownBudget, error: defBudgetErr } = await userAClient
        .from("budgets")
        .insert({
          user_id: userAId,
          category_id: defaultCatId,
          month: "2026-11-01",
          limit_amount: 500,
        })
        .select("id")
        .single();
      expect(defBudgetErr).toBeNull();

      const { data: ownWish, error: ownWishErr } = await userAClient
        .from("wishlist_items")
        .insert({
          user_id: userAId,
          name: "Headphones",
          price: 200,
          category_id: userACatId,
        })
        .select("id")
        .single();
      expect(ownWishErr).toBeNull();

      const { error: ownGrpCatErr } = await userAClient
        .from("groups")
        .update({ category_id: userACatId })
        .eq("id", groupAId);
      expect(ownGrpCatErr).toBeNull();

      // Negative writes: User A cannot assign User B's private category anywhere
      const { error: expInsCatErr } = await userAClient.from("expenses").insert({
        user_id: userAId,
        category_id: userBCatId,
        amount: 15,
        spent_on: "2026-12-01",
      });
      expect(expInsCatErr).toBeTruthy();

      const { error: expUpdCatErr } = await userAClient
        .from("expenses")
        .update({ category_id: userBCatId })
        .eq("id", ownExp!.id);
      expect(expUpdCatErr).toBeTruthy();

      const { error: budInsCatErr } = await userAClient.from("budgets").insert({
        user_id: userAId,
        category_id: userBCatId,
        month: "2026-10-01",
        limit_amount: 100,
      });
      expect(budInsCatErr).toBeTruthy();

      const { error: budUpdCatErr } = await userAClient
        .from("budgets")
        .update({ category_id: userBCatId })
        .eq("id", ownBudget!.id);
      expect(budUpdCatErr).toBeTruthy();

      const { error: grpInsCatErr } = await userAClient.from("groups").insert({
        owner_id: userAId,
        name: "Bad Cat Group",
        category_id: userBCatId,
      });
      expect(grpInsCatErr).toBeTruthy();

      const { error: grpUpdCatErr } = await userAClient
        .from("groups")
        .update({ category_id: userBCatId })
        .eq("id", groupAId);
      expect(grpUpdCatErr).toBeTruthy();

      const { error: wishInsCatErr } = await userAClient.from("wishlist_items").insert({
        user_id: userAId,
        name: "Bad Cat Wish",
        price: 50,
        category_id: userBCatId,
      });
      expect(wishInsCatErr).toBeTruthy();

      const { error: wishUpdCatErr } = await userAClient
        .from("wishlist_items")
        .update({ category_id: userBCatId })
        .eq("id", ownWish!.id);
      expect(wishUpdCatErr).toBeTruthy();

      const { error: rpcBoughtCatErr } = await userAClient.rpc("mark_wishlist_bought", {
        item: ownWish!.id,
        log_expense: true,
        expense_category: userBCatId,
        spent: "2026-12-01",
      });
      expect(rpcBoughtCatErr).toBeTruthy();

      const { data: wishCheck } = await userAClient
        .from("wishlist_items")
        .select("status")
        .eq("id", ownWish!.id)
        .single();
      expect(wishCheck?.status).toBe("planned");
    });

    it("blocks group_members cross-group update and enforces expenses group_id rules", async () => {
      const { error: moveErr } = await userAClient
        .from("group_members")
        .update({ group_id: groupBId })
        .eq("group_id", groupAId)
        .eq("user_id", userAId);
      expect(moveErr).toBeTruthy();

      await userAClient
        .from("group_members")
        .update({ share: 9 })
        .eq("group_id", groupBId)
        .eq("user_id", userBId);
      const { data: gmBCheck } = await admin
        .from("group_members")
        .select("share")
        .eq("group_id", groupBId)
        .eq("user_id", userBId)
        .single();
      expect(Number(gmBCheck?.share)).toBe(1);

      const { error: validShareErr } = await userAClient
        .from("group_members")
        .update({ share: 2 })
        .eq("group_id", groupAId)
        .eq("user_id", userAId);
      expect(validShareErr).toBeNull();

      // Cross-group expense insert blocked
      const { error: injErr } = await userAClient.from("expenses").insert({
        user_id: userAId,
        category_id: defaultCatId,
        amount: 99,
        group_id: groupBId,
        spent_on: "2026-12-01",
      });
      expect(injErr).toBeTruthy();

      const { data: ownExp } = await userAClient
        .from("expenses")
        .insert({
          user_id: userAId,
          category_id: defaultCatId,
          amount: 42,
          spent_on: "2026-12-01",
        })
        .select("id")
        .single();
      const { error: moveExpErr } = await userAClient
        .from("expenses")
        .update({ group_id: groupBId })
        .eq("id", ownExp!.id);
      expect(moveExpErr).toBeTruthy();

      // Updating own expense with unchanged group_id succeeds even after leaving the group
      const { data: sharedGroup } = await userBClient
        .from("groups")
        .insert({ owner_id: userBId, name: "Shared Temp" })
        .select("id")
        .single();
      await userBClient
        .from("group_members")
        .insert({ group_id: sharedGroup!.id, user_id: userAId, share: 1 });

      const { data: sharedExp } = await userAClient
        .from("expenses")
        .insert({
          user_id: userAId,
          category_id: defaultCatId,
          amount: 120,
          group_id: sharedGroup!.id,
          spent_on: "2026-12-01",
        })
        .select("id")
        .single();

      await userAClient
        .from("group_members")
        .delete()
        .eq("group_id", sharedGroup!.id)
        .eq("user_id", userAId);

      const { error: unchangedGroupUpdErr } = await userAClient
        .from("expenses")
        .update({ amount: 150, note: "Edited after leaving" })
        .eq("id", sharedExp!.id);
      expect(unchangedGroupUpdErr).toBeNull();

      const { error: reassignForeignErr } = await userAClient
        .from("expenses")
        .update({ group_id: groupBId })
        .eq("id", sharedExp!.id);
      expect(reassignForeignErr).toBeTruthy();

      // Group membership does NOT leak personal expenses (userBExpenseId has group_id = null)
      const { data: bPersonalLeak } = await userAClient
        .from("expenses")
        .select("id")
        .eq("id", userBExpenseId);
      expect(bPersonalLeak ?? []).toHaveLength(0);
    });

    it("enforces guest restrictions while preserving guest personal usage", async () => {
      const { data: otherProfiles } = await guestClient
        .from("profiles")
        .select("id")
        .eq("id", userAId);
      expect(otherProfiles ?? []).toHaveLength(0);

      const { error: frErr } = await guestClient
        .from("friendships")
        .insert({ requester_id: guestId, addressee_id: userAId });
      expect(frErr).toBeTruthy();

      const { error: userErr } = await guestClient.rpc("set_username", { u: "guest_hack" });
      expect(userErr).toBeTruthy();

      const { error: privErr } = await guestClient
        .from("profiles")
        .update({ privacy: "public" })
        .eq("id", guestId);
      expect(privErr).toBeTruthy();

      const { error: gUpd } = await guestClient
        .from("profiles")
        .update({ display_name: "Guest Saver", currency: "INR" })
        .eq("id", guestId);
      expect(gUpd).toBeNull();

      const { error: syncErr } = await guestClient.rpc("sync_gamification");
      expect(syncErr).toBeNull();
    });

    it("enforces friendship INSERT/UPDATE/DELETE authorization and immediate block visibility cutoff", async () => {
      // Unauthorized INSERT attempts blocked
      const { error: directAcceptErr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userAId, addressee_id: userBId, status: "accepted" });
      expect(directAcceptErr).toBeTruthy();

      const { error: directDeclinedErr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userAId, addressee_id: userBId, status: "declined" });
      expect(directDeclinedErr).toBeTruthy();

      const { error: directBlockedErr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userAId, addressee_id: userBId, status: "blocked" });
      expect(directBlockedErr).toBeTruthy();

      const { error: manipAddresseeShareErr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userAId, addressee_id: userBId, addressee_share: "full" });
      expect(manipAddresseeShareErr).toBeTruthy();

      const { error: manipReqShareErr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userAId, addressee_id: userBId, requester_share: "full" });
      expect(manipReqShareErr).toBeTruthy();

      const { error: spoofReqErr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userBId, addressee_id: userCId });
      expect(spoofReqErr).toBeTruthy();

      const { error: selfFriendErr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userAId, addressee_id: userAId });
      expect(selfFriendErr).toBeTruthy();

      // Legitimate pending request succeeds with default summary sharing
      const { data: fr, error: legErr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userAId, addressee_id: userBId })
        .select("id,status,requester_share,addressee_share")
        .single();
      expect(legErr).toBeNull();
      expect(fr?.status).toBe("pending");
      expect(fr?.requester_share).toBe("summary");
      expect(fr?.addressee_share).toBe("summary");
      const friendshipId = fr!.id;

      // Active reverse pair insert blocked
      const { error: revErr } = await userBClient
        .from("friendships")
        .insert({ requester_id: userBId, addressee_id: userAId });
      expect(revErr).toBeTruthy();

      // Third-party delete blocked
      await userCClient.from("friendships").delete().eq("id", friendshipId);
      const { data: stillExists } = await admin
        .from("friendships")
        .select("id")
        .eq("id", friendshipId)
        .single();
      expect(stillExists?.id).toBe(friendshipId);

      // UPDATE guards
      const { error: selfAccErr } = await userAClient
        .from("friendships")
        .update({ status: "accepted" })
        .eq("id", friendshipId);
      expect(selfAccErr).toBeTruthy();

      const { error: swapAddresseeErr } = await userAClient
        .from("friendships")
        .update({ addressee_id: guestId })
        .eq("id", friendshipId);
      expect(swapAddresseeErr).toBeTruthy();

      const { error: swapRequesterErr } = await userAClient
        .from("friendships")
        .update({ requester_id: userBId })
        .eq("id", friendshipId);
      expect(swapRequesterErr).toBeTruthy();

      const { error: blockStatusErr } = await userAClient
        .from("friendships")
        .update({ status: "blocked" })
        .eq("id", friendshipId);
      expect(blockStatusErr).toBeTruthy();

      const { error: tamperShareErr } = await userBClient
        .from("friendships")
        .update({ requester_share: "full" })
        .eq("id", friendshipId);
      expect(tamperShareErr).toBeTruthy();

      // Addressee accepts and owners update their own share levels
      const { error: acceptErr } = await userBClient
        .from("friendships")
        .update({ status: "accepted" })
        .eq("id", friendshipId);
      expect(acceptErr).toBeNull();

      const { error: revertPendingErr } = await userBClient
        .from("friendships")
        .update({ status: "pending" })
        .eq("id", friendshipId);
      expect(revertPendingErr).toBeTruthy();

      const { error: reqShareErr } = await userAClient
        .from("friendships")
        .update({ requester_share: "full" })
        .eq("id", friendshipId);
      expect(reqShareErr).toBeNull();

      // User B can see User A's budget/expense while requester_share = 'full'
      const { data: sharedWithB } = await userBClient
        .from("budgets")
        .select("id")
        .eq("user_id", userAId);
      expect((sharedWithB ?? []).length).toBeGreaterThan(0);

      // Direct block via blocks table immediately severs visibility & cleans friendship
      const { error: blkErr } = await userAClient
        .from("blocks")
        .insert({ blocker_id: userAId, blocked_id: userBId });
      expect(blkErr).toBeNull();

      const { data: postBlockBudgets } = await userBClient
        .from("budgets")
        .select("id")
        .eq("user_id", userAId);
      expect(postBlockBudgets ?? []).toHaveLength(0);

      const { data: postBlockPoints } = await userBClient
        .from("points_log")
        .select("id")
        .eq("user_id", userAId);
      expect(postBlockPoints ?? []).toHaveLength(0);

      const { data: postBlockBadges } = await userBClient
        .from("user_badges")
        .select("id")
        .eq("user_id", userAId);
      expect(postBlockBadges ?? []).toHaveLength(0);

      const { error: blockedReqErr } = await userBClient
        .from("friendships")
        .insert({ requester_id: userBId, addressee_id: userAId });
      expect(blockedReqErr).toBeTruthy();

      const { error: blockerReqErr } = await userAClient
        .from("friendships")
        .insert({ requester_id: userAId, addressee_id: userBId });
      expect(blockerReqErr).toBeTruthy();

      const { error: blockedReactionErr } = await userBClient
        .from("reactions")
        .insert({ from_user: userBId, to_user: userAId, kind: "cheer" });
      expect(blockedReactionErr).toBeTruthy();

      const { error: blockedGroupAddErr } = await userAClient
        .from("group_members")
        .insert({ group_id: groupAId, user_id: userBId, share: 1 });
      expect(blockedGroupAddErr).toBeTruthy();
    });
  },
);
