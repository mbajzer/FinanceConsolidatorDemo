CREATE TABLE "portfolio_holdings" (
	"user_id" uuid NOT NULL,
	"holder_type" "holder_type" NOT NULL,
	"asset_id" uuid NOT NULL,
	"as_of_date" date NOT NULL,
	"name" text NOT NULL,
	"ticker" text,
	"asset_type" "asset_type" NOT NULL,
	"currency" char(3) DEFAULT 'BRL' NOT NULL,
	"quantity" numeric(28, 10),
	"cost_basis" numeric(20, 2),
	"gross_value" numeric(20, 2) NOT NULL,
	"net_value" numeric(20, 2) NOT NULL,
	"liquidity_days" integer,
	"issue_date" date,
	"maturity_date" date,
	"tax_exempt" boolean,
	"buckets" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "portfolio_holdings_user_id_holder_type_asset_id_pk" PRIMARY KEY("user_id","holder_type","asset_id")
);
--> statement-breakpoint
ALTER TABLE "portfolio_allocations" ADD COLUMN "scope" text DEFAULT 'TOTAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "portfolio_allocations" DROP CONSTRAINT "portfolio_allocations_user_id_dimension_bucket_code_pk";--> statement-breakpoint
ALTER TABLE "portfolio_allocations" ADD CONSTRAINT "portfolio_allocations_user_id_scope_dimension_bucket_code_pk" PRIMARY KEY("user_id","scope","dimension","bucket_code");--> statement-breakpoint
ALTER TABLE "portfolio_holdings" ADD CONSTRAINT "portfolio_holdings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_holdings" ADD CONSTRAINT "portfolio_holdings_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_allocations" ADD CONSTRAINT "portfolio_allocations_scope_ck" CHECK ("portfolio_allocations"."scope" in ('TOTAL', 'PF', 'PJ'));