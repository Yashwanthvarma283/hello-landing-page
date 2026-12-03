CREATE INDEX IF NOT EXISTS coin_daily_claims_user_rule_created_idx ON public.coin_daily_claims (user_id, rule_key, created_at);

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
  _limit INT;
  _today INT;
BEGIN
  IF _user_id IS NULL THEN RETURN 0; END IF;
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

  _limit := LEAST(
    CASE WHEN _has_coin THEN _rule.per_day_limit END,
    CASE WHEN _has_credit THEN _crule.per_day_limit END
  );
  IF _limit IS NOT NULL AND _limit > 0 THEN
    SELECT count(*) INTO _today FROM coin_daily_claims
      WHERE user_id = _user_id AND rule_key = _rule_key AND created_at >= date_trunc('day', now());
    IF _today >= _limit THEN RETURN 0; END IF;
  END IF;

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