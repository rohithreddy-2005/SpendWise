-- ====================================================================
-- Migration: Atomic Mark Wishlist Bought & Permissions Tightening
-- File: supabase/migrations/20261016170000_atomic_mark_wishlist_bought.sql
-- Description:
--   1. Revokes direct EXECUTE on check_wishlist_limit() trigger function from authenticated.
--   2. Creates atomic public.mark_wishlist_bought(...) function running as SECURITY INVOKER.
--   3. Restricts execute privileges on mark_wishlist_bought to authenticated (and service_role).
-- ====================================================================

-- 1. Remove unnecessary EXECUTE grant on trigger function from authenticated (keep service_role)
REVOKE EXECUTE ON FUNCTION public.check_wishlist_limit() FROM authenticated;

-- 2. Atomic mark_wishlist_bought function
CREATE OR REPLACE FUNCTION public.mark_wishlist_bought(
  item uuid,
  log_expense boolean DEFAULT false,
  expense_category uuid DEFAULT NULL,
  spent date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item public.wishlist_items%ROWTYPE;
  v_category uuid;
  v_spent date;
  v_expense_id uuid := NULL;
BEGIN
  -- Lock row and verify ownership and planned status
  SELECT * INTO v_item
  FROM public.wishlist_items
  WHERE id = item AND user_id = auth.uid() AND status = 'planned'
  FOR UPDATE;

  IF NOT FOUND THEN
    -- Check if item exists to distinguish unauthorized/missing from non-planned status
    IF EXISTS (
      SELECT 1 FROM public.wishlist_items
      WHERE id = item AND user_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'Wishlist item is not in planned status'
        USING ERRCODE = 'check_violation';
    ELSE
      RAISE EXCEPTION 'Wishlist item not found or unauthorized'
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  -- Insert expense if asked
  IF log_expense THEN
    v_category := COALESCE(expense_category, v_item.category_id);
    IF v_category IS NULL THEN
      RAISE EXCEPTION 'Category is required to log an expense'
        USING ERRCODE = 'check_violation';
    END IF;

    v_spent := COALESCE(spent, CURRENT_DATE);

    -- Normal insert into public.expenses (inherits RLS, on_expense_points trigger fires)
    INSERT INTO public.expenses (
      user_id,
      category_id,
      amount,
      note,
      spent_on,
      is_demo
    )
    VALUES (
      auth.uid(),
      v_category,
      v_item.price,
      v_item.name,
      v_spent,
      false
    )
    RETURNING id INTO v_expense_id;
  END IF;

  -- Update wishlist item status and reference
  UPDATE public.wishlist_items
  SET status = 'bought',
      bought_expense_id = v_expense_id
  WHERE id = item AND user_id = auth.uid();

  -- Return the generated expense id (or NULL if no expense was logged)
  RETURN v_expense_id;
END;
$$;

-- 3. Grants: authenticated only (revoke from public and anon, keep service_role)
REVOKE ALL ON FUNCTION public.mark_wishlist_bought(uuid, boolean, uuid, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.mark_wishlist_bought(uuid, boolean, uuid, date) TO authenticated, service_role;
