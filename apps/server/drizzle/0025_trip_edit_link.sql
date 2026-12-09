ALTER TABLE "trip_expenses" ADD COLUMN "added_by" uuid;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "edit_token" text;--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_added_by_trip_members_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."trip_members"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_edit_token_unique" UNIQUE("edit_token");