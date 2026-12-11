-- ====================================================================
-- Migration: Friendships INSERT, UPDATE & DELETE Authorization Hardening
-- File: supabase/migrations/20261211180200_phase1a_friendships_update.sql
-- Scope:
--   - INSERT hardening: column-level GRANT INSERT (requester_id, addressee_id),
--     strict WITH CHECK ("send friend request"), and BEFORE INSERT trigger
--     requiring pending status, summary sharing defaults, non-guest caller,
--     no self-friend, no active reverse friendship, and no blocks.
--   - UPDATE hardening: preserve participant checks (non-guests only), column
--     GRANT UPDATE (status, requester_share, addressee_share), immutable IDs,
--     per-side share ownership, and addressee-only pending -> accepted/declined.
--   - DELETE hardening: only participants (non-guests) may delete friendships.
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. INSERT authorization
-- --------------------------------------------------------------------
REVOKE INSERT ON public.friendships FROM PUBLIC, anon, authenticated;
GRANT INSERT (
  requester_id,
  addressee_id
) ON public.friendships TO authenticated;

DROP POLICY IF EXISTS "send friend request" ON public.friendships;
CREATE POLICY "send friend request" ON public.friendships
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = requester_id
    AND requester_id <> addressee_id
    AND status = 'pending'::public.friend_status
    AND requester_share = 'summary'::public.share_level
    AND addressee_share = 'summary'::public.share_level
    AND NOT app_private.is_blocked(requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );

CREATE OR REPLACE FUNCTION public.guard_friendships_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'app_private', 'pg_temp'
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) THEN
      RAISE EXCEPTION 'Guests cannot send friend requests.';
    END IF;

    IF NEW.requester_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Only the requester can create a friend request.';
    END IF;

    IF NEW.requester_id = NEW.addressee_id THEN
      RAISE EXCEPTION 'Cannot send a friend request to yourself.';
    END IF;

    IF NEW.status IS DISTINCT FROM 'pending'::public.friend_status THEN
      RAISE EXCEPTION 'New friend requests must start in pending status.';
    END IF;

    IF NEW.requester_share IS DISTINCT FROM 'summary'::public.share_level
       OR NEW.addressee_share IS DISTINCT FROM 'summary'::public.share_level THEN
      RAISE EXCEPTION 'New friendships must default to summary sharing.';
    END IF;

    IF app_private.is_blocked(NEW.requester_id, NEW.addressee_id) THEN
      RAISE EXCEPTION 'Cannot send a friend request between blocked users.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE f.requester_id = NEW.addressee_id
        AND f.addressee_id = NEW.requester_id
        AND f.status IN ('pending'::public.friend_status, 'accepted'::public.friend_status)
    ) THEN
      RAISE EXCEPTION 'An active friendship or incoming request already exists with this user.';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_friendships_insert ON public.friendships;
CREATE TRIGGER guard_friendships_insert
  BEFORE INSERT ON public.friendships
  FOR EACH ROW EXECUTE FUNCTION public.guard_friendships_insert();

REVOKE ALL ON FUNCTION public.guard_friendships_insert() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_friendships_insert() TO service_role;

-- --------------------------------------------------------------------
-- 2. UPDATE authorization
-- --------------------------------------------------------------------
DROP POLICY IF EXISTS "update own friendships" ON public.friendships;
CREATE POLICY "update own friendships" ON public.friendships
  FOR UPDATE TO authenticated
  USING (
    auth.uid() IN (requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  )
  WITH CHECK (
    auth.uid() IN (requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );

REVOKE UPDATE ON public.friendships FROM authenticated;
GRANT UPDATE (
  status,
  requester_share,
  addressee_share
) ON public.friendships TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_friendships_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) THEN
      RAISE EXCEPTION 'Guests cannot modify friendships.';
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.requester_id IS DISTINCT FROM OLD.requester_id
       OR NEW.addressee_id IS DISTINCT FROM OLD.addressee_id THEN
      RAISE EXCEPTION 'Friendship participants cannot be changed.';
    END IF;

    IF NEW.requester_share IS DISTINCT FROM OLD.requester_share
       AND auth.uid() <> OLD.requester_id THEN
      RAISE EXCEPTION 'Only the requester can update requester_share.';
    END IF;

    IF NEW.addressee_share IS DISTINCT FROM OLD.addressee_share
       AND auth.uid() <> OLD.addressee_id THEN
      RAISE EXCEPTION 'Only the addressee can update addressee_share.';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status IN ('accepted'::public.friend_status, 'declined'::public.friend_status) THEN
        IF OLD.status <> 'pending'::public.friend_status OR auth.uid() <> OLD.addressee_id THEN
          RAISE EXCEPTION 'Only the recipient can accept or decline a pending friend request.';
        END IF;
      ELSIF NEW.status = 'pending'::public.friend_status THEN
        RAISE EXCEPTION 'Cannot revert friendship status to pending.';
      ELSE
        RAISE EXCEPTION 'Unsupported friendship status transition.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_friendships_update ON public.friendships;
CREATE TRIGGER guard_friendships_update
  BEFORE UPDATE ON public.friendships
  FOR EACH ROW EXECUTE FUNCTION public.guard_friendships_update();

REVOKE ALL ON FUNCTION public.guard_friendships_update() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_friendships_update() TO service_role;

-- --------------------------------------------------------------------
-- 3. DELETE authorization
-- --------------------------------------------------------------------
DROP POLICY IF EXISTS "remove own friendships" ON public.friendships;
CREATE POLICY "remove own friendships" ON public.friendships
  FOR DELETE TO authenticated
  USING (
    auth.uid() IN (requester_id, addressee_id)
    AND NOT COALESCE((auth.jwt()->>'is_anonymous')::boolean, false)
  );
