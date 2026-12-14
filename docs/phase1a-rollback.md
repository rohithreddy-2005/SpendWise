# Phase 1A Rollback & Recovery Strategy

> **Important Security Rule:** Never blindly restore insecure permissions (`GRANT SELECT ON public.profiles TO authenticated` or disabling RLS) as a production rollback step. Follow the safe reverse-recovery order below so sensitive financial columns, friendship guards, and category/group ownership protections remain intact.

---

## Safe Emergency Recovery Rules

1. **If the frontend / server app malfunctions right after deploying app code (before Contract `20261211180300`):**
   - Keep `20261211180000`, `20261211180100` (`get_my_private_profile()`), and `20261211180200` applied. They are backward-compatible with both old and new app code.
   - Roll back only the app deployment (or fix the missing `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` host env vars) without weakening database security.
2. **If an issue occurs AFTER applying Contract (`20261211180300`):**
   - **Preferred recovery:** Forward-fix the application query to select only explicit non-sensitive columns (`PROFILE_PUBLIC_COLUMNS`) and call `get_my_private_profile()` for `monthly_income` / `username_changes`.
   - **Do NOT blindly run `GRANT SELECT ON public.profiles TO authenticated;` in production**, because that immediately re-exposes every user's `monthly_income` and `username_changes` across public/friend `profiles` queries. If an emergency hotfix must support a legacy client temporarily while keeping financial data isolated, inspect the exact breaking query and temporarily expose only a non-sensitive column (never `monthly_income`) or deploy the patched app build immediately.

---

## Controlled SQL Rollback Scripts (Test / Dev / Specific Migration Revert)

Apply in reverse order (`20261214200000` → `20261211180300` → `20261211180200` → `20261211180100` → `20261211180000`). Never place rollback scripts inside `supabase/migrations/`.

### 0. Rollback `20261214200000_phase1a_seed_default_categories_and_privileges.sql`

> Do **not** delete seeded system default categories if user expenses/budgets reference them. Only drop added indexes if needed; never restore `TRUNCATE`/`TRIGGER` grants to `authenticated` or write grants on `points_log`/`user_badges` in production.

```sql
DROP INDEX IF EXISTS public.blocks_blocked_id_idx;
DROP INDEX IF EXISTS public.budgets_category_id_idx;
DROP INDEX IF EXISTS public.expenses_category_id_idx;
DROP INDEX IF EXISTS public.friendships_addressee_id_idx;
DROP INDEX IF EXISTS public.group_members_user_id_idx;
DROP INDEX IF EXISTS public.groups_category_id_idx;
DROP INDEX IF EXISTS public.groups_owner_id_idx;
DROP INDEX IF EXISTS public.reactions_from_user_idx;
DROP INDEX IF EXISTS public.reactions_to_user_idx;
DROP INDEX IF EXISTS public.wishlist_items_bought_expense_id_idx;
DROP INDEX IF EXISTS public.wishlist_items_category_id_idx;
```

### 1. Rollback `20261211180300_phase1a_profile_select_contract.sql` (Dev / Test Only — Caution in Prod)

```sql
-- WARNING: Restoring full-table SELECT re-exposes monthly_income & username_changes
-- via "read visible profiles". Prefer forward-fixing app queries in production.
GRANT SELECT ON public.profiles TO authenticated;
```

### 2. Rollback `20261211180200_phase1a_friendships_update.sql`

```sql
DROP TRIGGER IF EXISTS guard_friendships_update ON public.friendships;
DROP FUNCTION IF EXISTS public.guard_friendships_update();

DROP TRIGGER IF EXISTS guard_friendships_insert ON public.friendships;
DROP FUNCTION IF EXISTS public.guard_friendships_insert();

-- Restore prior authenticated column scope safely if reverting to 20261015190000 behavior
GRANT INSERT, UPDATE ON public.friendships TO authenticated;

DROP POLICY IF EXISTS "send friend request" ON public.friendships;
CREATE POLICY "send friend request" ON public.friendships
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = requester_id
    AND NOT app_private.is_blocked(requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );

DROP POLICY IF EXISTS "update own friendships" ON public.friendships;
CREATE POLICY "update own friendships" ON public.friendships
  FOR UPDATE TO authenticated
  USING (
    auth.uid() IN (requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  )
  WITH CHECK (
    auth.uid() IN (requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );

DROP POLICY IF EXISTS "remove own friendships" ON public.friendships;
CREATE POLICY "remove own friendships" ON public.friendships
  FOR DELETE TO authenticated
  USING (auth.uid() IN (requester_id, addressee_id));
```

### 3. Rollback `20261211180100_phase1a_profile_private_columns.sql`

> Run only AFTER reverting app code away from `get_my_private_profile()`.

```sql
REVOKE EXECUTE ON FUNCTION public.get_my_private_profile() FROM authenticated, service_role;
DROP FUNCTION IF EXISTS public.get_my_private_profile();
```

### 4. Rollback `20261211180000_phase1a_security_hardening.sql`

```sql
-- Restore expenses, budgets, groups, wishlist_items policies & drop helpers
DROP POLICY IF EXISTS "read own or shared expenses" ON public.expenses;
CREATE POLICY "read own or shared expenses" ON public.expenses
  FOR SELECT TO authenticated
  USING (
    (user_id = auth.uid())
    OR ((group_id IS NOT NULL) AND app_private.is_group_member(group_id, auth.uid()))
    OR app_private.can_view_detail(auth.uid(), user_id)
  );

DROP POLICY IF EXISTS "insert own expenses" ON public.expenses;
CREATE POLICY "insert own expenses" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "update own expenses" ON public.expenses;
CREATE POLICY "update own expenses" ON public.expenses
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "insert own budgets" ON public.budgets;
CREATE POLICY "insert own budgets" ON public.budgets
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "update own budgets" ON public.budgets;
CREATE POLICY "update own budgets" ON public.budgets
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "create own groups" ON public.groups;
CREATE POLICY "create own groups" ON public.groups
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "owner updates group" ON public.groups;
CREATE POLICY "owner updates group" ON public.groups
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "insert own wishlist items" ON public.wishlist_items;
CREATE POLICY "insert own wishlist items" ON public.wishlist_items
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "update own wishlist items" ON public.wishlist_items;
CREATE POLICY "update own wishlist items" ON public.wishlist_items
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON FUNCTION app_private.expense_group_unchanged(uuid, uuid) FROM authenticated, service_role;
DROP FUNCTION IF EXISTS app_private.expense_group_unchanged(uuid, uuid);

REVOKE ALL ON FUNCTION app_private.can_use_category(uuid, uuid) FROM authenticated, service_role;
DROP FUNCTION IF EXISTS app_private.can_use_category(uuid, uuid);

-- Restore blocks trigger & are_friends()
DROP TRIGGER IF EXISTS on_block_cleanup_friendship ON public.blocks;
DROP FUNCTION IF EXISTS public.on_block_cleanup_friendship();

CREATE OR REPLACE FUNCTION app_private.are_friends(a uuid, b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE f.status = 'accepted'
      AND ((f.requester_id = a AND f.addressee_id = b) OR (f.requester_id = b AND f.addressee_id = a))
  );
$$;

-- Restore group_members policies & drop immutability trigger
DROP TRIGGER IF EXISTS guard_group_member_immutable ON public.group_members;
DROP FUNCTION IF EXISTS public.guard_group_member_immutable();

GRANT UPDATE ON public.group_members TO authenticated;

DROP POLICY IF EXISTS "owner adds members" ON public.group_members;
CREATE POLICY "owner adds members" ON public.group_members
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_id AND g.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "owner updates members" ON public.group_members;
CREATE POLICY "owner updates members" ON public.group_members
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_id AND g.owner_id = auth.uid()
    )
  )
  WITH CHECK (true);

-- Restore profiles policies and grants
DROP POLICY IF EXISTS "read visible profiles" ON public.profiles;
CREATE POLICY "read visible profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING ((id = auth.uid()) OR app_private.can_view_profile(auth.uid(), id));

GRANT INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT UPDATE ON public.reactions TO authenticated;

-- Restore prior set_username() definition (20261014220000)
CREATE OR REPLACE FUNCTION public.set_username(u text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  cur record;
  nu text := lower(trim(u));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Guests cannot claim custom usernames. Please create an account.';
  END IF;

  IF nu !~ '^[a-z0-9_]{3,20}$' THEN
    RAISE EXCEPTION 'Username must be 3-20 characters: letters, numbers or underscore';
  END IF;

  SELECT * INTO cur FROM public.profiles WHERE id = auth.uid();
  IF cur.username = nu THEN
    RETURN nu;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = nu AND id <> auth.uid()) THEN
    RAISE EXCEPTION 'That username is already taken';
  END IF;

  IF cur.username_period_start < now() - interval '1 year' THEN
    UPDATE public.profiles
       SET username_changes = 0, username_period_start = now()
     WHERE id = auth.uid();
    cur.username_changes := 0;
  END IF;

  IF cur.username_changes >= 3 THEN
    RAISE EXCEPTION 'You have used all 3 username changes for this year';
  END IF;

  UPDATE public.profiles
     SET username = nu, username_changes = cur.username_changes + 1
   WHERE id = auth.uid();

  RETURN nu;
END $$;
```
