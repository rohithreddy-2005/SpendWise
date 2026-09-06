
CREATE TABLE public.user_badges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code text NOT NULL,
  earned_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'utc')::date),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code)
);

GRANT SELECT ON public.user_badges TO authenticated;
GRANT ALL ON public.user_badges TO service_role;

ALTER TABLE public.user_badges ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read own or friends badges" ON public.user_badges
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.are_friends(auth.uid(), user_id));

-- points are now server-side only
DROP POLICY IF EXISTS "insert own points" ON public.points_log;
DROP POLICY IF EXISTS "delete own points" ON public.points_log;
REVOKE INSERT, UPDATE, DELETE ON public.points_log FROM authenticated;

CREATE OR REPLACE FUNCTION public.award_points(_user uuid, _points integer, _reason text, _on date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _user IS NULL OR _points <= 0 THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM points_log WHERE user_id = _user AND reason = _reason AND earned_on = _on) THEN
    RETURN;
  END IF;
  INSERT INTO points_log (user_id, points, reason, earned_on) VALUES (_user, _points, _reason, _on);
END $$;
REVOKE EXECUTE ON FUNCTION public.award_points(uuid, integer, text, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.grant_badge(_user uuid, _code text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO user_badges (user_id, code) VALUES (_user, _code)
  ON CONFLICT (user_id, code) DO NOTHING;
END $$;
REVOKE EXECUTE ON FUNCTION public.grant_badge(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.on_expense_points()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.award_points(NEW.user_id, 10, 'Logged an expense', NEW.spent_on);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS expenses_award_points ON public.expenses;
CREATE TRIGGER expenses_award_points
AFTER INSERT ON public.expenses
FOR EACH ROW EXECUTE FUNCTION public.on_expense_points();

CREATE OR REPLACE FUNCTION public.sync_gamification()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  today date := (now() AT TIME ZONE 'utc')::date;
  cur_month date := date_trunc('month', (now() AT TIME ZONE 'utc')::date)::date;
  prev_month date := (date_trunc('month', (now() AT TIME ZONE 'utc')::date) - interval '1 month')::date;
  d date;
  streak int := 0;
  total int := 0;
  cnt int := 0;
  lim numeric := 0;
  spent numeric := 0;
  kept boolean := false;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;

  d := today;
  IF NOT EXISTS (SELECT 1 FROM expenses WHERE user_id = uid AND spent_on = d) THEN
    d := today - 1;
  END IF;
  WHILE EXISTS (SELECT 1 FROM expenses WHERE user_id = uid AND spent_on = d) LOOP
    streak := streak + 1;
    d := d - 1;
  END LOOP;

  IF streak >= 7 THEN PERFORM public.award_points(uid, 50, 'Seven-day logging streak', today); END IF;
  IF streak >= 30 THEN PERFORM public.award_points(uid, 200, 'Thirty-day logging streak', today); END IF;

  SELECT coalesce(sum(limit_amount), 0) INTO lim FROM budgets WHERE user_id = uid AND month = prev_month;
  SELECT coalesce(sum(amount), 0) INTO spent FROM expenses
    WHERE user_id = uid AND spent_on >= prev_month AND spent_on < cur_month;
  kept := lim > 0 AND spent <= lim;
  IF kept THEN
    PERFORM public.award_points(uid, 150, 'Stayed under budget in ' || to_char(prev_month, 'Mon YYYY'), today);
  END IF;

  SELECT count(*) INTO cnt FROM expenses WHERE user_id = uid;
  IF cnt >= 1 THEN PERFORM public.grant_badge(uid, 'first_log'); END IF;
  IF cnt >= 25 THEN PERFORM public.grant_badge(uid, 'quarter_century'); END IF;
  IF cnt >= 100 THEN PERFORM public.grant_badge(uid, 'century'); END IF;
  IF streak >= 7 THEN PERFORM public.grant_badge(uid, 'streak_7'); END IF;
  IF streak >= 30 THEN PERFORM public.grant_badge(uid, 'streak_30'); END IF;
  IF kept THEN PERFORM public.grant_badge(uid, 'budget_hero'); END IF;
  IF EXISTS (SELECT 1 FROM budgets WHERE user_id = uid AND month = cur_month) THEN
    PERFORM public.grant_badge(uid, 'planner');
  END IF;
  IF EXISTS (SELECT 1 FROM friendships WHERE status = 'accepted' AND (requester_id = uid OR addressee_id = uid)) THEN
    PERFORM public.grant_badge(uid, 'social');
  END IF;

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
END $$;

GRANT EXECUTE ON FUNCTION public.sync_gamification() TO authenticated;
