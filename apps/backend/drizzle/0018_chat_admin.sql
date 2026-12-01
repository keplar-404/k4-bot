ALTER TABLE "chat" ADD COLUMN "admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_one_admin_idx" ON "chat" USING btree ("user_id") WHERE "chat"."admin";