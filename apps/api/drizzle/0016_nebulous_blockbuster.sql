CREATE TABLE "room_bookmarks" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "room_bookmarks" ADD CONSTRAINT "room_bookmarks_room_id_debate_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."debate_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_bookmarks" ADD CONSTRAINT "room_bookmarks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_room_bookmarks_room_user" ON "room_bookmarks" USING btree ("room_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_room_bookmarks_user" ON "room_bookmarks" USING btree ("user_id");