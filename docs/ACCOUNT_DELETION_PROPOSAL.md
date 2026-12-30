# SpendItWise — Self-Service Account Deletion Architecture Proposal (`SW-P1-03`)

**Status:** **PROPOSAL ONLY — NOT APPLIED TO DATABASE.** Requires explicit user approval before creating a migration or executing SQL.  
**Date:** 2026-12-30  
**Target Supabase Ref:** `oxsnubephyhdpjrldzqz` (PostgreSQL `41/41` migrations applied)

---

## 1. Why the Earlier Two-Stage Approach Was Rejected

The earlier draft deleted `public.*` financial records inside one RPC transaction and then called `auth.admin.deleteUser()` in a second HTTP call. If the second call failed (network blip, timeout, Auth API 5xx, rate limit), the user ended up with **no financial data but an active login**, which is an unrecoverable partial-deletion state.

## 2. Recommended Solution: Single-Transaction Atomic Deletion RPC

All authoritative RPCs (`record_ledger_transaction`, `update_ledger_transaction`) are owned by PostgreSQL role **`postgres`**, which also owns/can execute deletes on `auth.users` inside a `SECURITY DEFINER` function. Deleting every user-owned `public.*` row in strict topological order **and** `auth.users` **inside one single PostgreSQL transaction** guarantees:

- **Zero partial deletion:** If any FK constraint, trigger, or lock check fails, PostgreSQL rolls back **100%** of both `public.*` and `auth.users`.
- **Zero privileged keys exposed to clients:** No `SUPABASE_SERVICE_ROLE_KEY` is required on the client (and none is even needed in a server route when invoked cleanly with the user's verified JWT — optional server wrapper still validates fresh auth and rate limits!).
- **Strict identity derivation:** `v_uid := auth.uid()` comes strictly from the verified JWT. **No client-supplied `user_id` parameter is accepted.**
- **Concurrency safety:** Acquires a transaction-scoped advisory lock (`pg_advisory_xact_lock`) on the user ID and locks the user's `profiles` row `FOR UPDATE`, paired with `SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '30s';` so concurrent financial writes serialize cleanly and fail cleanly after deletion begins.
- **Session revocation:** Deleting `auth.users` cascades `auth.sessions`, `auth.refresh_tokens` (via session cascade), `auth.identities`, `auth.mfa_factors`, and `auth.one_time_tokens` atomically inside the same commit.
- **Idempotency & retry safety:** If the user retries after a rolled-back failure (timeout/lock conflict), the database is completely intact and the retry succeeds cleanly. If the user's session is already deleted, the JWT is rejected (`42501` / `401`) and the client clears local storage & treats deletion as complete.

> **Prerequisite check before applying:** On Supabase hosted Postgres, confirm in a non-production test branch/project (or inside a reviewed single migration) that role `postgres` retains `DELETE` privilege on `auth.users`. If a future Supabase platform policy restricts `DELETE` on `auth.users` from `postgres`, use **Option B (Durable State-Machine Fallback)** in Section 5 below.

---

## 3. Shared Financial & Social Records Behavior (Verified from `pg_constraint`)

| Relationship                       | Constraint                                                                                                           | On Delete Effect                                                                                             | User Protection                                                                                                 |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| Groups owned by deleting user      | `groups_owner_id_fkey` (`CASCADE`), `group_members_group_id_fkey` (`CASCADE`), `expenses_group_id_fkey` (`SET NULL`) | Owned groups dissolve; **other members' personal expenses stay intact** with `group_id = NULL`.              | Confirmation dialog explicitly displays the count of owned groups with other members and warns before deleting. |
| Groups the user joined (not owner) | `group_members_user_id_fkey` (`CASCADE`)                                                                             | Only the deleting user's membership row is removed; group & other members unaffected.                        | Safe.                                                                                                           |
| Friendships / Blocks / Reactions   | `ON DELETE CASCADE` on both sides                                                                                    | Only edges involving `v_uid` are removed; other users' ledgers unaffected.                                   | Safe.                                                                                                           |
| Ledger postings invariant trigger  | `trg_ledger_postings_invariants` (`DEFERRABLE INITIALLY DEFERRED`)                                                   | `enforce_ledger_posting_invariants()` returns `NULL` when parent `ledger_transactions` row no longer exists. | Deleting `ledger_transactions` (`tx_type = 'refund'` first, then all) cascades `ledger_postings` cleanly.       |
| System categories & income sources | `user_id IS NULL`                                                                                                    | Never touched (`WHERE user_id = v_uid`).                                                                     | Safe.                                                                                                           |

---

## 4. Proposed Migration SQL (NOT Applied — For Approval)

```sql
-- Proposed file: supabase/migrations/YYYYMMDDHHMMSS_self_service_account_deletion.sql
-- DO NOT APPLY WITHOUT EXPLICIT USER APPROVAL.

CREATE OR REPLACE FUNCTION public.delete_my_account(
  p_confirmation text,
  p_require_recent_auth_seconds integer DEFAULT 600
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_anon boolean;
  v_iat bigint;
  v_session_age_sec bigint;
  v_owned_groups int;
  v_deleted_users int;
  v_leftover int;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF btrim(COALESCE(p_confirmation, '')) <> 'DELETE MY ACCOUNT' THEN
    RAISE EXCEPTION 'Type DELETE MY ACCOUNT exactly to confirm permanent deletion.' USING ERRCODE = '22023';
  END IF;

  -- Enforce fresh authentication (default: signed in or re-authenticated within last 10 minutes)
  SELECT is_anonymous INTO v_is_anon FROM auth.users WHERE id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found.' USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(v_is_anon, false) = false THEN
    v_iat := NULLIF(auth.jwt() ->> 'iat', '')::bigint;
    IF v_iat IS NULL THEN
      RAISE EXCEPTION 'Recent authentication could not be verified. Please sign in again.' USING ERRCODE = '42501';
    END IF;
    v_session_age_sec := EXTRACT(EPOCH FROM now())::bigint - v_iat;
    IF v_session_age_sec > GREATEST(60, LEAST(COALESCE(p_require_recent_auth_seconds, 600), 1800)) THEN
      RAISE EXCEPTION 'Please sign out and sign in again before deleting your account.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SET LOCAL lock_timeout = '5s';
  SET LOCAL statement_timeout = '30s';

  -- Serialize concurrent writes / duplicate delete requests for this user
  PERFORM pg_advisory_xact_lock(hashtext('spenditwise_delete_account:' || v_uid::text));
  PERFORM 1 FROM public.profiles WHERE id = v_uid FOR UPDATE;
  PERFORM 1 FROM public.financial_accounts WHERE user_id = v_uid FOR UPDATE;

  SELECT count(*)::int INTO v_owned_groups
  FROM public.groups g
  WHERE g.owner_id = v_uid
    AND EXISTS (
      SELECT 1 FROM public.group_members gm
      WHERE gm.group_id = g.id AND gm.user_id <> v_uid
    );

  -- Strict topological deletion order matching verified pg_constraint RESTRICT/NO ACTION FKs
  DELETE FROM public.ledger_audit_log WHERE user_id = v_uid;
  DELETE FROM public.investment_events WHERE user_id = v_uid;
  DELETE FROM public.investment_holdings WHERE user_id = v_uid;
  DELETE FROM public.ledger_transactions WHERE user_id = v_uid AND tx_type = 'refund';
  DELETE FROM public.ledger_transactions WHERE user_id = v_uid;
  DELETE FROM public.ledger_payment_groups WHERE user_id = v_uid;
  DELETE FROM public.recurring_rules WHERE user_id = v_uid;
  DELETE FROM public.wishlist_items WHERE user_id = v_uid;
  DELETE FROM public.budgets WHERE user_id = v_uid;
  DELETE FROM public.expenses WHERE user_id = v_uid;
  DELETE FROM public.credit_card_statements WHERE user_id = v_uid;
  DELETE FROM public.credit_card_details WHERE user_id = v_uid;
  DELETE FROM public.loan_installments WHERE user_id = v_uid;
  DELETE FROM public.loans WHERE user_id = v_uid;
  DELETE FROM public.financial_accounts WHERE user_id = v_uid;
  DELETE FROM public.categories WHERE user_id = v_uid;
  DELETE FROM public.income_sources WHERE user_id = v_uid;

  -- Atomic Auth deletion (cascades profiles, user_preferences, points_log, user_badges,
  -- reports, reactions, blocks, friendships, groups, group_members, auth.sessions, auth.identities)
  DELETE FROM auth.users WHERE id = v_uid;
  GET DIAGNOSTICS v_deleted_users = ROW_COUNT;
  IF v_deleted_users <> 1 THEN
    RAISE EXCEPTION 'Account deletion invariant failed (deleted=%).', v_deleted_users;
  END IF;

  SELECT (
    (SELECT count(*) FROM public.profiles WHERE id = v_uid) +
    (SELECT count(*) FROM public.financial_accounts WHERE user_id = v_uid) +
    (SELECT count(*) FROM public.ledger_transactions WHERE user_id = v_uid) +
    (SELECT count(*) FROM public.ledger_postings WHERE user_id = v_uid)
  )::int INTO v_leftover;
  IF v_leftover <> 0 THEN
    RAISE EXCEPTION 'Account deletion left % residual row(s); rolled back.', v_leftover;
  END IF;

  -- No financial amounts, emails, or PII returned or logged
  RETURN jsonb_build_object(
    'deleted', true,
    'dissolved_shared_groups', v_owned_groups
  );
END $$;

REVOKE ALL ON FUNCTION public.delete_my_account(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account(text, integer) TO authenticated;
```

> **Note on `p_require_recent_auth_seconds` hardening:** Because the client shouldn't widen the freshness window, before applying we can drop the second parameter completely and hardcode **`600` seconds (10 minutes)** directly inside the SQL body (matching `auth.sessions` / `iat` check). Recommended!

---

## 5. Option B — Durable Recoverable Fallback (Only If Hosted Auth Restricts `DELETE FROM auth.users`)

If a Supabase environment disallows `DELETE FROM auth.users` inside `SECURITY DEFINER`:

1. Add table `public.account_deletion_requests (user_id uuid PRIMARY KEY, state text CHECK (state IN ('pending_data','pending_auth','completed','failed')), attempts int, last_error_code text, requested_at timestamptz, updated_at timestamptz)` with RLS denying direct client writes.
2. Step 1 RPC locks `profiles` (`FOR UPDATE`), sets `state = 'pending_data'`, and blocks all ledger write RPCs whenever a deletion request row exists (`app_private.assert_account_not_deleting(v_uid)`).
3. Server-only Edge/Nitro endpoint (with `SUPABASE_SERVICE_ROLE_KEY`, never `VITE_`) completes topological data wipe (`state = 'pending_auth'`), calls `auth.admin.deleteUser(v_uid)`, and marks `completed` (or retries safely via idempotent scheduled sweep / user retry).
4. **Even under Option B**, the user cannot accidentally write new financial records into a half-deleted account.

---

## 6. Frontend UX Flow (After SQL Approval)

1. Located in **Profile → Danger zone → Delete account** (hidden for logged-out visitors; guests keep **End guest session**, or may also delete cleanly).
2. Dialog explains: permanent deletion of all accounts, transactions, cards, loans, investments, budgets, goals, and owned shared groups; **other group members' personal records remain intact**.
3. Prominent **Export complete CSV first** button (reuses Reports CSV export before confirmation).
4. Requires typing `DELETE MY ACCOUNT` + fresh sign-in check (`<= 10 min`). If stale, prompts re-authentication via `/auth` before allowing submission.
5. On success: calls `clearOfflineDrafts(userId)`, posts `CLEAR_SHELL_NAV` to `sw.js`, cancels/clears React Query cache, calls `supabase.auth.signOut({ scope: "local" })`, and shows confirmation message.
6. **Zero PII or financial details logged** to console or server logs.

---

## 7. Required Test Plan (Isolated Synthetic Accounts Only — Never Personal Account)

1. Synthetic user with: Bank + Cash + Credit Card + Statement + Reducing Loan + Paid EMI payment group + Investment holding + Buy/Sell events + Recurring rule + Budget + Wishlist item + Expense with Refund + Custom Category + Custom Income Source + Friendship + Owned Shared Group with synthetic Friend B (who has their own expense referencing that group).
2. Assert **stale JWT (>10 min)** rejected (`42501`).
3. Assert **wrong confirmation text** rejected (`22023`).
4. Assert **cannot delete another user** (no target user ID parameter exists).
5. Assert **valid deletion succeeds atomically**: 0 rows across all 27 `public.*` tables & `auth.users` for User A; **Friend B's account, profile, and personal expense remain 100% intact** (`group_id = NULL`); `41` migrations and system records untouched.
6. Assert **offline queue & SW `/` cache wiped** on client.
