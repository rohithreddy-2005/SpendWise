-- Migration: Demo data separation and backdating gamification integrity
-- 1. Adds is_demo column to expenses and budgets
-- 2. Updates on_expense_points to skip demo data and only award points within [created_at::date - 2, created_at::date + 1]
-- 3. Updates sync_gamification to exclude demo data and require timely logged dates for streaks and volume badges

-- 1. Schema changes
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

ALTER TABLE public.budgets
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS expenses_user_is_demo_idx
  ON public.expenses(user_id, is_demo);

CREATE INDEX IF NOT EXISTS budgets_user_is_demo_idx
  ON public.budgets(user_id, is_demo);

-- 2. on_expense_points trigger function
CREATE OR REPLACE FUNCTION public.on_expense_points()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  created_d date;
BEGIN
  -- Do not award points for demo expenses
  IF COALESCE(NEW.is_demo, false) THEN
    RETURN NEW;
  END IF;

  -- Backdating restriction: award points only when spent_on is within 2 days before or 1 day after created_at::date
  created_d := (NEW.created_at AT TIME ZONE 'utc')::date;
  IF NEW.spent_on < (created_d - 2) OR NEW.spent_on > (created_d + 1) THEN
    RETURN NEW;
  END IF;

  PERFORM public.award_points(NEW.user_id, 10, 'Logged an expense', NEW.spent_on);
  RETURN NEW;
END $function$;

REVOKE ALL ON FUNCTION public.on_expense_points() FROM public;
GRANT EXECUTE ON FUNCTION public.on_expense_points() TO anon, authenticated, service_role;

-- 3. sync_gamification function
CREATE OR REPLACE FUNCTION public.sync_gamification()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  uid uuid := auth.uid();
  today date := (now() AT TIME ZONE 'utc')::date;
  cur_month date := date_trunc('month', (now() AT TIME ZONE 'utc')::date)::date;
  prev_month date := (date_trunc('month', (now() AT TIME ZONE 'utc')::date) - interval '1 month')::date;
  d date;
  streak_start date;
  streak int := 0;
  total int := 0;
  cnt int := 0;
  lim numeric := 0;
  spent numeric := 0;
  kept boolean := false;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;

  -- 1. Streak counting: only non-demo expenses with spent_on within [created_at::date - 2, created_at::date + 1]
  d := today;
  IF NOT EXISTS (
    SELECT 1 FROM expenses
    WHERE user_id = uid
      AND spent_on = d
      AND NOT is_demo
      AND spent_on >= (created_at AT TIME ZONE 'utc')::date - 2
      AND spent_on <= (created_at AT TIME ZONE 'utc')::date + 1
  ) THEN
    d := today - 1;
  END IF;
  WHILE EXISTS (
    SELECT 1 FROM expenses
    WHERE user_id = uid
      AND spent_on = d
      AND NOT is_demo
      AND spent_on >= (created_at AT TIME ZONE 'utc')::date - 2
      AND spent_on <= (created_at AT TIME ZONE 'utc')::date + 1
  ) LOOP
    streak := streak + 1;
    d := d - 1;
  END LOOP;

  -- The oldest day in this unbroken streak is (d + 1). Using streak_start as earned_on
  -- ensures milestone bonuses are awarded exactly once per unique streak run.
  streak_start := d + 1;

  IF streak >= 7 THEN PERFORM public.award_points(uid, 50, 'Seven-day logging streak', streak_start); END IF;
  IF streak >= 30 THEN PERFORM public.award_points(uid, 200, 'Thirty-day logging streak', streak_start); END IF;

  -- 2. Budget adherence: exclude demo budgets and demo expenses
  SELECT coalesce(sum(limit_amount), 0) INTO lim FROM budgets
    WHERE user_id = uid AND month = prev_month AND NOT is_demo;
  SELECT coalesce(sum(amount), 0) INTO spent FROM expenses
    WHERE user_id = uid AND spent_on >= prev_month AND spent_on < cur_month AND NOT is_demo;
  kept := lim > 0 AND spent <= lim;
  IF kept THEN
    PERFORM public.award_points(uid, 150, 'Stayed under budget in ' || to_char(prev_month, 'Mon YYYY'), prev_month);
  END IF;

  -- 3. Volume badges: only count eligible non-demo expenses within allowed logging window
  SELECT count(*) INTO cnt FROM expenses
    WHERE user_id = uid
      AND NOT is_demo
      AND spent_on >= (created_at AT TIME ZONE 'utc')::date - 2
      AND spent_on <= (created_at AT TIME ZONE 'utc')::date + 1;

  IF cnt >= 1 THEN PERFORM public.grant_badge(uid, 'first_log'); END IF;
  IF cnt >= 25 THEN PERFORM public.grant_badge(uid, 'quarter_century'); END IF;
  IF cnt >= 100 THEN PERFORM public.grant_badge(uid, 'century'); END IF;
  IF streak >= 7 THEN PERFORM public.grant_badge(uid, 'streak_7'); END IF;
  IF streak >= 30 THEN PERFORM public.grant_badge(uid, 'streak_30'); END IF;
  IF kept THEN PERFORM public.grant_badge(uid, 'budget_hero'); END IF;

  IF EXISTS (SELECT 1 FROM budgets WHERE user_id = uid AND month = cur_month AND NOT is_demo) THEN
    PERFORM public.grant_badge(uid, 'planner');
  END IF;

  IF EXISTS (SELECT 1 FROM friendships WHERE status = 'accepted' AND (requester_id = uid OR addressee_id = uid)) THEN
    PERFORM public.grant_badge(uid, 'social');
  END IF;

  -- 4. Tier badges based on total earned points
  SELECT coalesce(sum(points), 0) INTO total FROM points_log WHERE user_id = uid;
  IF total >= 750 THEN PERFORM public.grant_badge(uid, 'silver'); END IF;
  IF total >= 2000 THEN PERFORM public.grant_badge(uid, 'gold'); END IF;
  IF total >= 5000 THEN PERFORM public.grant_badge(uid, 'platinum'); END IF;
  IF total >= 10000 THEN PERFORM public.grant_badge(uid, 'diamond'); END IF;

  RETURN jsonb_build_object(
    'points', total,
    'streak', streak,
    'expense_count', cnt,
    'badges', coalesce((
      SELECT jsonb_agg(jsonb_build_object('code', code, 'earned_on', earned_on) ORDER BY earned_on, code)
      FROM user_badges WHERE user_id = uid
    ), '[]'::jsonb)
  );
END $function$;

REVOKE ALL ON FUNCTION public.sync_gamification() FROM public;
GRANT EXECUTE ON FUNCTION public.sync_gamification() TO anon, authenticated, service_role;
