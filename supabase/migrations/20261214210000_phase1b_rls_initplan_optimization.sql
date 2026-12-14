-- ====================================================================
-- Migration: Phase 1B RLS InitPlan Performance Optimization
-- File: supabase/migrations/20261214210000_phase1b_rls_initplan_optimization.sql
-- Scope (Backward-compatible / behavior-preserving):
--   Wrap auth.uid() and auth.jwt() calls in scalar subqueries
--   ((select auth.uid()), (select auth.jwt())) across all 43 public RLS
--   policies so PostgreSQL evaluates them once per query (InitPlan)
--   instead of re-evaluating per scanned row. Zero authorization semantics
--   or table/column/function grants are relaxed or changed.
-- ====================================================================

-- 1. public.blocks (3)
DROP POLICY IF EXISTS "remove own blocks" ON public.blocks;
CREATE POLICY "remove own blocks" ON public.blocks
  FOR DELETE TO authenticated
  USING (blocker_id = (select auth.uid()));

DROP POLICY IF EXISTS "create own blocks" ON public.blocks;
CREATE POLICY "create own blocks" ON public.blocks
  FOR INSERT TO authenticated
  WITH CHECK (blocker_id = (select auth.uid()));

DROP POLICY IF EXISTS "see own blocks" ON public.blocks;
CREATE POLICY "see own blocks" ON public.blocks
  FOR SELECT TO authenticated
  USING (blocker_id = (select auth.uid()));

-- 2. public.budgets (4)
DROP POLICY IF EXISTS "delete own budgets" ON public.budgets;
CREATE POLICY "delete own budgets" ON public.budgets
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "insert own budgets" ON public.budgets;
CREATE POLICY "insert own budgets" ON public.budgets
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (select auth.uid())
    AND app_private.can_use_category(category_id, (select auth.uid()))
  );

DROP POLICY IF EXISTS "read own budgets" ON public.budgets;
CREATE POLICY "read own budgets" ON public.budgets
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR app_private.can_view_detail((select auth.uid()), user_id)
  );

DROP POLICY IF EXISTS "update own budgets" ON public.budgets;
CREATE POLICY "update own budgets" ON public.budgets
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (
    user_id = (select auth.uid())
    AND app_private.can_use_category(category_id, (select auth.uid()))
  );

-- 3. public.categories (4)
DROP POLICY IF EXISTS "delete own categories" ON public.categories;
CREATE POLICY "delete own categories" ON public.categories
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "insert own categories" ON public.categories;
CREATE POLICY "insert own categories" ON public.categories
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "read defaults and own categories" ON public.categories;
CREATE POLICY "read defaults and own categories" ON public.categories
  FOR SELECT TO authenticated
  USING (user_id IS NULL OR user_id = (select auth.uid()));

DROP POLICY IF EXISTS "update own categories" ON public.categories;
CREATE POLICY "update own categories" ON public.categories
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- 4. public.expenses (4)
DROP POLICY IF EXISTS "delete own expenses" ON public.expenses;
CREATE POLICY "delete own expenses" ON public.expenses
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "insert own expenses" ON public.expenses;
CREATE POLICY "insert own expenses" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (select auth.uid())
    AND app_private.can_use_category(category_id, (select auth.uid()))
    AND (
      group_id IS NULL
      OR app_private.is_group_member(group_id, (select auth.uid()))
      OR EXISTS (
        SELECT 1 FROM public.groups g
        WHERE g.id = expenses.group_id AND g.owner_id = (select auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "read own or shared expenses" ON public.expenses;
CREATE POLICY "read own or shared expenses" ON public.expenses
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR (
      group_id IS NOT NULL
      AND app_private.is_group_member(group_id, (select auth.uid()))
      AND NOT app_private.is_blocked((select auth.uid()), user_id)
    )
    OR app_private.can_view_detail((select auth.uid()), user_id)
  );

DROP POLICY IF EXISTS "update own expenses" ON public.expenses;
CREATE POLICY "update own expenses" ON public.expenses
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (
    user_id = (select auth.uid())
    AND app_private.can_use_category(category_id, (select auth.uid()))
    AND (
      group_id IS NULL
      OR app_private.expense_group_unchanged(id, group_id)
      OR app_private.is_group_member(group_id, (select auth.uid()))
      OR EXISTS (
        SELECT 1 FROM public.groups g
        WHERE g.id = expenses.group_id AND g.owner_id = (select auth.uid())
      )
    )
  );

-- 5. public.friendships (4)
DROP POLICY IF EXISTS "remove own friendships" ON public.friendships;
CREATE POLICY "remove own friendships" ON public.friendships
  FOR DELETE TO authenticated
  USING (
    ((select auth.uid()) = requester_id OR (select auth.uid()) = addressee_id)
    AND NOT COALESCE((((select auth.jwt()) ->> 'is_anonymous'::text))::boolean, false)
  );

DROP POLICY IF EXISTS "send friend request" ON public.friendships;
CREATE POLICY "send friend request" ON public.friendships
  FOR INSERT TO authenticated
  WITH CHECK (
    (select auth.uid()) = requester_id
    AND requester_id <> addressee_id
    AND status = 'pending'::public.friend_status
    AND requester_share = 'summary'::public.share_level
    AND addressee_share = 'summary'::public.share_level
    AND NOT app_private.is_blocked(requester_id, addressee_id)
    AND NOT COALESCE((((select auth.jwt()) ->> 'is_anonymous'::text))::boolean, false)
  );

DROP POLICY IF EXISTS "see own friendships" ON public.friendships;
CREATE POLICY "see own friendships" ON public.friendships
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = requester_id OR (select auth.uid()) = addressee_id);

DROP POLICY IF EXISTS "update own friendships" ON public.friendships;
CREATE POLICY "update own friendships" ON public.friendships
  FOR UPDATE TO authenticated
  USING (
    ((select auth.uid()) = requester_id OR (select auth.uid()) = addressee_id)
    AND NOT COALESCE((((select auth.jwt()) ->> 'is_anonymous'::text))::boolean, false)
  )
  WITH CHECK (
    ((select auth.uid()) = requester_id OR (select auth.uid()) = addressee_id)
    AND NOT COALESCE((((select auth.jwt()) ->> 'is_anonymous'::text))::boolean, false)
  );

-- 6. public.group_members (4)
DROP POLICY IF EXISTS "leave or remove member" ON public.group_members;
CREATE POLICY "leave or remove member" ON public.group_members
  FOR DELETE TO authenticated
  USING (
    user_id = (select auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_members.group_id AND g.owner_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "owner adds members" ON public.group_members;
CREATE POLICY "owner adds members" ON public.group_members
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_members.group_id AND g.owner_id = (select auth.uid())
    )
    AND NOT app_private.is_blocked((select auth.uid()), user_id)
    AND (
      user_id = (select auth.uid())
      OR NOT COALESCE((((select auth.jwt()) ->> 'is_anonymous'::text))::boolean, false)
    )
  );

DROP POLICY IF EXISTS "read group members" ON public.group_members;
CREATE POLICY "read group members" ON public.group_members
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR app_private.is_group_member(group_id, (select auth.uid()))
  );

DROP POLICY IF EXISTS "owner updates members" ON public.group_members;
CREATE POLICY "owner updates members" ON public.group_members
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_members.group_id AND g.owner_id = (select auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_members.group_id AND g.owner_id = (select auth.uid())
    )
  );

-- 7. public.groups (4)
DROP POLICY IF EXISTS "owner deletes group" ON public.groups;
CREATE POLICY "owner deletes group" ON public.groups
  FOR DELETE TO authenticated
  USING (owner_id = (select auth.uid()));

DROP POLICY IF EXISTS "create own groups" ON public.groups;
CREATE POLICY "create own groups" ON public.groups
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = (select auth.uid())
    AND (category_id IS NULL OR app_private.can_use_category(category_id, (select auth.uid())))
  );

DROP POLICY IF EXISTS "members read groups" ON public.groups;
CREATE POLICY "members read groups" ON public.groups
  FOR SELECT TO authenticated
  USING (
    owner_id = (select auth.uid())
    OR app_private.is_group_member(id, (select auth.uid()))
  );

DROP POLICY IF EXISTS "owner updates group" ON public.groups;
CREATE POLICY "owner updates group" ON public.groups
  FOR UPDATE TO authenticated
  USING (owner_id = (select auth.uid()))
  WITH CHECK (
    owner_id = (select auth.uid())
    AND (category_id IS NULL OR app_private.can_use_category(category_id, (select auth.uid())))
  );

-- 8. public.points_log (1)
DROP POLICY IF EXISTS "read own or friends points" ON public.points_log;
CREATE POLICY "read own or friends points" ON public.points_log
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR app_private.are_friends((select auth.uid()), user_id)
  );

-- 9. public.profiles (3)
DROP POLICY IF EXISTS "own profile insert" ON public.profiles;
CREATE POLICY "own profile insert" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = id);

DROP POLICY IF EXISTS "read visible profiles" ON public.profiles;
CREATE POLICY "read visible profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = (select auth.uid())
    OR (
      NOT COALESCE((((select auth.jwt()) ->> 'is_anonymous'::text))::boolean, false)
      AND app_private.can_view_profile((select auth.uid()), id)
    )
  );

DROP POLICY IF EXISTS "own profile update" ON public.profiles;
CREATE POLICY "own profile update" ON public.profiles
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) = id)
  WITH CHECK ((select auth.uid()) = id);

-- 10. public.reactions (3)
DROP POLICY IF EXISTS "delete own reactions" ON public.reactions;
CREATE POLICY "delete own reactions" ON public.reactions
  FOR DELETE TO authenticated
  USING (from_user = (select auth.uid()));

DROP POLICY IF EXISTS "send reactions to friends" ON public.reactions;
CREATE POLICY "send reactions to friends" ON public.reactions
  FOR INSERT TO authenticated
  WITH CHECK (
    from_user = (select auth.uid())
    AND app_private.are_friends((select auth.uid()), to_user)
    AND NOT COALESCE((((select auth.jwt()) ->> 'is_anonymous'::text))::boolean, false)
  );

DROP POLICY IF EXISTS "read reactions involving me" ON public.reactions;
CREATE POLICY "read reactions involving me" ON public.reactions
  FOR SELECT TO authenticated
  USING ((select auth.uid()) = from_user OR (select auth.uid()) = to_user);

-- 11. public.reports (4)
DROP POLICY IF EXISTS "delete own reports" ON public.reports;
CREATE POLICY "delete own reports" ON public.reports
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "write own reports" ON public.reports;
CREATE POLICY "write own reports" ON public.reports
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "read own reports" ON public.reports;
CREATE POLICY "read own reports" ON public.reports
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "update own reports" ON public.reports;
CREATE POLICY "update own reports" ON public.reports
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (user_id = (select auth.uid()));

-- 12. public.user_badges (1)
DROP POLICY IF EXISTS "read own or friends badges" ON public.user_badges;
CREATE POLICY "read own or friends badges" ON public.user_badges
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR app_private.are_friends((select auth.uid()), user_id)
  );

-- 13. public.wishlist_items (4)
DROP POLICY IF EXISTS "delete own wishlist items" ON public.wishlist_items;
CREATE POLICY "delete own wishlist items" ON public.wishlist_items
  FOR DELETE TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "insert own wishlist items" ON public.wishlist_items;
CREATE POLICY "insert own wishlist items" ON public.wishlist_items
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (select auth.uid())
    AND (category_id IS NULL OR app_private.can_use_category(category_id, (select auth.uid())))
  );

DROP POLICY IF EXISTS "read own wishlist items" ON public.wishlist_items;
CREATE POLICY "read own wishlist items" ON public.wishlist_items
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "update own wishlist items" ON public.wishlist_items;
CREATE POLICY "update own wishlist items" ON public.wishlist_items
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (
    user_id = (select auth.uid())
    AND (category_id IS NULL OR app_private.can_use_category(category_id, (select auth.uid())))
  );
