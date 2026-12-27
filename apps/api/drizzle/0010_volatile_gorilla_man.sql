ALTER TABLE "round_submissions" ADD COLUMN "hidden_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "round_submissions" ADD COLUMN "hidden_by_id" text;--> statement-breakpoint
ALTER TABLE "round_submissions" ADD COLUMN "hidden_reason" varchar(1000);--> statement-breakpoint
ALTER TABLE "round_submissions" ADD CONSTRAINT "round_submissions_hidden_by_id_users_id_fk" FOREIGN KEY ("hidden_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;