-- ====================================================================
-- Migration: Guest Mode Server-Side Social Enforcement
-- File: supabase/migrations/20261014220000_guest_mode_server_enforcement.sql
-- Description:
--   Blocks anonymous/guest users from social interactions on the server:
--   1. Friendships: prevent guests from inserting or updating friend requests
--   2. Reactions: prevent guests from sending cheers/reactions
--   3. Usernames: prevent guests from calling set_username()
--   4. Search: prevent guests from searching; exclude guests from search results
--   5. Leaderboard: return 0 rows for guest callers
--   6. Profile updates: BEFORE UPDATE trigger prevents guests from altering username or privacy
--   7. handle_new_user: default guest profile privacy to 'private' (real accounts remain 'public')
-- ====================================================================

-- 1. Friendships: block guests from sending or modifying friend requests
DROP POLICY IF EXISTS "send friend request" ON public.friendships;
CREATE POLICY "send friend request" ON public.friendships FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = requester_id
    AND NOT public.is_blocked(requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );

DROP POLICY IF EXISTS "update own friendships" ON public.friendships;
CREATE POLICY "update own friendships" ON public.friendships FOR UPDATE TO authenticated
  USING (
    auth.uid() IN (requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  )
  WITH CHECK (
    auth.uid() IN (requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );

-- 2. Reactions: block guests from sending reactions
DROP POLICY IF EXISTS "send reactions to friends" ON public.reactions;
CREATE POLICY "send reactions to friends" ON public.reactions FOR INSERT TO authenticated
  WITH CHECK (
    from_user = auth.uid()
    AND public.are_friends(auth.uid(), to_user)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );

-- 3. Set Username: raise exception for guest users
CREATE OR REPLACE FUNCTION public.set_username(u text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  cur record;
  nu text := lower(trim(u));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  IF COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Guests cannot claim custom usernames. Please create an account.';
  END IF;

  IF nu !~ '^[a-z0-9_]{3,20}$' THEN
    RAISE EXCEPTION 'Username must be 3-20 characters: letters, numbers or underscore';
  END IF;

  SELECT * INTO cur FROM public.profiles WHERE id = auth.uid();
  IF cur.username = nu THEN
    RETURN nu;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = nu AND id <> auth.uid()) THEN
    RAISE EXCEPTION 'That username is already taken';
  END IF;

  IF cur.username_period_start < now() - interval '1 year' THEN
    UPDATE public.profiles
       SET username_changes = 0, username_period_start = now()
     WHERE id = auth.uid();
    cur.username_changes := 0;
  END IF;

  IF cur.username_changes >= 3 THEN
    RAISE EXCEPTION 'You have used all 3 username changes for this year';
  END IF;

  UPDATE public.profiles
     SET username = nu, username_changes = cur.username_changes + 1
   WHERE id = auth.uid();

  RETURN nu;
END $$;

REVOKE ALL ON FUNCTION public.set_username(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_username(text) TO authenticated;

-- 4. Search People: block guest callers and exclude guest profiles from results
-- Kept as language sql to maintain exact signature, optimizer inlining, and avoid variable shadowing.
DROP FUNCTION IF EXISTS public.search_people(text);
CREATE OR REPLACE FUNCTION public.search_people(q text)
RETURNS TABLE(id uuid, username text, display_name text, avatar_url text, privacy privacy_mode, friend_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
    AND NOT public.is_blocked(auth.uid(), p.id)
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
GRANT EXECUTE ON FUNCTION public.search_people(text) TO authenticated;

-- 5. Friends Leaderboard: empty result for guest callers
-- Kept as language sql to maintain exact return table schema and optimizer performance.
CREATE OR REPLACE FUNCTION public.friends_leaderboard(period text)
RETURNS TABLE(user_id uuid, display_name text, avatar_url text, points bigint, is_self boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
    AND NOT public.is_blocked((SELECT uid FROM me), c.uid)
  GROUP BY c.uid, p.display_name, p.avatar_url, p.anonymous_leaderboard
  ORDER BY 4 DESC;
$$;

REVOKE ALL ON FUNCTION public.friends_leaderboard(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.friends_leaderboard(text) TO authenticated;

-- 6. Profile Updates Guard Trigger
-- Preserves existing "own profile update" RLS policy (auth.uid() = id) untouched.
-- Adds a BEFORE UPDATE trigger that raises an exception if a guest attempts to alter
-- their username or set privacy away from 'private'.
-- Non-guests, service-role, and SQL-editor updates (where auth.jwt() is null or not anonymous) are unaffected.
CREATE OR REPLACE FUNCTION public.guard_guest_profile_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) THEN
    IF NEW.username IS DISTINCT FROM OLD.username THEN
      RAISE EXCEPTION 'Guests cannot change their username. Please create an account.';
    END IF;
    IF NEW.privacy IS DISTINCT FROM 'private'::public.privacy_mode THEN
      RAISE EXCEPTION 'Guest profiles must remain private. Please create an account.';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_guest_profile_update ON public.profiles;
CREATE TRIGGER guard_guest_profile_update
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_guest_profile_update();

-- 7. handle_new_user: set initial privacy to 'private' for anonymous users
-- Real signups (email, Google OAuth) continue to receive privacy = 'public' and identical username/display_name logic.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  base text;
  candidate text;
  n int := 0;
BEGIN
  base := left(regexp_replace(lower(coalesce(new.raw_user_meta_data->>'username',
            split_part(new.email,'@',1), 'saver')), '[^a-z0-9_]', '', 'g'), 14);
  IF length(base) < 3 THEN base := 'saver'; END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = candidate) LOOP
    n := n + 1;
    candidate := left(base, 14) || n::text;
  END LOOP;

  INSERT INTO public.profiles (id, display_name, avatar_url, username, privacy)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1), 'Saver'),
    new.raw_user_meta_data->>'avatar_url',
    candidate,
    CASE WHEN COALESCE(new.is_anonymous, false) THEN 'private'::public.privacy_mode ELSE 'public'::public.privacy_mode END
  ) ON CONFLICT (id) DO NOTHING;

  RETURN new;
END $$;

-- 8. Existing guest accounts cleanup: ensure any existing anonymous profiles have privacy set to private
UPDATE public.profiles p
SET privacy = 'private'::public.privacy_mode
FROM auth.users u
WHERE p.id = u.id AND COALESCE(u.is_anonymous, false) = true;
