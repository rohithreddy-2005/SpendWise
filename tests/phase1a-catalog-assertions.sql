-- ====================================================================
-- Phase 1A Post-Migration Catalog Verification Queries
-- Run against a local or throwaway test database AFTER applying:
--   20261211180000_phase1a_security_hardening.sql
--   20261211180100_phase1a_profile_private_columns.sql
--   20261211180200_phase1a_friendships_update.sql
--   20261211180300_phase1a_profile_select_contract.sql
--   20261214200000_phase1a_seed_default_categories_and_privileges.sql
-- NEVER run against the production remote project.
-- ====================================================================

-- 1. Assert zero duplicate permissive policies on core tables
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
      AND tablename IN (
        'expenses',
        'budgets',
        'groups',
        'group_members',
        'wishlist_items',
        'profiles',
        'friendships'
      )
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
      'guard_group_member_immutable',
      'guard_friendships_insert',
      'guard_friendships_update',
      'on_block_cleanup_friendship',
      'on_expense_points',
      'award_points',
      'grant_badge',
      'check_wishlist_limit'
    );

  IF bad_auth_exec IS NOT NULL THEN
    RAISE EXCEPTION 'Internal/trigger functions unexpectedly callable by authenticated: %', bad_auth_exec;
  END IF;
END $$;

-- 4. Assert private/immutable profile columns are excluded from authenticated SELECT & UPDATE grants
DO $$
DECLARE
  exposed_select text;
  exposed_update text;
BEGIN
  SELECT string_agg(column_name, ', ')
    INTO exposed_select
  FROM information_schema.column_privileges
  WHERE table_schema = 'public'
    AND table_name = 'profiles'
    AND grantee = 'authenticated'
    AND privilege_type = 'SELECT'
    AND column_name IN ('monthly_income', 'username_changes', 'username_period_start');

  IF exposed_select IS NOT NULL THEN
    RAISE EXCEPTION 'Sensitive profiles columns exposed to direct SELECT: %', exposed_select;
  END IF;

  SELECT string_agg(column_name, ', ')
    INTO exposed_update
  FROM information_schema.column_privileges
  WHERE table_schema = 'public'
    AND table_name = 'profiles'
    AND grantee = 'authenticated'
    AND privilege_type = 'UPDATE'
    AND column_name IN ('id', 'username', 'username_changes', 'username_period_start', 'monthly_income');

  IF exposed_update IS NOT NULL THEN
    RAISE EXCEPTION 'Restricted profiles columns exposed to direct UPDATE: %', exposed_update;
  END IF;
END $$;

-- 5. Assert friendships INSERT only permits requester_id and addressee_id for authenticated
DO $$
DECLARE
  bad_friendship_ins text;
BEGIN
  SELECT string_agg(column_name, ', ')
    INTO bad_friendship_ins
  FROM information_schema.column_privileges
  WHERE table_schema = 'public'
    AND table_name = 'friendships'
    AND grantee = 'authenticated'
    AND privilege_type = 'INSERT'
    AND column_name NOT IN ('requester_id', 'addressee_id');

  IF bad_friendship_ins IS NOT NULL THEN
    RAISE EXCEPTION 'Unexpected friendships columns grantable on INSERT: %', bad_friendship_ins;
  END IF;
END $$;

-- 6. Assert 10 system default categories exist (preventing fake UUID fallback errors)
DO $$
DECLARE
  default_cat_count int;
BEGIN
  SELECT count(*) INTO default_cat_count
  FROM public.categories
  WHERE user_id IS NULL;

  IF default_cat_count < 10 THEN
    RAISE EXCEPTION 'Expected at least 10 system default categories, found %', default_cat_count;
  END IF;
END $$;

-- 7. Assert authenticated holds zero TRUNCATE/TRIGGER/REFERENCES grants and no writes on points_log/user_badges
DO $$
DECLARE
  excess_auth text;
BEGIN
  SELECT string_agg(table_name || ':' || privilege_type, ', ')
    INTO excess_auth
  FROM information_schema.table_privileges
  WHERE table_schema = 'public'
    AND grantee = 'authenticated'
    AND (
      privilege_type IN ('TRUNCATE', 'TRIGGER', 'REFERENCES')
      OR (
        table_name IN ('points_log', 'user_badges')
        AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
      )
    );

  IF excess_auth IS NOT NULL THEN
    RAISE EXCEPTION 'Excess table privileges granted to authenticated: %', excess_auth;
  END IF;
END $$;
