ALTER TABLE "user_routine" ADD COLUMN "trigger_slug" text;--> statement-breakpoint
ALTER TABLE "user_routine" ADD COLUMN "trigger_config" jsonb;--> statement-breakpoint
ALTER TABLE "user_routine" ADD COLUMN "trigger_id" text;--> statement-breakpoint
ALTER TABLE "user_routine" ADD CONSTRAINT "user_routine_trigger_id_unique" UNIQUE("trigger_id");