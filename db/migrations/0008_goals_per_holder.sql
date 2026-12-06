DROP INDEX "goals_one_active_per_user_uq";--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "holder_type" "holder_type" DEFAULT 'PF' NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "min_order_amount" numeric(20, 2) DEFAULT '1000' NOT NULL;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "constraints" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "goals_one_active_per_holder_uq" ON "goals" USING btree ("user_id","holder_type") WHERE "goals"."is_active";