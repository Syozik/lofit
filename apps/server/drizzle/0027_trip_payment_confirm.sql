ALTER TABLE "trip_payments" ADD COLUMN "confirmed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_payments" ADD COLUMN "added_by" uuid;--> statement-breakpoint
ALTER TABLE "trip_payments" ADD CONSTRAINT "trip_payments_added_by_trip_members_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."trip_members"("id") ON DELETE no action ON UPDATE no action;