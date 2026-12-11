-- ====================================================================
-- Phase 1A Post-Migration Catalog Verification Queries
-- Run against a local or throwaway test database AFTER applying:
--   20261211180000_phase1a_security_hardening.sql
--   20261211180100_phase1a_profile_private_columns.sql
--   20261211180200_phase1a_friendships_update.sql
-- NEVER run against the production remote project.
-- ====================================================================

-- 1. Assert zero duplicate permissive policies on expenses, group_members, profiles, friendships
DO $$
DECLARE
  dup_count int;
BEGIN
  SELECT count(*) INTO dup_count
  FROM (
    SELECT schemaname, tablename, cmd, roles
    FROM pg_policies
    WHERE schemaname = 'public'
      AND permissive = 'PERMISSIVE'
      AND tablename IN ('expenses', 'group_members', 'profiles', 'friendships')
    GROUP BY schemaname, tablename, cmd, roles
    HAVING count(*) > 1
  ) d;

  IF dup_count > 0 THEN
    RAISE EXCEPTION 'Found % duplicate permissive RLS policy group(s)!', dup_count;
  END IF;
END $$;

-- 2. Assert anon & PUBLIC have zero EXECUTE on revoked functions and zero table privileges
DO $$
DECLARE
  bad_routines text;
  bad_tables text;
BEGIN
  SELECT string_agg(routine_schema || '.' || routine_name || '(' || grantee || ')', ', ')
    INTO bad_routines
  FROM information_schema.routine_privileges
  WHERE routine_schema IN ('public', 'app_private')
    AND privilege_type = 'EXECUTE'
    AND grantee IN ('PUBLIC', 'anon');

  IF bad_routines IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected EXECUTE grant to PUBLIC/anon: %', bad_routines;
  END IF;

  SELECT string_agg(table_name || ':' || privilege_type || '(' || grantee || ')', ', ')
    INTO bad_tables
  FROM information_schema.table_privileges
  WHERE table_schema = 'public'
    AND grantee IN ('PUBLIC', 'anon');

  IF bad_tables IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected table grant to PUBLIC/anon: %', bad_tables;
  END IF;
END $$;

-- 3. Assert authenticated cannot EXECUTE trigger/internal-only functions
DO $$
DECLARE
  bad_auth_exec text;
BEGIN
  SELECT string_agg(routine_name, ', ')
    INTO bad_auth_exec
  FROM information_schema.routine_privileges
  WHERE routine_schema = 'public'
    AND grantee = 'authenticated'
    AND privilege_type = 'EXECUTE'
    AND routine_name IN (
      'set_updated_at',
      'handle_new_user',
      'guard_guest_profile_update',
      'guard_profile_username_columns',
      'guard_group_member_immutable',
      'guard_friendships_update',
      'on_expense_points',
      'award_points',
      'grant_badge',
      'check_wishlist_limit'
    );

  IF bad_auth_exec IS NOT NULL THEN
    RAISE EXCEPTION 'Internal/trigger functions unexpectedly callable by authenticated: %', bad_auth_exec;
  END IF;
END $$;

-- 4. Assert private profile columns are excluded from authenticated SELECT grant
DO $$
DECLARE
  exposed_cols text;
BEGIN
  SELECT string_agg(column_name, ', ')
    INTO exposed_cols
  FROM information_schema.column_privileges
  WHERE table_schema = 'public'
    AND table_name = 'profiles'
    AND grantee = 'authenticated'
    AND privilege_type = 'SELECT'
    AND column_name IN ('monthly_income', 'username_changes', 'username_period_start');

  IF exposed_cols IS NOT NULL THEN
    RAISE EXCEPTION 'Sensitive profiles columns exposed to direct SELECT: %', exposed_cols;
  END IF;
END $$;
