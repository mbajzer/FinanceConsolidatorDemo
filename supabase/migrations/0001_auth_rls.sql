-- Camada específica do Supabase (não roda no PGlite local): vínculo com Supabase Auth,
-- Row Level Security e journal do Drizzle. Aplicar DEPOIS das migrations de db/migrations.

-- ─── Usuário = auth.users ───
ALTER TABLE public.users ALTER COLUMN id DROP DEFAULT;
ALTER TABLE public.users
  ADD CONSTRAINT users_id_auth_users_fk FOREIGN KEY (id) REFERENCES auth.users (id) ON DELETE CASCADE;

-- Perfil criado automaticamente no cadastro (nome dos metadados ou parte do e-mail).
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.users (id, name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data ->> 'name', split_part(NEW.email, '@', 1)))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

ALTER FUNCTION public.check_goal_target_sum() SET search_path = public;

-- ─── View respeita o RLS de quem consulta ───
ALTER VIEW public.v_current_positions SET (security_invoker = true);

-- ─── RLS: tudo fechado por padrão ───
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_fixed_income ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allocation_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_classifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_target_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statement_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fx_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_summary ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_pending ENABLE ROW LEVEL SECURITY;

-- Dados do próprio usuário (leitura). Escrita da carteira é feita pelo backend (conexão direta).
CREATE POLICY users_own ON public.users FOR SELECT TO authenticated USING (id = (SELECT auth.uid()));
CREATE POLICY users_update_own ON public.users FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid())) WITH CHECK (id = (SELECT auth.uid()));
CREATE POLICY accounts_own ON public.accounts FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY imports_own ON public.statement_imports FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY transactions_own ON public.transactions FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY positions_own ON public.positions FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY portfolio_summary_own ON public.portfolio_summary FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY portfolio_accounts_own ON public.portfolio_accounts FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY portfolio_positions_own ON public.portfolio_positions FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY portfolio_allocations_own ON public.portfolio_allocations FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY portfolio_pending_own ON public.portfolio_pending FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- Objetivos e alvos: o frontend da fase 2 cria/edita (CRUD do próprio usuário).
CREATE POLICY goals_own ON public.goals FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY goal_targets_own ON public.goal_target_allocations FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.goals g WHERE g.id = goal_id AND g.user_id = (SELECT auth.uid())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.goals g WHERE g.id = goal_id AND g.user_id = (SELECT auth.uid())));

-- Taxonomia: buckets do sistema (user_id nulo) + os do usuário.
CREATE POLICY buckets_visible ON public.allocation_buckets FOR SELECT TO authenticated
  USING (user_id IS NULL OR user_id = (SELECT auth.uid()));
CREATE POLICY classifications_visible ON public.asset_classifications FOR SELECT TO authenticated
  USING (user_id IS NULL OR user_id = (SELECT auth.uid()));

-- Catálogos compartilhados (não contêm dados do usuário): leitura para autenticados.
CREATE POLICY institutions_read ON public.institutions FOR SELECT TO authenticated USING (true);
CREATE POLICY assets_read ON public.assets FOR SELECT TO authenticated USING (true);
CREATE POLICY asset_fixed_income_read ON public.asset_fixed_income FOR SELECT TO authenticated USING (true);
CREATE POLICY asset_prices_read ON public.asset_prices FOR SELECT TO authenticated USING (true);
CREATE POLICY fx_rates_read ON public.fx_rates FOR SELECT TO authenticated USING (true);

-- Índices para as políticas e FKs mais usadas.
CREATE INDEX IF NOT EXISTS accounts_user_idx ON public.accounts (user_id);
CREATE INDEX IF NOT EXISTS statement_imports_user_idx ON public.statement_imports (user_id);
CREATE INDEX IF NOT EXISTS goals_user_idx ON public.goals (user_id);
CREATE INDEX IF NOT EXISTS goal_targets_goal_idx ON public.goal_target_allocations (goal_id);
CREATE INDEX IF NOT EXISTS positions_account_idx ON public.positions (account_id);
CREATE INDEX IF NOT EXISTS positions_asset_idx ON public.positions (asset_id);
CREATE INDEX IF NOT EXISTS transactions_account_idx ON public.transactions (account_id);
CREATE INDEX IF NOT EXISTS asset_classifications_bucket_idx ON public.asset_classifications (bucket_id);

-- ─── Journal do Drizzle: as migrations de db/migrations já foram aplicadas ───
CREATE SCHEMA IF NOT EXISTS drizzle;
CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint);
INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES
('67f63a6a2bd2b2b2e8cc8d9a63ba5b4f5d95609c4354ec6e12fd8ba3ef962bee', 1791897020568),
('fb14b66db9591ada76c498a2b87b4fa5125136c99d31a38ab0dd97476f11dc85', 1791897023275),
('e577a2522714c4eb154ac804f1ff260645c54049ebbd9789e339a96f0c0543eb', 1791897657775),
('818c9fb1c347fb269c49765db8de0e60491d4889ef5edd4a73216e58c537c579', 1791900847592),
('bec4b1a6beb68a3db8705ef13e50fcb370f86eb43d203d4aafd07cae66ee867b', 1791900850899),
('585372724e9e0859896feece99424be97269b24f0f7dd8f3f000744f7f2d35a9', 1791901048964),
('da78e6e6e5f7fe99c62a36e351cdc6ae17890a524f947bafa29435bdc88ec36b', 1791905389878);
