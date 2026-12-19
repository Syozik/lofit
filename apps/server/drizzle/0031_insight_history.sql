ALTER TABLE "insights" DROP CONSTRAINT "insights_user_symbol_unique";--> statement-breakpoint
CREATE INDEX "insights_user_requested_idx" ON "insights" USING btree ("user_id","requested_at");