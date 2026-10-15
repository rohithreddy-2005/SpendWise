-- ====================================================================
-- Migration: Grant EXECUTE on RLS Helper Functions to Authenticated
-- File: supabase/migrations/20261015180000_grant_rls_helper_functions.sql
-- Description:
--   Grants EXECUTE permission to the authenticated role for functions
--   called by Row Level Security (RLS) policies on profiles, friendships,
--   reactions, and expenses. Without these grants, PostgreSQL denies
--   permission during RLS evaluation.
-- ====================================================================

GRANT EXECUTE ON FUNCTION public.can_view_profile(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_blocked(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.are_friends(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_group_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_detail(uuid, uuid) TO authenticated;
