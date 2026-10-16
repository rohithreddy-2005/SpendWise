-- ====================================================================
-- Migration: Plan to Buy (Wishlist)
-- File: supabase/migrations/20261016160000_plan_to_buy_wishlist.sql
-- Description:
--   Creates public.wishlist_items table with owner-only RLS,
--   updated_at trigger, 200 non-dropped items limit per user,
--   and authenticated-only grants.
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.wishlist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  name text NOT NULL CHECK (char_length(name) >= 1 AND char_length(name) <= 80),
  price numeric(12,2) NOT NULL CHECK (price >= 0),
  saved_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (saved_amount >= 0),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  target_date date NULL,
  category_id uuid NULL REFERENCES public.categories(id) ON DELETE SET NULL,
  url text NULL CHECK (url IS NULL OR (char_length(url) <= 500 AND (url LIKE 'http://%' OR url LIKE 'https://%'))),
  note text NULL CHECK (note IS NULL OR char_length(note) <= 280),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'bought', 'dropped')),
  bought_expense_id uuid NULL REFERENCES public.expenses(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Index on (user_id, status) for fast filtered list lookups
CREATE INDEX IF NOT EXISTS wishlist_items_user_status_idx
  ON public.wishlist_items (user_id, status);

-- Enable Row Level Security (RLS)
ALTER TABLE public.wishlist_items ENABLE ROW LEVEL SECURITY;

-- Owner-only policies: guests and authenticated users can only access their own items
DROP POLICY IF EXISTS "read own wishlist items" ON public.wishlist_items;
CREATE POLICY "read own wishlist items" ON public.wishlist_items
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS "insert own wishlist items" ON public.wishlist_items;
CREATE POLICY "insert own wishlist items" ON public.wishlist_items
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "update own wishlist items" ON public.wishlist_items;
CREATE POLICY "update own wishlist items" ON public.wishlist_items
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "delete own wishlist items" ON public.wishlist_items;
CREATE POLICY "delete own wishlist items" ON public.wishlist_items
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- Trigger: keep updated_at current
DROP TRIGGER IF EXISTS wishlist_items_updated ON public.wishlist_items;
CREATE TRIGGER wishlist_items_updated
  BEFORE UPDATE ON public.wishlist_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Trigger function: limit each user to 200 non-dropped items
CREATE OR REPLACE FUNCTION public.check_wishlist_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_active_count int;
BEGIN
  IF NEW.status != 'dropped' THEN
    IF TG_OP = 'INSERT' THEN
      SELECT count(*) INTO v_active_count
      FROM public.wishlist_items
      WHERE user_id = NEW.user_id AND status != 'dropped';

      IF v_active_count >= 200 THEN
        RAISE EXCEPTION 'Wishlist limit reached. Maximum 200 active or bought items allowed per user.'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSIF TG_OP = 'UPDATE' AND (OLD.status = 'dropped' OR OLD.user_id != NEW.user_id) THEN
      SELECT count(*) INTO v_active_count
      FROM public.wishlist_items
      WHERE user_id = NEW.user_id AND status != 'dropped' AND id != NEW.id;

      IF v_active_count >= 200 THEN
        RAISE EXCEPTION 'Wishlist limit reached. Maximum 200 active or bought items allowed per user.'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_wishlist_limit_trigger ON public.wishlist_items;
CREATE TRIGGER check_wishlist_limit_trigger
  BEFORE INSERT OR UPDATE OF status, user_id ON public.wishlist_items
  FOR EACH ROW EXECUTE FUNCTION public.check_wishlist_limit();

-- Permissions: revoke all from public/anon, grant only to authenticated and service_role
REVOKE ALL ON public.wishlist_items FROM public, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wishlist_items TO authenticated;
GRANT ALL ON public.wishlist_items TO service_role;

REVOKE ALL ON FUNCTION public.check_wishlist_limit() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.check_wishlist_limit() TO authenticated, service_role;
