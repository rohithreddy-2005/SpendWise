-- ====================================================================
-- Migration: Phase 1A Database & RLS Security Hardening
-- File: supabase/migrations/20261211180000_phase1a_security_hardening.sql
-- Scope:
--   - Lock profile column UPDATE grants (remove custom GUC complexity)
--   - Fix set_username() concurrency with FOR UPDATE + NULL/missing guards
--   - Harden guest profile read privacy
--   - Fix group_members UPDATE/INSERT policies & immutability trigger
--   - Enforce category ownership across expenses, budgets, groups, wishlist_items
--   - Make are_friends() and group expense visibility strictly block-aware
--   - Harden SECURITY DEFINER search_path (+ pg_temp) & revoke anon/PUBLIC EXECUTE
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. Profiles: column-level UPDATE protection & atomic set_username()
-- --------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM authenticated;
GRANT UPDATE (
  display_name,
  avatar_url,
  anonymous_leaderboard,
  currency,
  privacy,
  bio
) ON public.profiles TO authenticated;

-- Column-level UPDATE grants directly block authenticated/anon updates to id,
-- username, username_changes, username_period_start, and monthly_income, so the
-- custom transaction-local GUC bypass trigger is unnecessary.
DROP TRIGGER IF EXISTS guard_profile_username_columns ON public.profiles;
DROP FUNCTION IF EXISTS public.guard_profile_username_columns();

-- Update set_username(): adds FOR UPDATE row locking, controlled missing-profile
-- and NULL guards, race-safe unique_violation handling, and pg_temp search_path.
CREATE OR REPLACE FUNCTION public.set_username(u text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  cur public.profiles%ROWTYPE;
  nu text := lower(trim(coalesce(u, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Guests cannot claim custom usernames. Please create an account.';
  END IF;

  IF u IS NULL OR nu !~ '^[a-z0-9_]{3,20}$' THEN
    RAISE EXCEPTION 'Username must be 3-20 characters: letters, numbers or underscore';
  END IF;

  SELECT * INTO cur
  FROM public.profiles
  WHERE id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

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

  BEGIN
    UPDATE public.profiles
       SET username = nu, username_changes = cur.username_changes + 1
     WHERE id = auth.uid();
  EXCEPTION
    WHEN unique_violation THEN
      RAISE EXCEPTION 'That username is already taken';
  END;

  RETURN nu;
END $$;

-- Re-harden guard_guest_profile_update() search_path and revoke PUBLIC/anon/authenticated execute
CREATE OR REPLACE FUNCTION public.guard_guest_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) THEN
    IF NEW.username IS DISTINCT FROM OLD.username THEN
      RAISE EXCEPTION 'Guests cannot change their username. Please create an account.';
    END IF;
    IF NEW.privacy IS DISTINCT FROM 'private'::public.privacy_mode THEN
      RAISE EXCEPTION 'Guest profiles must remain private. Please create an account.';
    END IF;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.guard_guest_profile_update() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_guest_profile_update() TO service_role;

-- Prevent anonymous guests from querying other users' public profiles directly
DROP POLICY IF EXISTS "read visible profiles" ON public.profiles;
CREATE POLICY "read visible profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    (id = auth.uid())
    OR (
      NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
      AND app_private.can_view_profile(auth.uid(), id)
    )
  );

-- --------------------------------------------------------------------
-- 2. Social block-awareness & cleanup trigger
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.are_friends(a uuid, b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
  SELECT NOT app_private.is_blocked(a, b) AND EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE f.status = 'accepted'
      AND ((f.requester_id = a AND f.addressee_id = b) OR (f.requester_id = b AND f.addressee_id = a))
  );
$$;

CREATE OR REPLACE FUNCTION public.on_block_cleanup_friendship()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  DELETE FROM public.friendships f
  WHERE (f.requester_id = NEW.blocker_id AND f.addressee_id = NEW.blocked_id)
     OR (f.requester_id = NEW.blocked_id AND f.addressee_id = NEW.blocker_id);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS on_block_cleanup_friendship ON public.blocks;
CREATE TRIGGER on_block_cleanup_friendship
  AFTER INSERT ON public.blocks
  FOR EACH ROW EXECUTE FUNCTION public.on_block_cleanup_friendship();

REVOKE ALL ON FUNCTION public.on_block_cleanup_friendship() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.on_block_cleanup_friendship() TO service_role;

-- --------------------------------------------------------------------
-- 3. Group membership authorization (INSERT & UPDATE)
-- --------------------------------------------------------------------
DROP POLICY IF EXISTS "owner adds members" ON public.group_members;
CREATE POLICY "owner adds members" ON public.group_members
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_id AND g.owner_id = auth.uid()
    )
    AND NOT app_private.is_blocked(auth.uid(), user_id)
    AND (
      user_id = auth.uid()
      OR NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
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
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_id AND g.owner_id = auth.uid()
    )
  );

REVOKE UPDATE ON public.group_members FROM authenticated;
GRANT UPDATE (share) ON public.group_members TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_group_member_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NEW.group_id IS DISTINCT FROM OLD.group_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'Cannot change group_id or user_id on an existing membership row';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_group_member_immutable ON public.group_members;
CREATE TRIGGER guard_group_member_immutable
  BEFORE UPDATE ON public.group_members
  FOR EACH ROW EXECUTE FUNCTION public.guard_group_member_immutable();

REVOKE ALL ON FUNCTION public.guard_group_member_immutable() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_group_member_immutable() TO service_role;

-- --------------------------------------------------------------------
-- 4. Expenses, budgets, groups & wishlist category/group enforcement
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.expense_group_unchanged(eid uuid, new_gid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.expenses e
    WHERE e.id = eid
      AND e.user_id = auth.uid()
      AND e.group_id IS NOT DISTINCT FROM new_gid
  );
$$;

CREATE OR REPLACE FUNCTION app_private.can_use_category(cid uuid, uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.categories c
    WHERE c.id = cid
      AND (c.user_id IS NULL OR c.user_id = uid)
  );
$$;

-- Enforce block check on group-shared expense visibility as well
DROP POLICY IF EXISTS "read own or shared expenses" ON public.expenses;
CREATE POLICY "read own or shared expenses" ON public.expenses
  FOR SELECT TO authenticated
  USING (
    (user_id = auth.uid())
    OR (
      group_id IS NOT NULL
      AND app_private.is_group_member(group_id, auth.uid())
      AND NOT app_private.is_blocked(auth.uid(), user_id)
    )
    OR app_private.can_view_detail(auth.uid(), user_id)
  );

DROP POLICY IF EXISTS "insert own expenses" ON public.expenses;
CREATE POLICY "insert own expenses" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND app_private.can_use_category(category_id, auth.uid())
    AND (
      group_id IS NULL
      OR app_private.is_group_member(group_id, auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.groups g
        WHERE g.id = group_id AND g.owner_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "update own expenses" ON public.expenses;
CREATE POLICY "update own expenses" ON public.expenses
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND app_private.can_use_category(category_id, auth.uid())
    AND (
      group_id IS NULL
      OR app_private.expense_group_unchanged(id, group_id)
      OR app_private.is_group_member(group_id, auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.groups g
        WHERE g.id = group_id AND g.owner_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "insert own budgets" ON public.budgets;
CREATE POLICY "insert own budgets" ON public.budgets
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND app_private.can_use_category(category_id, auth.uid())
  );

DROP POLICY IF EXISTS "update own budgets" ON public.budgets;
CREATE POLICY "update own budgets" ON public.budgets
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND app_private.can_use_category(category_id, auth.uid())
  );

DROP POLICY IF EXISTS "create own groups" ON public.groups;
CREATE POLICY "create own groups" ON public.groups
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND (
      category_id IS NULL
      OR app_private.can_use_category(category_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "owner updates group" ON public.groups;
CREATE POLICY "owner updates group" ON public.groups
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND (
      category_id IS NULL
      OR app_private.can_use_category(category_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "insert own wishlist items" ON public.wishlist_items;
CREATE POLICY "insert own wishlist items" ON public.wishlist_items
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      category_id IS NULL
      OR app_private.can_use_category(category_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "update own wishlist items" ON public.wishlist_items;
CREATE POLICY "update own wishlist items" ON public.wishlist_items
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND (
      category_id IS NULL
      OR app_private.can_use_category(category_id, auth.uid())
    )
  );

-- --------------------------------------------------------------------
-- 5. Harden search_path (+ pg_temp) & revoke anon/PUBLIC EXECUTE
-- --------------------------------------------------------------------
ALTER FUNCTION public.set_updated_at() SET search_path = 'public', 'pg_temp';
ALTER FUNCTION public.handle_new_user() SET search_path = 'public', 'pg_temp';
ALTER FUNCTION public.award_points(uuid, integer, text, date) SET search_path = 'public', 'pg_temp';
ALTER FUNCTION public.grant_badge(uuid, text) SET search_path = 'public', 'pg_temp';
ALTER FUNCTION public.on_expense_points() SET search_path = 'public', 'pg_temp';
ALTER FUNCTION public.sync_gamification() SET search_path = 'public', 'pg_temp';
ALTER FUNCTION public.username_available(text) SET search_path = 'public', 'pg_temp';
ALTER FUNCTION public.friends_leaderboard(text) SET search_path = 'public', 'app_private', 'pg_temp';
ALTER FUNCTION public.search_people(text) SET search_path = 'public', 'app_private', 'pg_temp';
ALTER FUNCTION app_private.is_blocked(uuid, uuid) SET search_path = 'public', 'pg_temp';
ALTER FUNCTION app_private.is_group_member(uuid, uuid) SET search_path = 'public', 'pg_temp';
ALTER FUNCTION app_private.can_view_detail(uuid, uuid) SET search_path = 'public', 'app_private', 'pg_temp';
ALTER FUNCTION app_private.can_view_profile(uuid, uuid) SET search_path = 'public', 'app_private', 'pg_temp';

-- Trigger / internal functions: revoke from PUBLIC, anon, authenticated
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.award_points(uuid, integer, text, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.grant_badge(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.on_expense_points() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.on_expense_points() TO service_role;
REVOKE ALL ON FUNCTION public.check_wishlist_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_wishlist_limit() TO service_role;

-- User-callable RPCs: revoke from PUBLIC, anon; allow authenticated & service_role
REVOKE ALL ON FUNCTION public.sync_gamification() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_gamification() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.friends_leaderboard(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.friends_leaderboard(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.search_people(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_people(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.username_available(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.username_available(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.set_username(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_username(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.mark_wishlist_bought(uuid, boolean, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_wishlist_bought(uuid, boolean, uuid, date) TO authenticated, service_role;

-- RLS helpers in app_private: revoke from PUBLIC, anon; keep authenticated for RLS policies
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.is_blocked(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_blocked(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.are_friends(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.are_friends(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.is_group_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_group_member(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.can_view_detail(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.can_view_detail(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.can_view_profile(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.can_view_profile(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.expense_group_unchanged(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.expense_group_unchanged(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.can_use_category(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.can_use_category(uuid, uuid) TO authenticated, service_role;

-- Re-assert zero table privileges for PUBLIC and anon; remove unused UPDATE grant on reactions
REVOKE ALL ON TABLE
  public.profiles,
  public.categories,
  public.friendships,
  public.groups,
  public.group_members,
  public.expenses,
  public.budgets,
  public.points_log,
  public.reactions,
  public.reports,
  public.blocks,
  public.wishlist_items,
  public.user_badges
FROM PUBLIC, anon;

REVOKE UPDATE ON public.reactions FROM authenticated;
