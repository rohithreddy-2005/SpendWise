# Phase 1A Rollback SQL Guide

These rollback scripts reverse each Phase 1A migration in **reverse order** (`20261211180200` → `20261211180100` → `20261211180000`). Do not place rollback files inside `supabase/migrations/`.

---

## 1. Rollback `20261211180200_phase1a_friendships_update.sql`

```sql
DROP TRIGGER IF EXISTS guard_friendships_update ON public.friendships;
DROP FUNCTION IF EXISTS public.guard_friendships_update();

GRANT UPDATE ON public.friendships TO authenticated;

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
```

---

## 2. Rollback `20261211180100_phase1a_profile_private_columns.sql`

```sql
REVOKE EXECUTE ON FUNCTION public.get_my_private_profile() FROM authenticated, service_role;
DROP FUNCTION IF EXISTS public.get_my_private_profile();

GRANT SELECT ON public.profiles TO authenticated;
```

---

## 3. Rollback `20261211180000_phase1a_security_hardening.sql`

```sql
-- Restore expenses policies
DROP POLICY IF EXISTS "insert own expenses" ON public.expenses;
CREATE POLICY "insert own expenses" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "update own expenses" ON public.expenses;
CREATE POLICY "update own expenses" ON public.expenses
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON FUNCTION app_private.expense_group_unchanged(uuid, uuid) FROM authenticated, service_role;
DROP FUNCTION IF EXISTS app_private.expense_group_unchanged(uuid, uuid);

-- Restore group_members policy & drop immutability trigger
DROP TRIGGER IF EXISTS guard_group_member_immutable ON public.group_members;
DROP FUNCTION IF EXISTS public.guard_group_member_immutable();

GRANT UPDATE ON public.group_members TO authenticated;

DROP POLICY IF EXISTS "owner updates members" ON public.group_members;
CREATE POLICY "owner updates members" ON public.group_members
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = group_id AND g.owner_id = auth.uid()
    )
  )
  WITH CHECK (true);

-- Restore profiles policies, grants, and drop username column guard
DROP POLICY IF EXISTS "read visible profiles" ON public.profiles;
CREATE POLICY "read visible profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING ((id = auth.uid()) OR app_private.can_view_profile(auth.uid(), id));

DROP TRIGGER IF EXISTS guard_profile_username_columns ON public.profiles;
DROP FUNCTION IF EXISTS public.guard_profile_username_columns();

GRANT INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT UPDATE ON public.reactions TO authenticated;

-- Restore prior set_username() definition (20261014220000)
CREATE OR REPLACE FUNCTION public.set_username(u text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
```
