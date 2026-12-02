-- ── AI credit settings ─────────────────────────────────────────────
ALTER TABLE public.ai_settings
  ADD COLUMN IF NOT EXISTS tokens_per_credit integer NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS signup_credits numeric(12,2) NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS credits_enabled boolean NOT NULL DEFAULT true;
INSERT INTO public.ai_settings (id) VALUES (true) ON CONFLICT DO NOTHING;

ALTER TABLE public.ai_usage_logs
  ADD COLUMN IF NOT EXISTS credits_used numeric(12,2) NOT NULL DEFAULT 0;

-- ── Wallets ────────────────────────────────────────────────────────
CREATE TABLE public.user_ai_credits (
  user_id uuid PRIMARY KEY,
  balance numeric(12,2) NOT NULL DEFAULT 0,
  lifetime_granted numeric(14,2) NOT NULL DEFAULT 0,
  lifetime_purchased numeric(14,2) NOT NULL DEFAULT 0,
  lifetime_used numeric(14,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.user_ai_credits TO authenticated;
GRANT ALL ON public.user_ai_credits TO service_role;
ALTER TABLE public.user_ai_credits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "View own or staff view all AI credits" ON public.user_ai_credits
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR (select public.has_role((select auth.uid()), 'admin'))
    OR (select public.has_role((select auth.uid()), 'moderator'))
  );
CREATE TRIGGER trg_user_ai_credits_updated BEFORE UPDATE ON public.user_ai_credits
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.ai_credit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount numeric(12,2) NOT NULL,
  kind text NOT NULL,
  reason text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_credit_tx_user ON public.ai_credit_transactions (user_id, created_at DESC);
GRANT SELECT ON public.ai_credit_transactions TO authenticated;
GRANT ALL ON public.ai_credit_transactions TO service_role;
ALTER TABLE public.ai_credit_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "View own or staff view all AI credit history" ON public.ai_credit_transactions
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR (select public.has_role((select auth.uid()), 'admin'))
    OR (select public.has_role((select auth.uid()), 'moderator'))
  );

-- Create a wallet with the starting credits if the user has none yet.
CREATE OR REPLACE FUNCTION public.ai_credits_ensure_wallet(_uid uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _start numeric(12,2);
BEGIN
  IF _uid IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM user_ai_credits WHERE user_id = _uid) THEN RETURN; END IF;
  SELECT COALESCE(signup_credits, 0) INTO _start FROM ai_settings WHERE id = true;
  _start := COALESCE(_start, 0);
  INSERT INTO user_ai_credits (user_id, balance, lifetime_granted)
  VALUES (_uid, _start, _start)
  ON CONFLICT (user_id) DO NOTHING;
  IF FOUND AND _start > 0 THEN
    INSERT INTO ai_credit_transactions (user_id, amount, kind, reason)
    VALUES (_uid, _start, 'signup', 'Starting AI credits');
  END IF;
END; $$;
REVOKE EXECUTE ON FUNCTION public.ai_credits_ensure_wallet(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_credits_ensure_wallet(uuid) TO service_role;

-- Signed-in user's own wallet + the public credit settings.
CREATE OR REPLACE FUNCTION public.get_my_ai_credits()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid(); _w record; _s record; _exempt boolean;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  PERFORM ai_credits_ensure_wallet(_uid);
  SELECT * INTO _w FROM user_ai_credits WHERE user_id = _uid;
  SELECT tokens_per_credit, credits_enabled INTO _s FROM ai_settings WHERE id = true;
  _exempt := has_role(_uid, 'admin');
  RETURN jsonb_build_object(
    'balance', _w.balance,
    'lifetime_granted', _w.lifetime_granted,
    'lifetime_purchased', _w.lifetime_purchased,
    'lifetime_used', _w.lifetime_used,
    'tokens_per_credit', COALESCE(_s.tokens_per_credit, 1000),
    'credits_enabled', COALESCE(_s.credits_enabled, true),
    'unlimited', _exempt OR NOT COALESCE(_s.credits_enabled, true)
  );
END; $$;
REVOKE EXECUTE ON FUNCTION public.get_my_ai_credits() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_my_ai_credits() TO authenticated, service_role;

-- Server-side check before an AI call (edge functions only).
CREATE OR REPLACE FUNCTION public.ai_credits_check(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _bal numeric(12,2); _enabled boolean; _exempt boolean;
BEGIN
  SELECT COALESCE(credits_enabled, true) INTO _enabled FROM ai_settings WHERE id = true;
  _enabled := COALESCE(_enabled, true);
  _exempt := has_role(p_user_id, 'admin');
  PERFORM ai_credits_ensure_wallet(p_user_id);
  SELECT balance INTO _bal FROM user_ai_credits WHERE user_id = p_user_id;
  RETURN jsonb_build_object(
    'balance', COALESCE(_bal, 0),
    'allowed', _exempt OR NOT _enabled OR COALESCE(_bal, 0) > 0,
    'charge', _enabled AND NOT _exempt
  );
END; $$;
REVOKE EXECUTE ON FUNCTION public.ai_credits_check(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_credits_check(uuid) TO service_role;

-- Pure conversion: tokens -> credits (rounded up to 0.01, never below 0.01 for a non-zero call).
CREATE OR REPLACE FUNCTION public.ai_tokens_to_credits(p_tokens integer, p_tokens_per_credit integer)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN COALESCE(p_tokens, 0) <= 0 THEN 0::numeric
    ELSE GREATEST(ceil(p_tokens::numeric * 100 / GREATEST(COALESCE(p_tokens_per_credit, 1000), 1)) / 100, 0.01) END;
$$;

-- Server-side charge after a successful AI call (edge functions only). Returns credits charged.
CREATE OR REPLACE FUNCTION public.ai_credits_charge(p_user_id uuid, p_tokens integer)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _tpc integer; _enabled boolean; _cost numeric(12,2);
BEGIN
  IF p_user_id IS NULL OR COALESCE(p_tokens, 0) <= 0 THEN RETURN 0; END IF;
  SELECT tokens_per_credit, credits_enabled INTO _tpc, _enabled FROM ai_settings WHERE id = true;
  IF NOT COALESCE(_enabled, true) OR has_role(p_user_id, 'admin') THEN RETURN 0; END IF;
  _cost := ai_tokens_to_credits(p_tokens, _tpc);
  PERFORM ai_credits_ensure_wallet(p_user_id);
  UPDATE user_ai_credits
    SET balance = GREATEST(balance - _cost, 0),
        lifetime_used = lifetime_used + _cost
    WHERE user_id = p_user_id;
  RETURN _cost;
END; $$;
REVOKE EXECUTE ON FUNCTION public.ai_credits_charge(uuid, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_credits_charge(uuid, integer) TO service_role;

-- Admin: add or remove a user's credits.
CREATE OR REPLACE FUNCTION public.admin_adjust_ai_credits(_target_user uuid, _amount numeric, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Only admins can change AI credits'; END IF;
  IF _amount IS NULL OR _amount = 0 THEN RAISE EXCEPTION 'Amount must not be zero'; END IF;
  PERFORM ai_credits_ensure_wallet(_target_user);
  UPDATE user_ai_credits
    SET balance = GREATEST(balance + _amount, 0),
        lifetime_granted = lifetime_granted + GREATEST(_amount, 0)
    WHERE user_id = _target_user;
  INSERT INTO ai_credit_transactions (user_id, amount, kind, reason, meta)
  VALUES (_target_user, _amount, 'admin', COALESCE(NULLIF(_reason, ''), 'Admin adjustment'), jsonb_build_object('admin_id', auth.uid()));
END; $$;
REVOKE EXECUTE ON FUNCTION public.admin_adjust_ai_credits(uuid, numeric, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_adjust_ai_credits(uuid, numeric, text) TO authenticated, service_role;

-- Admin: read and change credit settings.
CREATE OR REPLACE FUNCTION public.admin_get_ai_credit_settings()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _s record;
BEGIN
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admin only'; END IF;
  SELECT tokens_per_credit, signup_credits, credits_enabled, updated_at INTO _s FROM ai_settings WHERE id = true;
  RETURN jsonb_build_object('tokens_per_credit', _s.tokens_per_credit, 'signup_credits', _s.signup_credits,
                            'credits_enabled', _s.credits_enabled, 'updated_at', _s.updated_at);
END; $$;
REVOKE EXECUTE ON FUNCTION public.admin_get_ai_credit_settings() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_ai_credit_settings() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_update_ai_credit_settings(_tokens_per_credit integer, _signup_credits numeric, _credits_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admin only'; END IF;
  IF _tokens_per_credit IS NULL OR _tokens_per_credit < 1 OR _tokens_per_credit > 10000000 THEN
    RAISE EXCEPTION 'Tokens per credit must be between 1 and 10,000,000';
  END IF;
  IF _signup_credits IS NULL OR _signup_credits < 0 OR _signup_credits > 1000000 THEN
    RAISE EXCEPTION 'Starting credits must be between 0 and 1,000,000';
  END IF;
  UPDATE ai_settings SET tokens_per_credit = _tokens_per_credit, signup_credits = _signup_credits,
    credits_enabled = COALESCE(_credits_enabled, true), updated_at = now(), updated_by = auth.uid()
  WHERE id = true;
END; $$;
REVOKE EXECUTE ON FUNCTION public.admin_update_ai_credit_settings(integer, numeric, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_ai_credit_settings(integer, numeric, boolean) TO authenticated, service_role;

-- ── Store: AI credit packs ─────────────────────────────────────────
INSERT INTO public.store_items (slug, name, description, category, price, icon, enabled, sort_order, meta) VALUES
  ('ai_credits_50',  'AI Credits · 50',  'Adds 50 AI credits to your wallet.',  'ai_credits', 100, 'sparkles', true, 0, '{"credits": 50}'::jsonb),
  ('ai_credits_150', 'AI Credits · 150', 'Adds 150 AI credits to your wallet.', 'ai_credits', 250, 'sparkles', true, 0, '{"credits": 150}'::jsonb),
  ('ai_credits_500', 'AI Credits · 500', 'Adds 500 AI credits to your wallet.', 'ai_credits', 700, 'sparkles', true, 0, '{"credits": 500}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

CREATE OR REPLACE FUNCTION public.purchase_item(_item_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid UUID := auth.uid();
  _item RECORD;
  _bal INT;
  _days INT;
  _hours INT;
  _new_expiry TIMESTAMPTZ;
  _credits numeric(12,2);
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO _item FROM store_items WHERE slug = _item_slug AND enabled = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not available'; END IF;

  SELECT balance INTO _bal FROM user_coins WHERE user_id = _uid FOR UPDATE;
  IF _bal IS NULL OR _bal < _item.price THEN RAISE EXCEPTION 'Insufficient coins'; END IF;

  UPDATE user_coins
  SET balance = balance - _item.price,
      lifetime_spent = lifetime_spent + _item.price,
      updated_at = now()
  WHERE user_id = _uid;

  -- AI credit packs go straight into the AI credits wallet.
  IF _item.category = 'ai_credits' THEN
    _credits := NULLIF(_item.meta->>'credits', '')::numeric;
    IF _credits IS NULL OR _credits <= 0 THEN RAISE EXCEPTION 'This credit pack is misconfigured'; END IF;
    PERFORM ai_credits_ensure_wallet(_uid);
    UPDATE user_ai_credits
      SET balance = balance + _credits, lifetime_purchased = lifetime_purchased + _credits
      WHERE user_id = _uid;
    INSERT INTO ai_credit_transactions (user_id, amount, kind, reason, meta)
    VALUES (_uid, _credits, 'purchase', 'Store: ' || _item.name, jsonb_build_object('item_slug', _item_slug, 'coins', _item.price));
    INSERT INTO coin_transactions (user_id, amount, kind, reason, meta)
    VALUES (_uid, -_item.price, 'spend', 'Purchase: ' || _item.name, jsonb_build_object('item_slug', _item_slug));
    RETURN jsonb_build_object('ok', true, 'remaining', _bal - _item.price, 'credits_added', _credits);
  END IF;

  _days  := NULLIF(_item.meta->>'duration_days','')::INT;
  _hours := NULLIF(_item.meta->>'duration_hours','')::INT;
  IF _hours IS NOT NULL THEN
    _new_expiry := now() + (_hours || ' hours')::interval;
  ELSE
    _new_expiry := NULL;
  END IF;

  INSERT INTO user_inventory (user_id, item_slug, quantity, expires_at, acquired_at)
  VALUES (_uid, _item_slug, 1, _new_expiry, now())
  ON CONFLICT (user_id, item_slug) DO UPDATE SET
    quantity = user_inventory.quantity + 1,
    expires_at = CASE
      WHEN _hours IS NOT NULL THEN
        CASE WHEN user_inventory.expires_at IS NULL OR user_inventory.expires_at < now()
             THEN _new_expiry
             ELSE user_inventory.expires_at + (_hours || ' hours')::interval END
      WHEN _days IS NOT NULL THEN
        CASE WHEN user_inventory.expires_at IS NOT NULL AND user_inventory.expires_at > now()
             THEN user_inventory.expires_at + (_days || ' days')::interval
             ELSE NULL END
      ELSE user_inventory.expires_at
    END,
    acquired_at = now();

  INSERT INTO coin_transactions (user_id, amount, kind, reason, meta)
  VALUES (_uid, -_item.price, 'spend', 'Purchase: ' || _item.name, jsonb_build_object('item_slug', _item_slug));

  RETURN jsonb_build_object('ok', true, 'remaining', _bal - _item.price, 'expires_at', _new_expiry);
END;
$function$;

-- ── Moderator access: coins admin ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_adjust_coins(_target_user uuid, _amount integer, _reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator')) THEN RAISE EXCEPTION 'Admins and moderators only'; END IF;

  INSERT INTO user_coins (user_id, balance, lifetime_earned, lifetime_spent)
  VALUES (_target_user, GREATEST(_amount, 0), GREATEST(_amount, 0), GREATEST(-_amount, 0))
  ON CONFLICT (user_id) DO UPDATE SET
    balance = GREATEST(user_coins.balance + _amount, 0),
    lifetime_earned = user_coins.lifetime_earned + GREATEST(_amount, 0),
    lifetime_spent = user_coins.lifetime_spent + GREATEST(-_amount, 0),
    updated_at = now();

  INSERT INTO coin_transactions (user_id, amount, kind, reason, meta)
  VALUES (_target_user, _amount, 'admin', COALESCE(_reason, 'Admin adjustment'), jsonb_build_object('admin_id', auth.uid()));
END;
$function$;

DROP POLICY IF EXISTS "Admins manage rules" ON public.coin_reward_rules;
CREATE POLICY "Staff manage rules" ON public.coin_reward_rules FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'))
  WITH CHECK (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'));

DROP POLICY IF EXISTS "Admins manage items" ON public.store_items;
CREATE POLICY "Staff manage items" ON public.store_items FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'))
  WITH CHECK (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'));

DROP POLICY IF EXISTS "Admins view all balances" ON public.user_coins;
CREATE POLICY "Staff view all balances" ON public.user_coins FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'));

DROP POLICY IF EXISTS "Admins view all tx" ON public.coin_transactions;
CREATE POLICY "Staff view all tx" ON public.coin_transactions FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'));

-- ── Moderator access: issues ───────────────────────────────────────
DROP POLICY IF EXISTS "Admins can view all issues" ON public.issues;
CREATE POLICY "Staff can view all issues" ON public.issues FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'));
DROP POLICY IF EXISTS "Admins can update issues" ON public.issues;
CREATE POLICY "Staff can update issues" ON public.issues FOR UPDATE TO authenticated
  USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'));
DROP POLICY IF EXISTS "Admins can view all issue messages" ON public.issue_messages;
CREATE POLICY "Staff can view all issue messages" ON public.issue_messages FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'));
DROP POLICY IF EXISTS "Admins can insert messages to any issue" ON public.issue_messages;
CREATE POLICY "Staff can insert messages to any issue" ON public.issue_messages FOR INSERT TO authenticated
  WITH CHECK (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator'));

-- ── Moderators may only edit regular users' profiles ───────────────
DROP POLICY IF EXISTS "Admins and Moderators can update profiles" ON public.profiles;
CREATE POLICY "Admins and Moderators can update profiles" ON public.profiles FOR UPDATE TO authenticated
  USING (
    has_role(auth.uid(), 'admin')
    OR (has_role(auth.uid(), 'moderator') AND NOT has_role(id, 'admin') AND NOT has_role(id, 'moderator'))
  )
  WITH CHECK (
    has_role(auth.uid(), 'admin')
    OR (has_role(auth.uid(), 'moderator') AND NOT has_role(id, 'admin') AND NOT has_role(id, 'moderator'))
  );