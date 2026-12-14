-- ====================================================================
-- Migration: Seed Default Categories, Tighten Table Grants & Add FK Indexes
-- File: supabase/migrations/20261214200000_phase1a_seed_default_categories_and_privileges.sql
-- Scope (Backward-compatible / additive — safe to run after 20261211180000–180300):
--   1. Idempotently ensure the 10 system default categories exist (prevents
--      missing-row FK failures on fresh or empty DBs).
--   2. Revoke excess TRUNCATE, TRIGGER, and REFERENCES privileges from
--      authenticated across all public tables, remove unused direct write
--      grants on server-managed points_log and user_badges tables, and revoke
--      direct RPC EXECUTE on event-trigger helper rls_auto_enable() from PUBLIC/anon/authenticated.
--   3. Add covering indexes for the 11 unindexed foreign keys reported by
--      Supabase performance advisors.
-- ====================================================================

-- 1. Idempotently seed the 10 system default categories (user_id IS NULL)
INSERT INTO public.categories (user_id, name, icon, kind, sort_order)
VALUES
  (NULL, 'Food', 'UtensilsCrossed', 'essential', 10),
  (NULL, 'Transport', 'Bus', 'essential', 20),
  (NULL, 'Rent', 'Home', 'essential', 30),
  (NULL, 'Shopping', 'ShoppingBag', 'discretionary', 40),
  (NULL, 'Entertainment', 'Clapperboard', 'discretionary', 50),
  (NULL, 'Health', 'HeartPulse', 'essential', 60),
  (NULL, 'Alcohol', 'Wine', 'health_risk', 70),
  (NULL, 'Tobacco', 'Cigarette', 'health_risk', 80),
  (NULL, 'Subscriptions', 'Repeat', 'discretionary', 90),
  (NULL, 'Other', 'CircleDashed', 'discretionary', 100)
ON CONFLICT (lower(name)) WHERE user_id IS NULL DO NOTHING;

-- 2. Tighten least-privilege table grants for authenticated
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE
  public.blocks,
  public.budgets,
  public.categories,
  public.expenses,
  public.friendships,
  public.group_members,
  public.groups,
  public.points_log,
  public.profiles,
  public.reactions,
  public.reports,
  public.user_badges,
  public.wishlist_items
FROM authenticated;

REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.points_log,
  public.user_badges
FROM authenticated;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'rls_auto_enable'
  ) THEN
    REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- 3. Add covering indexes for unindexed foreign keys
CREATE INDEX IF NOT EXISTS blocks_blocked_id_idx
  ON public.blocks (blocked_id);
CREATE INDEX IF NOT EXISTS budgets_category_id_idx
  ON public.budgets (category_id);
CREATE INDEX IF NOT EXISTS expenses_category_id_idx
  ON public.expenses (category_id);
CREATE INDEX IF NOT EXISTS friendships_addressee_id_idx
  ON public.friendships (addressee_id);
CREATE INDEX IF NOT EXISTS group_members_user_id_idx
  ON public.group_members (user_id);
CREATE INDEX IF NOT EXISTS groups_category_id_idx
  ON public.groups (category_id);
CREATE INDEX IF NOT EXISTS groups_owner_id_idx
  ON public.groups (owner_id);
CREATE INDEX IF NOT EXISTS reactions_from_user_idx
  ON public.reactions (from_user);
CREATE INDEX IF NOT EXISTS reactions_to_user_idx
  ON public.reactions (to_user);
CREATE INDEX IF NOT EXISTS wishlist_items_bought_expense_id_idx
  ON public.wishlist_items (bought_expense_id);
CREATE INDEX IF NOT EXISTS wishlist_items_category_id_idx
  ON public.wishlist_items (category_id);
