CREATE TABLE "insights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"symbol" text NOT NULL,
	"name" text NOT NULL,
	"range" text NOT NULL,
	"from_day" date NOT NULL,
	"to_day" date NOT NULL,
	"move_pct" double precision NOT NULL,
	"currency" text NOT NULL,
	"status" text NOT NULL,
	"summary" text,
	"outlook" text,
	"confidence" text,
	"drivers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "insights_user_symbol_unique" UNIQUE("user_id","symbol")
);
--> statement-breakpoint
ALTER TABLE "holdings" ADD COLUMN "previous_close" bigint;--> statement-breakpoint
ALTER TABLE "insights" ADD CONSTRAINT "insights_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;