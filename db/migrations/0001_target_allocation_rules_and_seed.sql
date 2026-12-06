-- Regras de Target Allocation, visão de posições atuais e taxonomia padrão do sistema.

-- ─── Invariante: Σ target_pct = 100 por (goal_id, dimension) ───
-- Constraint trigger DEFERRABLE INITIALLY DEFERRED: validado no COMMIT, o que permite
-- substituir todos os alvos de uma dimensão dentro da mesma transação.
CREATE OR REPLACE FUNCTION check_goal_target_sum() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_goal uuid := COALESCE(NEW.goal_id, OLD.goal_id);
  v_dim  allocation_dim := COALESCE(NEW.dimension, OLD.dimension);
  v_rows integer;
  v_sum  numeric;
BEGIN
  SELECT count(*), COALESCE(sum(target_pct), 0) INTO v_rows, v_sum
  FROM goal_target_allocations
  WHERE goal_id = v_goal AND dimension = v_dim;

  -- Dimensão sem nenhuma linha = sem alvo configurado (válido).
  IF v_rows > 0 AND abs(v_sum - 100) > 0.01 THEN
    RAISE EXCEPTION 'Target allocation de % no objetivo % soma % (esperado 100)', v_dim, v_goal, v_sum
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER goal_target_sum_100
AFTER INSERT OR UPDATE OR DELETE ON goal_target_allocations
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_goal_target_sum();
--> statement-breakpoint

-- ─── Foto atual: última data por (conta, ativo); REPORTED prevalece sobre COMPUTED na mesma data ───
CREATE VIEW v_current_positions AS
SELECT DISTINCT ON (p.account_id, p.asset_id) p.*
FROM positions p
ORDER BY p.account_id, p.asset_id, p.as_of_date DESC, (p.source = 'REPORTED') DESC;
--> statement-breakpoint

-- ─── Taxonomia padrão (user_id NULL); cada usuário pode criar os seus buckets ───
INSERT INTO allocation_buckets (user_id, dimension, code, name, sort_order) VALUES
  (NULL, 'ASSET_CLASS', 'TESOURO',          'Tesouro Direto',                    10),
  (NULL, 'ASSET_CLASS', 'RF_BANCARIA',      'CDB / LCI / LCA',                   20),
  (NULL, 'ASSET_CLASS', 'CREDITO_PRIVADO',  'Crédito Privado (Debêntures/CRI/CRA)', 30),
  (NULL, 'ASSET_CLASS', 'FUNDOS_RF',        'Fundos de Renda Fixa',              40),
  (NULL, 'ASSET_CLASS', 'MULTIMERCADO',     'Multimercados',                     50),
  (NULL, 'ASSET_CLASS', 'ACOES_BR',         'Ações Brasil',                      60),
  (NULL, 'ASSET_CLASS', 'FII',              'Fundos Imobiliários',               70),
  (NULL, 'ASSET_CLASS', 'ETF_INTERNACIONAL','ETFs / Ativos Internacionais',      80),
  (NULL, 'ASSET_CLASS', 'PREVIDENCIA',      'Previdência Privada',               90),
  (NULL, 'ASSET_CLASS', 'CRIPTO',           'Criptoativos',                     100),
  (NULL, 'ASSET_CLASS', 'ALTERNATIVOS',     'Alternativos (Ouro etc.)',         110),
  (NULL, 'ASSET_CLASS', 'CAIXA',            'Caixa / Saldo em conta',           120),

  (NULL, 'STRATEGY',    'LIQUIDEZ',         'Liquidez / Reserva',                10),
  (NULL, 'STRATEGY',    'RENDA_PASSIVA',    'Renda Passiva',                     20),
  (NULL, 'STRATEGY',    'CRESCIMENTO',      'Crescimento',                       30),
  (NULL, 'STRATEGY',    'PROTECAO',         'Proteção (Inflação / Hedge)',       40),

  (NULL, 'GEOGRAPHY',   'LOCAL',            'Brasil',                            10),
  (NULL, 'GEOGRAPHY',   'GLOBAL',           'Global',                            20),

  (NULL, 'CURRENCY',    'BRL',              'Real',                              10),
  (NULL, 'CURRENCY',    'USD',              'Dólar',                             20),

  (NULL, 'LIQUIDITY',   'D0_D1',            'Imediata (D+0/D+1)',                10),
  (NULL, 'LIQUIDITY',   'D2_D30',           'Curta (até 30 dias)',               20),
  (NULL, 'LIQUIDITY',   'D31_D365',         'Média (até 1 ano)',                 30),
  (NULL, 'LIQUIDITY',   'ACIMA_365',        'Longa / no vencimento',             40);
