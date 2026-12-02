CREATE OR REPLACE FUNCTION public.ai_pool_track_key_usage(p_key_id uuid, p_patch jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_status text := p_patch->>'p_status';
  v_ok boolean;
BEGIN
  IF p_patch ? 'p_ok' THEN
    v_ok := (p_patch->>'p_ok')::boolean;
  END IF;
  UPDATE public.ai_api_keys SET
    usage_count = usage_count + (CASE WHEN coalesce(v_ok, false) THEN 1 ELSE 0 END),
    error_count = error_count + (CASE WHEN coalesce(v_ok, false) THEN 0 ELSE 1 END),
    status = CASE WHEN coalesce(v_ok, false) THEN 'active' ELSE coalesce(v_status, status) END,
    last_error = CASE WHEN coalesce(v_ok, false) THEN NULL ELSE coalesce(p_patch->>'p_error', last_error) END,
    last_used_at = now(),
    updated_at = now()
  WHERE id = p_key_id;
END;
$function$;