-- Ajustes apontados pelos advisors do Supabase.

-- handle_new_user só deve rodar via trigger, nunca pela API (/rest/v1/rpc).
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- Índices cobrindo as FKs (advisor "unindexed_foreign_keys").
CREATE INDEX IF NOT EXISTS accounts_institution_idx ON public.accounts (institution_id);
CREATE INDEX IF NOT EXISTS allocation_buckets_parent_idx ON public.allocation_buckets (parent_id);
CREATE INDEX IF NOT EXISTS asset_classifications_bucket_dim_idx ON public.asset_classifications (bucket_id, dimension);
CREATE INDEX IF NOT EXISTS asset_classifications_user_idx ON public.asset_classifications (user_id);
CREATE INDEX IF NOT EXISTS goal_targets_bucket_dim_idx ON public.goal_target_allocations (bucket_id, dimension);
CREATE INDEX IF NOT EXISTS portfolio_accounts_account_idx ON public.portfolio_accounts (account_id);
CREATE INDEX IF NOT EXISTS portfolio_pending_asset_idx ON public.portfolio_pending (asset_id);
CREATE INDEX IF NOT EXISTS portfolio_positions_asset_idx ON public.portfolio_positions (asset_id);
CREATE INDEX IF NOT EXISTS positions_import_idx ON public.positions (import_id);
CREATE INDEX IF NOT EXISTS statement_imports_account_idx ON public.statement_imports (account_id);
CREATE INDEX IF NOT EXISTS transactions_asset_idx ON public.transactions (asset_id);
CREATE INDEX IF NOT EXISTS transactions_import_idx ON public.transactions (import_id);
