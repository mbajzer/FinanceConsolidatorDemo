CREATE TYPE "public"."fi_rate_type" AS ENUM('PCT_OF_INDEX', 'INDEX_PLUS_SPREAD', 'FIXED');--> statement-breakpoint
ALTER TABLE "asset_fixed_income" ADD COLUMN "rate_type" "fi_rate_type" NOT NULL;