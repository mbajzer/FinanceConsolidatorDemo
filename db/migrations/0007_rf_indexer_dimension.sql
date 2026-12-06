ALTER TYPE "public"."allocation_dim" ADD VALUE 'RF_INDEXER' BEFORE 'GEOGRAPHY';--> statement-breakpoint
ALTER TABLE "portfolio_positions" ADD COLUMN "rf_indexer_code" text;--> statement-breakpoint
ALTER TABLE "portfolio_positions" ADD COLUMN "rf_indexer_name" text;