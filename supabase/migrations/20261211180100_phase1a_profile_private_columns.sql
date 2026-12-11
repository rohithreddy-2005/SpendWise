-- ====================================================================
-- Migration: Expand Private Profile Access via SECURITY DEFINER RPC
-- File: supabase/migrations/20261211180100_phase1a_profile_private_columns.sql
-- Scope (Expand phase — backward-compatible with pre-cutover clients):
--   - Provide get_my_private_profile() SECURITY DEFINER RPC (authenticated only)
--     returning the caller's own monthly_income, username_changes, and
--     username_period_start strictly WHERE auth.uid() IS NOT NULL AND p.id = auth.uid().
--   - Direct SELECT column restrictions on public.profiles are enforced in
--     20261211180300_phase1a_profile_select_contract.sql AFTER app deploy.
-- ====================================================================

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
