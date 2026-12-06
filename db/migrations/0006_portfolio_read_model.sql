CREATE TABLE "portfolio_accounts" (
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"label" text NOT NULL,
	"institution" text NOT NULL,
	"holder_type" "holder_type" NOT NULL,
	"as_of_date" date NOT NULL,
	"gross_value" numeric(20, 2) NOT NULL,
	"lag_days" integer NOT NULL,
	CONSTRAINT "portfolio_accounts_user_id_account_id_pk" PRIMARY KEY("user_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "portfolio_allocations" (
	"user_id" uuid NOT NULL,
	"dimension" "allocation_dim" NOT NULL,
	"bucket_code" text NOT NULL,
	"bucket_name" text NOT NULL,
	"gross_value" numeric(20, 2) NOT NULL,
	"net_value" numeric(20, 2) NOT NULL,
	"weight_pct_gross" numeric(7, 4) NOT NULL,
	"weight_pct_net" numeric(7, 4) NOT NULL,
	"assets_count" integer NOT NULL,
	"sort_order" integer NOT NULL,
	CONSTRAINT "portfolio_allocations_user_id_dimension_bucket_code_pk" PRIMARY KEY("user_id","dimension","bucket_code")
);
--> statement-breakpoint
CREATE TABLE "portfolio_pending" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"asset_label" text NOT NULL,
	"gross_value" numeric(20, 2) NOT NULL,
	"kind" text NOT NULL,
	"dimension" "allocation_dim",
	"suggestion" text,
	"confidence" text,
	"source" text
);
--> statement-breakpoint
CREATE TABLE "portfolio_positions" (
	"user_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"name" text NOT NULL,
	"ticker" text,
	"asset_type" "asset_type" NOT NULL,
	"accounts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"holder_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"quantity" numeric(28, 10),
	"cost_basis" numeric(20, 2),
	"gross_value" numeric(20, 2) NOT NULL,
	"net_value" numeric(20, 2) NOT NULL,
	"weight_pct" numeric(7, 4) NOT NULL,
	"issuer" text,
	"indexer" "fi_indexer",
	"rate_type" "fi_rate_type",
	"rate" numeric(10, 4),
	"maturity_date" date,
	"tax_exempt" boolean,
	"liquidity_days" integer,
	"asset_class_code" text,
	"asset_class_name" text,
	"strategy_code" text,
	"strategy_name" text,
	"geography_code" text,
	"geography_name" text,
	"liquidity_code" text,
	"liquidity_name" text,
	"currency_code" text,
	"currency_name" text,
	CONSTRAINT "portfolio_positions_user_id_asset_id_pk" PRIMARY KEY("user_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "portfolio_summary" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"as_of_date" date NOT NULL,
	"total_gross" numeric(20, 2) NOT NULL,
	"total_net" numeric(20, 2) NOT NULL,
	"cash" numeric(20, 2) NOT NULL,
	"positions_count" integer NOT NULL,
	"accounts_count" integer NOT NULL,
	"pending_count" integer NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "portfolio_accounts" ADD CONSTRAINT "portfolio_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_accounts" ADD CONSTRAINT "portfolio_accounts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_allocations" ADD CONSTRAINT "portfolio_allocations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_pending" ADD CONSTRAINT "portfolio_pending_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_pending" ADD CONSTRAINT "portfolio_pending_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_positions" ADD CONSTRAINT "portfolio_positions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_positions" ADD CONSTRAINT "portfolio_positions_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_summary" ADD CONSTRAINT "portfolio_summary_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "portfolio_pending_user_idx" ON "portfolio_pending" USING btree ("user_id");