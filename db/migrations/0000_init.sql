CREATE TYPE "public"."allocation_dim" AS ENUM('ASSET_CLASS', 'STRATEGY', 'GEOGRAPHY', 'LIQUIDITY', 'CURRENCY');--> statement-breakpoint
CREATE TYPE "public"."asset_type" AS ENUM('STOCK', 'FII', 'ETF', 'BDR', 'TREASURY', 'FIXED_INCOME', 'FUND', 'PENSION', 'CRYPTO', 'CASH', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."fi_indexer" AS ENUM('CDI', 'SELIC', 'IPCA', 'IGPM', 'PRE');--> statement-breakpoint
CREATE TYPE "public"."holder_type" AS ENUM('PF', 'PJ');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('PENDING', 'PARSED', 'NEEDS_REVIEW', 'COMMITTED', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."institution_kind" AS ENUM('BROKER', 'BANK', 'EXCHANGE', 'INSURER');--> statement-breakpoint
CREATE TYPE "public"."position_source" AS ENUM('REPORTED', 'COMPUTED');--> statement-breakpoint
CREATE TYPE "public"."statement_kind" AS ENUM('POSITION', 'TRANSACTIONS', 'MIXED');--> statement-breakpoint
CREATE TYPE "public"."transaction_type" AS ENUM('BUY', 'SELL', 'DIVIDEND', 'JCP', 'INCOME', 'AMORTIZATION', 'MATURITY', 'TRANSFER_IN', 'TRANSFER_OUT', 'FEE', 'TAX', 'SPLIT', 'BONUS');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"institution_id" uuid NOT NULL,
	"holder_type" "holder_type" DEFAULT 'PF' NOT NULL,
	"label" text NOT NULL,
	"account_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_user_id_institution_id_account_ref_unique" UNIQUE NULLS NOT DISTINCT("user_id","institution_id","account_ref")
);
--> statement-breakpoint
CREATE TABLE "allocation_buckets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"dimension" "allocation_dim" NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"parent_id" uuid,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "allocation_buckets_user_id_dimension_code_unique" UNIQUE NULLS NOT DISTINCT("user_id","dimension","code"),
	CONSTRAINT "allocation_buckets_id_dimension_uq" UNIQUE("id","dimension")
);
--> statement-breakpoint
CREATE TABLE "asset_classifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_id" uuid NOT NULL,
	"bucket_id" uuid NOT NULL,
	"dimension" "allocation_dim" NOT NULL,
	"user_id" uuid,
	CONSTRAINT "asset_classifications_asset_id_dimension_user_id_unique" UNIQUE NULLS NOT DISTINCT("asset_id","dimension","user_id")
);
--> statement-breakpoint
CREATE TABLE "asset_fixed_income" (
	"asset_id" uuid PRIMARY KEY NOT NULL,
	"issuer" text NOT NULL,
	"indexer" "fi_indexer" NOT NULL,
	"rate" numeric(10, 4) NOT NULL,
	"issue_date" date,
	"maturity_date" date,
	"grace_date" date,
	"tax_exempt" boolean DEFAULT false NOT NULL,
	"fgc_covered" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset_prices" (
	"asset_id" uuid NOT NULL,
	"price_date" date NOT NULL,
	"price" numeric(24, 10) NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "asset_prices_asset_id_price_date_source_pk" PRIMARY KEY("asset_id","price_date","source")
);
--> statement-breakpoint
CREATE TABLE "assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_type" "asset_type" NOT NULL,
	"ticker" text,
	"isin" varchar(12),
	"cnpj" varchar(14),
	"name" text NOT NULL,
	"currency" char(3) DEFAULT 'BRL' NOT NULL,
	"liquidity_days" integer,
	"risk_level" smallint,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assets_risk_level_ck" CHECK ("assets"."risk_level" between 1 and 5),
	CONSTRAINT "assets_liquidity_days_ck" CHECK ("assets"."liquidity_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "fx_rates" (
	"base" char(3) NOT NULL,
	"quote" char(3) NOT NULL,
	"rate_date" date NOT NULL,
	"rate" numeric(18, 8) NOT NULL,
	CONSTRAINT "fx_rates_base_quote_rate_date_pk" PRIMARY KEY("base","quote","rate_date")
);
--> statement-breakpoint
CREATE TABLE "goal_target_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"goal_id" uuid NOT NULL,
	"dimension" "allocation_dim" NOT NULL,
	"bucket_id" uuid NOT NULL,
	"target_pct" numeric(7, 4) NOT NULL,
	"min_pct" numeric(7, 4),
	"max_pct" numeric(7, 4),
	CONSTRAINT "goal_target_allocations_goal_id_bucket_id_unique" UNIQUE("goal_id","bucket_id"),
	CONSTRAINT "gta_target_ck" CHECK ("goal_target_allocations"."target_pct" between 0 and 100),
	CONSTRAINT "gta_min_ck" CHECK ("goal_target_allocations"."min_pct" is null or ("goal_target_allocations"."min_pct" >= 0 and "goal_target_allocations"."min_pct" <= "goal_target_allocations"."target_pct")),
	CONSTRAINT "gta_max_ck" CHECK ("goal_target_allocations"."max_pct" is null or ("goal_target_allocations"."max_pct" <= 100 and "goal_target_allocations"."max_pct" >= "goal_target_allocations"."target_pct"))
);
--> statement-breakpoint
CREATE TABLE "goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"target_amount" numeric(20, 2),
	"target_date" date,
	"risk_profile" text,
	"min_liquidity_amount" numeric(20, 2),
	"liquidity_horizon_days" integer DEFAULT 1 NOT NULL,
	"rebalance_band_pct" numeric(7, 4) DEFAULT '5' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goals_band_ck" CHECK ("goals"."rebalance_band_pct" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "institutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"cnpj" varchar(14),
	"kind" "institution_kind" NOT NULL,
	"parser_key" text,
	CONSTRAINT "institutions_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "positions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"as_of_date" date NOT NULL,
	"source" "position_source" NOT NULL,
	"import_id" uuid,
	"quantity" numeric(28, 10) NOT NULL,
	"avg_cost" numeric(24, 10),
	"cost_basis" numeric(20, 2),
	"market_price" numeric(24, 10),
	"gross_value" numeric(20, 2) NOT NULL,
	"tax_estimate" numeric(20, 2) DEFAULT '0' NOT NULL,
	"net_value" numeric(20, 2) NOT NULL,
	"currency" char(3) DEFAULT 'BRL' NOT NULL,
	CONSTRAINT "positions_account_id_asset_id_as_of_date_source_unique" UNIQUE("account_id","asset_id","as_of_date","source")
);
--> statement-breakpoint
CREATE TABLE "statement_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid,
	"file_name" text NOT NULL,
	"file_sha256" char(64) NOT NULL,
	"storage_path" text,
	"parser_key" text,
	"parser_version" text,
	"statement_kind" "statement_kind",
	"reference_date" date,
	"status" "import_status" DEFAULT 'PENDING' NOT NULL,
	"raw_extraction" jsonb,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "statement_imports_user_id_file_sha256_unique" UNIQUE("user_id","file_sha256")
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"asset_id" uuid,
	"import_id" uuid,
	"type" "transaction_type" NOT NULL,
	"trade_date" date NOT NULL,
	"settlement_date" date,
	"quantity" numeric(28, 10),
	"unit_price" numeric(24, 10),
	"gross_amount" numeric(20, 2) NOT NULL,
	"fees" numeric(20, 2) DEFAULT '0' NOT NULL,
	"taxes" numeric(20, 2) DEFAULT '0' NOT NULL,
	"net_amount" numeric(20, 2) NOT NULL,
	"currency" char(3) DEFAULT 'BRL' NOT NULL,
	"fx_rate" numeric(18, 8),
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transactions_account_id_dedupe_key_unique" UNIQUE("account_id","dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"base_currency" char(3) DEFAULT 'BRL' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_institution_id_institutions_id_fk" FOREIGN KEY ("institution_id") REFERENCES "public"."institutions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocation_buckets" ADD CONSTRAINT "allocation_buckets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocation_buckets" ADD CONSTRAINT "allocation_buckets_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."allocation_buckets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_classifications" ADD CONSTRAINT "asset_classifications_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_classifications" ADD CONSTRAINT "asset_classifications_bucket_id_allocation_buckets_id_fk" FOREIGN KEY ("bucket_id") REFERENCES "public"."allocation_buckets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_classifications" ADD CONSTRAINT "asset_classifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_classifications" ADD CONSTRAINT "asset_classifications_bucket_dim_fk" FOREIGN KEY ("bucket_id","dimension") REFERENCES "public"."allocation_buckets"("id","dimension") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_fixed_income" ADD CONSTRAINT "asset_fixed_income_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_prices" ADD CONSTRAINT "asset_prices_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_target_allocations" ADD CONSTRAINT "goal_target_allocations_goal_id_goals_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."goals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_target_allocations" ADD CONSTRAINT "goal_target_allocations_bucket_id_allocation_buckets_id_fk" FOREIGN KEY ("bucket_id") REFERENCES "public"."allocation_buckets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_target_allocations" ADD CONSTRAINT "gta_bucket_dim_fk" FOREIGN KEY ("bucket_id","dimension") REFERENCES "public"."allocation_buckets"("id","dimension") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "positions" ADD CONSTRAINT "positions_import_id_statement_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."statement_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement_imports" ADD CONSTRAINT "statement_imports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement_imports" ADD CONSTRAINT "statement_imports_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_import_id_statement_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."statement_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_ticker_uq" ON "assets" USING btree ("ticker") WHERE "assets"."ticker" is not null and "assets"."asset_type" <> 'FIXED_INCOME';--> statement-breakpoint
CREATE UNIQUE INDEX "assets_isin_uq" ON "assets" USING btree ("isin") WHERE "assets"."isin" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "assets_fund_cnpj_uq" ON "assets" USING btree ("cnpj") WHERE "assets"."cnpj" is not null and "assets"."asset_type" in ('FUND','PENSION');--> statement-breakpoint
CREATE UNIQUE INDEX "goals_one_active_per_user_uq" ON "goals" USING btree ("user_id") WHERE "goals"."is_active";--> statement-breakpoint
CREATE INDEX "positions_user_date_idx" ON "positions" USING btree ("user_id","as_of_date");--> statement-breakpoint
CREATE INDEX "transactions_user_asset_date_idx" ON "transactions" USING btree ("user_id","asset_id","trade_date");