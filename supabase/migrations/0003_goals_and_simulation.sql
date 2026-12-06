-- Objetivos editáveis pelo frontend + entrada da Edge Function `simular`.
-- Aplicar DEPOIS de db/migrations/0009 (portfolio_holdings, portfolio_allocations.scope).

-- ─── Read model por carteira: leitura só do próprio usuário ───
ALTER TABLE public.portfolio_holdings ENABLE ROW LEVEL SECURITY;
CREATE POLICY portfolio_holdings_own ON public.portfolio_holdings FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
CREATE INDEX IF NOT EXISTS portfolio_holdings_asset_idx ON public.portfolio_holdings (asset_id);

-- ─── save_goal: grava o objetivo de UMA carteira de uma vez (transação única) ───
-- O frontend não consegue gravar alvo por alvo: a regra Σ = 100% é verificada no commit e
-- linhas avulsas seriam recusadas. Mesmas regras do CLI (DrizzleGoalRepository.saveGoal):
-- desativa o objetivo anterior (fica como histórico) e cria o novo com os alvos.
-- SECURITY INVOKER: roda com as permissões/RLS de quem chama.
CREATE OR REPLACE FUNCTION public.save_goal(
  p_holder_type public.holder_type,
  p_name text,
  p_band_pct numeric,
  p_min_order_amount numeric,
  p_allow_loss_sales boolean,
  p_locked_asset_types text[],
  p_locked_name_patterns text[],
  p_targets jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_user uuid := auth.uid();
  v_goal uuid;
  v_target jsonb;
  v_dim public.allocation_dim;
  v_code text;
  v_bucket uuid;
  v_sum numeric;
  v_bad text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado' USING ERRCODE = '28000';
  END IF;
  IF p_targets IS NULL OR jsonb_typeof(p_targets) <> 'array' OR jsonb_array_length(p_targets) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos um alvo' USING ERRCODE = '22023';
  END IF;
  IF p_min_order_amount IS NULL OR p_min_order_amount < 0 THEN
    RAISE EXCEPTION 'Ordem mínima inválida' USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(t, ', ') INTO v_bad
  FROM unnest(coalesce(p_locked_asset_types, '{}')) AS t
  WHERE t NOT IN (SELECT unnest(enum_range(NULL::public.asset_type))::text);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'Tipo(s) de ativo inválido(s) nas travas: %', v_bad USING ERRCODE = '22023';
  END IF;

  UPDATE public.goals SET is_active = false
  WHERE user_id = v_user AND holder_type = p_holder_type AND is_active;

  INSERT INTO public.goals (user_id, holder_type, name, rebalance_band_pct, min_order_amount, constraints)
  VALUES (
    v_user, p_holder_type, coalesce(nullif(trim(p_name), ''), 'Objetivo ' || p_holder_type),
    p_band_pct, p_min_order_amount,
    jsonb_build_object(
      'lockedAssetTypes', to_jsonb(coalesce(p_locked_asset_types, '{}')),
      'lockedNamePatterns', to_jsonb(coalesce(p_locked_name_patterns, '{}')),
      'allowLossSales', coalesce(p_allow_loss_sales, false)
    )
  )
  RETURNING id INTO v_goal;

  FOR v_target IN SELECT * FROM jsonb_array_elements(p_targets) LOOP
    BEGIN
      v_dim := (v_target ->> 'dimension')::public.allocation_dim;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Dimensão inválida: %', v_target ->> 'dimension' USING ERRCODE = '22023';
    END;
    v_code := upper(v_target ->> 'bucket_code');
    -- Bucket do usuário com o mesmo código tem prioridade sobre o do sistema.
    SELECT id INTO v_bucket FROM public.allocation_buckets
    WHERE dimension = v_dim AND upper(code) = v_code AND (user_id IS NULL OR user_id = v_user)
    ORDER BY (user_id IS NOT NULL) DESC LIMIT 1;
    IF v_bucket IS NULL THEN
      RAISE EXCEPTION 'Bucket "%" não existe em %', v_code, v_dim USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.goal_target_allocations (goal_id, dimension, bucket_id, target_pct, min_pct, max_pct)
    VALUES (
      v_goal, v_dim, v_bucket,
      (v_target ->> 'target_pct')::numeric,
      nullif(v_target ->> 'min_pct', '')::numeric,
      nullif(v_target ->> 'max_pct', '')::numeric
    );
  END LOOP;

  -- Mensagem clara já aqui (o constraint trigger também valida no commit).
  FOR v_dim IN SELECT DISTINCT dimension FROM public.goal_target_allocations WHERE goal_id = v_goal LOOP
    SELECT sum(target_pct) INTO v_sum FROM public.goal_target_allocations WHERE goal_id = v_goal AND dimension = v_dim;
    IF abs(v_sum - 100) > 0.01 THEN
      RAISE EXCEPTION 'Alvos de % somam % (esperado 100)', v_dim, v_sum USING ERRCODE = '23514';
    END IF;
  END LOOP;

  RETURN v_goal;
END;
$$;

-- ─── get_simulation_input: tudo o que a Edge Function precisa, numa chamada ───
-- Posições da carteira (read model) + objetivo ativo + alvos com os buckets.
-- Numéricos como texto: o motor usa decimal exato (evita float no JSON).
CREATE OR REPLACE FUNCTION public.get_simulation_input(p_holder_type public.holder_type)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH g AS (
    SELECT * FROM public.goals
    WHERE user_id = auth.uid() AND holder_type = p_holder_type AND is_active
  )
  SELECT jsonb_build_object(
    'holdings', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'asset_id', h.asset_id, 'holder_type', h.holder_type, 'as_of_date', h.as_of_date,
        'name', h.name, 'ticker', h.ticker, 'asset_type', h.asset_type,
        'quantity', h.quantity::text, 'cost_basis', h.cost_basis::text,
        'gross_value', h.gross_value::text, 'net_value', h.net_value::text,
        'liquidity_days', h.liquidity_days, 'issue_date', h.issue_date, 'maturity_date', h.maturity_date,
        'tax_exempt', h.tax_exempt, 'buckets', h.buckets))
      FROM public.portfolio_holdings h
      WHERE h.user_id = auth.uid() AND h.holder_type = p_holder_type), '[]'::jsonb),
    'goal', (
      SELECT jsonb_build_object(
        'id', g.id, 'name', g.name, 'rebalance_band_pct', g.rebalance_band_pct::text,
        'min_order_amount', g.min_order_amount::text, 'constraints', g.constraints)
      FROM g),
    'targets', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'dimension', t.dimension, 'bucket_id', b.id, 'bucket_code', b.code, 'bucket_name', b.name,
        'target_pct', t.target_pct::text, 'min_pct', t.min_pct::text, 'max_pct', t.max_pct::text))
      FROM public.goal_target_allocations t
      JOIN g ON g.id = t.goal_id
      JOIN public.allocation_buckets b ON b.id = t.bucket_id), '[]'::jsonb)
  );
$$;

-- Só usuários autenticados chamam (nunca anon).
REVOKE EXECUTE ON FUNCTION public.save_goal(public.holder_type, text, numeric, numeric, boolean, text[], text[], jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_goal(public.holder_type, text, numeric, numeric, boolean, text[], text[], jsonb) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.get_simulation_input(public.holder_type) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_simulation_input(public.holder_type) TO authenticated;
