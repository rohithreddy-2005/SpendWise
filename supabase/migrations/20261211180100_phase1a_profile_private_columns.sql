-- ====================================================================
-- Migration: Protect Private Profile Columns (monthly_income, username_changes)
-- File: supabase/migrations/20261211180100_phase1a_profile_private_columns.sql
-- Scope (Decision 3):
--   - Restrict SELECT privileges on public.profiles to non-sensitive columns
--     so other users cannot query monthly_income or username quota columns.
--   - Provide get_my_private_profile() SECURITY DEFINER RPC (authenticated only)
--     to return the caller's own monthly_income, username_changes, and
--     username_period_start strictly WHERE id = auth.uid().
-- ====================================================================

REVOKE SELECT ON public.profiles FROM PUBLIC, anon, authenticated;

GRANT SELECT (
  id,
  display_name,
  avatar_url,
  anonymous_leaderboard,
  currency,
  privacy,
  bio,
  username,
  created_at,
  updated_at
) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_private_profile()
RETURNS TABLE (
  id uuid,
  monthly_income numeric,
  username_changes int,
  username_period_start timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT p.id, p.monthly_income, p.username_changes, p.username_period_start
  FROM public.profiles p
  WHERE auth.uid() IS NOT NULL AND p.id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.get_my_private_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_private_profile() TO authenticated, service_role;
