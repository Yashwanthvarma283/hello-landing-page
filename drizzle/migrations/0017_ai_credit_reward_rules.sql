CREATE TABLE public.ai_credit_reward_rules (
  key text PRIMARY KEY,
  label text NOT NULL,
  description text,
  amount numeric(12,2) NOT NULL DEFAULT 1 CHECK (amount > 0),
  enabled boolean NOT NULL DEFAULT true,
  per_day_limit integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_credit_reward_rules TO authenticated;
GRANT ALL ON public.ai_credit_reward_rules TO service_role;
ALTER TABLE public.ai_credit_reward_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view enabled credit rules, admins view all"
ON public.ai_credit_reward_rules FOR SELECT TO authenticated
USING (enabled = true OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Admins add credit rules"
ON public.ai_credit_reward_rules FOR INSERT TO authenticated
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Admins change credit rules"
ON public.ai_credit_reward_rules FOR UPDATE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Admins remove credit rules"
ON public.ai_credit_reward_rules FOR DELETE TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coin_reward_rules TO authenticated;
GRANT ALL ON public.store_items, public.coin_reward_rules TO service_role;

CREATE OR REPLACE FUNCTION public.award_coins(_user_id uuid, _rule_key text, _claim_key text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _rule RECORD;
  _crule RECORD;
  _has_coin BOOLEAN;
  _has_credit BOOLEAN;
  _claim TEXT;
  _amount INT := 0;
  _boost BOOLEAN;
  _mult INT := 1;
BEGIN
  IF _user_id IS NULL THEN RETURN 0; END IF;
  -- Only the user themself (or staff / server code) may claim a reward for an account.
  IF auth.uid() IS DISTINCT FROM _user_id
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator')) THEN
    RETURN 0;
  END IF;

  SELECT * INTO _rule FROM coin_reward_rules WHERE key = _rule_key AND enabled = true;
  _has_coin := FOUND;
  SELECT * INTO _crule FROM ai_credit_reward_rules WHERE key = _rule_key AND enabled = true;
  _has_credit := FOUND;
  IF NOT _has_coin AND NOT _has_credit THEN RETURN 0; END IF;

  _claim := COALESCE(_claim_key, to_char(now(), 'YYYY-MM-DD') || ':' || _rule_key);

  BEGIN
    INSERT INTO coin_daily_claims (user_id, rule_key, claim_key) VALUES (_user_id, _rule_key, _claim);
  EXCEPTION WHEN unique_violation THEN
    RETURN 0;
  END;

  IF _has_coin THEN
    SELECT EXISTS(
      SELECT 1 FROM user_inventory
      WHERE user_id = _user_id AND item_slug = 'xp_boost_24h'
        AND equipped = true AND expires_at > now()
    ) INTO _boost;
    IF _boost THEN _mult := 2; END IF;
    _amount := _rule.amount * _mult;

    INSERT INTO user_coins (user_id, balance, lifetime_earned)
    VALUES (_user_id, _amount, _amount)
    ON CONFLICT (user_id) DO UPDATE SET
      balance = user_coins.balance + _amount,
      lifetime_earned = user_coins.lifetime_earned + _amount,
      updated_at = now();

    INSERT INTO coin_transactions (user_id, amount, kind, reason, meta)
    VALUES (_user_id, _amount, 'earn', _rule.label || CASE WHEN _mult > 1 THEN ' (2x boost)' ELSE '' END,
            jsonb_build_object('rule_key', _rule_key, 'claim_key', _claim, 'multiplier', _mult));
  END IF;

  IF _has_credit THEN
    PERFORM ai_credits_ensure_wallet(_user_id);
    UPDATE user_ai_credits
      SET balance = balance + _crule.amount,
          lifetime_granted = lifetime_granted + _crule.amount
      WHERE user_id = _user_id;
    INSERT INTO ai_credit_transactions (user_id, amount, kind, reason, meta)
    VALUES (_user_id, _crule.amount, 'reward', 'Earned: ' || _crule.label,
            jsonb_build_object('rule_key', _rule_key, 'claim_key', _claim));
  END IF;

  RETURN _amount;
END;
$function$;