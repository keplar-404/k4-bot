CREATE TABLE "user_group" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_group_member" (
	"group_id" text NOT NULL,
	"chat_id" text NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "user_group_member_group_id_chat_id_pk" PRIMARY KEY("group_id","chat_id")
);
--> statement-breakpoint
CREATE INDEX "user_group_user_idx" ON "user_group" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_group_member_chat_idx" ON "user_group_member" USING btree ("chat_id");