-- ====================================================================
-- Migration: Contract Direct SELECT on Sensitive Profile Columns
-- File: supabase/migrations/20261211180300_phase1a_profile_select_contract.sql
-- Scope (Contract phase — apply ONLY AFTER deploying app code using
-- get_my_private_profile() and PROFILE_PUBLIC_COLUMNS):
--   - Restrict SELECT privileges on public.profiles to non-sensitive columns
--     so neither other users nor direct table queries can read monthly_income,
--     username_changes, or username_period_start.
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
