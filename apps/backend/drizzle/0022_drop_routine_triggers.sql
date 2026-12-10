ALTER TABLE "user_routine" DROP CONSTRAINT "user_routine_trigger_id_unique";--> statement-breakpoint
ALTER TABLE "user_routine" DROP COLUMN "trigger_slug";--> statement-breakpoint
ALTER TABLE "user_routine" DROP COLUMN "trigger_config";--> statement-breakpoint
ALTER TABLE "user_routine" DROP COLUMN "trigger_id";