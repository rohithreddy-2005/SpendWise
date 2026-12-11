-- ====================================================================
-- Migration: Friendships UPDATE Authorization & Immutability Guard
-- File: supabase/migrations/20261211180200_phase1a_friendships_update.sql
-- Scope (Decision 4):
--   - Preserve "update own friendships" USING/WITH CHECK semantics for participants
--     (non-guests only).
--   - Enforce immutable requester_id & addressee_id.
--   - Enforce that only addressee_id can accept or decline a pending request.
--   - Preserve per-side sharing settings (requester_id updates requester_share,
--     addressee_id updates addressee_share).
-- ====================================================================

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
