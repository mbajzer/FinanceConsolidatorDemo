ALTER TABLE "accounts" DROP CONSTRAINT "accounts_user_id_institution_id_account_ref_unique";--> statement-breakpoint
ALTER TABLE "asset_fixed_income" ALTER COLUMN "issuer" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_fixed_income" ALTER COLUMN "indexer" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_fixed_income" ALTER COLUMN "rate_type" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_fixed_income" ALTER COLUMN "rate" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_fixed_income" ALTER COLUMN "tax_exempt" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "asset_fixed_income" ALTER COLUMN "tax_exempt" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "identity_key" text NOT NULL;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "pricing_method" text;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "curve_gross_value" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "curve_net_value" numeric(20, 2);--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_institution_id_holder_type_account_ref_unique" UNIQUE NULLS NOT DISTINCT("user_id","institution_id","holder_type","account_ref");--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_identity_key_unique" UNIQUE("identity_key");