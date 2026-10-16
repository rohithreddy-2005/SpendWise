-- ====================================================================
-- Migration: Move RLS Helper Functions to Private Schema
-- File: supabase/migrations/20261015190000_move_rls_helpers_to_private_schema.sql
-- Description:
--   1. Creates schema 'app_private' (unexposed to PostgREST API, no anon access).
--   2. Relocates the 5 RLS helper functions using ALTER FUNCTION ... SET SCHEMA:
--        - is_blocked(uuid, uuid)
--        - are_friends(uuid, uuid)
--        - is_group_member(uuid, uuid)
--        - can_view_detail(uuid, uuid)
--        - can_view_profile(uuid, uuid)
--   3. Updates helper bodies, internal references, and search_paths.
--   4. Recreates search_people and friends_leaderboard referencing app_private.
--   5. Recreates all 9 RLS policies referencing app_private helper functions.
--   6. Grants USAGE on app_private and EXECUTE on helper functions strictly
--      to authenticated role for RLS evaluation; completely revokes from anon and public.
-- ====================================================================

-- 1. Create private schema and set baseline permissions
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM public, anon;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;

-- 2. Move functions out of public into app_private
ALTER FUNCTION public.is_blocked(uuid, uuid) SET SCHEMA app_private;
ALTER FUNCTION public.are_friends(uuid, uuid) SET SCHEMA app_private;
ALTER FUNCTION public.is_group_member(uuid, uuid) SET SCHEMA app_private;
ALTER FUNCTION public.can_view_detail(uuid, uuid) SET SCHEMA app_private;
ALTER FUNCTION public.can_view_profile(uuid, uuid) SET SCHEMA app_private;

-- 3. Update function bodies, search_path, and dependencies inside app_private
CREATE OR REPLACE FUNCTION app_private.is_blocked(a uuid, b uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.blocks x
    WHERE (x.blocker_id = a AND x.blocked_id = b)
       OR (x.blocker_id = b AND x.blocked_id = a)
  );
$$;

CREATE OR REPLACE FUNCTION app_private.are_friends(a uuid, b uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE f.status = 'accepted'
      AND ((f.requester_id = a AND f.addressee_id = b) OR (f.requester_id = b AND f.addressee_id = a))
  );
$$;

CREATE OR REPLACE FUNCTION app_private.is_group_member(gid uuid, uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members m
    WHERE m.group_id = gid AND m.user_id = uid
  );
$$;

CREATE OR REPLACE FUNCTION app_private.can_view_detail(viewer uuid, owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'app_private' AS $$
  SELECT NOT app_private.is_blocked(viewer, owner) AND EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE f.status = 'accepted'
      AND ((f.requester_id = owner AND f.addressee_id = viewer AND f.requester_share = 'full')
        OR (f.addressee_id = owner AND f.requester_id = viewer AND f.addressee_share = 'full'))
  );
$$;

CREATE OR REPLACE FUNCTION app_private.can_view_profile(viewer uuid, owner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'app_private' AS $$
  SELECT viewer = owner
      OR (NOT app_private.is_blocked(viewer, owner)
          AND ((SELECT privacy FROM public.profiles WHERE id = owner) = 'public'
               OR app_private.are_friends(viewer, owner)));
$$;

-- 4. Secure function permissions: grant to authenticated and service_role for RLS, deny anon and public
REVOKE ALL ON FUNCTION app_private.is_blocked(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION app_private.is_blocked(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.are_friends(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION app_private.are_friends(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.is_group_member(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION app_private.is_group_member(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.can_view_detail(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION app_private.can_view_detail(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.can_view_profile(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION app_private.can_view_profile(uuid, uuid) TO authenticated, service_role;

-- 5. Recreate public functions that call is_blocked with app_private qualification
CREATE OR REPLACE FUNCTION public.search_people(q text)
RETURNS TABLE(id uuid, username text, display_name text, avatar_url text, privacy privacy_mode, friend_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'app_private' AS $$
  SELECT p.id, p.username, p.display_name, p.avatar_url, p.privacy,
    COALESCE((
      SELECT CASE WHEN f.status::text = 'accepted' THEN 'friends'
                  WHEN f.status::text = 'pending' AND f.requester_id = auth.uid() THEN 'sent'
                  WHEN f.status::text = 'pending' THEN 'incoming'
                  ELSE f.status::text END
      FROM public.friendships f
      WHERE (f.requester_id = auth.uid() AND f.addressee_id = p.id)
         OR (f.addressee_id = auth.uid() AND f.requester_id = p.id)
      LIMIT 1
    ), 'none') AS friend_status
  FROM public.profiles p
  WHERE p.id <> auth.uid()
    AND length(COALESCE(q, '')) >= 2
    AND NOT app_private.is_blocked(auth.uid(), p.id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
    AND NOT EXISTS (
      SELECT 1 FROM auth.users u
      WHERE u.id = p.id AND COALESCE(u.is_anonymous, false) = true
    )
    AND (p.username ILIKE '%' || q || '%' OR p.display_name ILIKE '%' || q || '%')
  ORDER BY (p.username ILIKE q || '%') DESC, p.username
  LIMIT 20;
$$;

REVOKE ALL ON FUNCTION public.search_people(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.search_people(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.friends_leaderboard(period text)
RETURNS TABLE(user_id uuid, display_name text, avatar_url text, points bigint, is_self boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'app_private' AS $$
  WITH me AS (SELECT auth.uid() AS uid),
  circle AS (
    SELECT (SELECT uid FROM me) AS uid
    UNION
    SELECT CASE WHEN f.requester_id = (SELECT uid FROM me) THEN f.addressee_id ELSE f.requester_id END
    FROM public.friendships f
    WHERE f.status = 'accepted' AND (SELECT uid FROM me) IN (f.requester_id, f.addressee_id)
  ),
  since AS (
    SELECT CASE WHEN period = 'weekly'
      THEN date_trunc('week', now() AT TIME ZONE 'utc')::date
      WHEN period = 'all' THEN '1970-01-01'::date
      ELSE date_trunc('month', now() AT TIME ZONE 'utc')::date END AS d
  )
  SELECT c.uid,
         CASE WHEN p.anonymous_leaderboard AND c.uid <> (SELECT uid FROM me) THEN 'Anonymous' ELSE p.display_name END,
         CASE WHEN p.anonymous_leaderboard AND c.uid <> (SELECT uid FROM me) THEN NULL ELSE p.avatar_url END,
         COALESCE(SUM(pl.points), 0)::bigint,
         c.uid = (SELECT uid FROM me)
  FROM circle c
  JOIN public.profiles p ON p.id = c.uid
  LEFT JOIN public.points_log pl ON pl.user_id = c.uid AND pl.earned_on >= (SELECT d FROM since)
  WHERE NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
    AND NOT app_private.is_blocked((SELECT uid FROM me), c.uid)
  GROUP BY c.uid, p.display_name, p.avatar_url, p.anonymous_leaderboard
  ORDER BY 4 DESC;
$$;

REVOKE ALL ON FUNCTION public.friends_leaderboard(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.friends_leaderboard(text) TO authenticated, service_role;

-- 6. Recreate RLS policies referencing app_private helper functions

-- groups
DROP POLICY IF EXISTS "members read groups" ON public.groups;
CREATE POLICY "members read groups" ON public.groups FOR SELECT TO authenticated
  USING ((owner_id = auth.uid()) OR app_private.is_group_member(id, auth.uid()));

-- group_members
DROP POLICY IF EXISTS "read group members" ON public.group_members;
CREATE POLICY "read group members" ON public.group_members FOR SELECT TO authenticated
  USING ((user_id = auth.uid()) OR app_private.is_group_member(group_id, auth.uid()));

-- expenses
DROP POLICY IF EXISTS "read own or shared expenses" ON public.expenses;
CREATE POLICY "read own or shared expenses" ON public.expenses FOR SELECT TO authenticated
  USING ((user_id = auth.uid()) OR ((group_id IS NOT NULL) AND app_private.is_group_member(group_id, auth.uid())) OR app_private.can_view_detail(auth.uid(), user_id));

-- budgets
DROP POLICY IF EXISTS "read own budgets" ON public.budgets;
CREATE POLICY "read own budgets" ON public.budgets FOR SELECT TO authenticated
  USING ((user_id = auth.uid()) OR app_private.can_view_detail(auth.uid(), user_id));

-- points_log
DROP POLICY IF EXISTS "read own or friends points" ON public.points_log;
CREATE POLICY "read own or friends points" ON public.points_log FOR SELECT TO authenticated
  USING ((user_id = auth.uid()) OR app_private.are_friends(auth.uid(), user_id));

-- profiles
DROP POLICY IF EXISTS "read visible profiles" ON public.profiles;
CREATE POLICY "read visible profiles" ON public.profiles FOR SELECT TO authenticated
  USING ((id = auth.uid()) OR app_private.can_view_profile(auth.uid(), id));

-- user_badges
DROP POLICY IF EXISTS "read own or friends badges" ON public.user_badges;
CREATE POLICY "read own or friends badges" ON public.user_badges FOR SELECT TO authenticated
  USING ((user_id = auth.uid()) OR app_private.are_friends(auth.uid(), user_id));

-- friendships
DROP POLICY IF EXISTS "send friend request" ON public.friendships;
CREATE POLICY "send friend request" ON public.friendships FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = requester_id
    AND NOT app_private.is_blocked(requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );

-- reactions
DROP POLICY IF EXISTS "send reactions to friends" ON public.reactions;
CREATE POLICY "send reactions to friends" ON public.reactions FOR INSERT TO authenticated
  WITH CHECK (
    from_user = auth.uid()
    AND app_private.are_friends(auth.uid(), to_user)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );
