CREATE TABLE "user_routine_trigger" (
	"routine_id" text PRIMARY KEY NOT NULL,
	"trigger_id" text NOT NULL,
	CONSTRAINT "user_routine_trigger_trigger_id_unique" UNIQUE("trigger_id")
);
--> statement-breakpoint
ALTER TABLE "user_routine_trigger" ADD CONSTRAINT "user_routine_trigger_routine_id_user_routine_id_fk" FOREIGN KEY ("routine_id") REFERENCES "public"."user_routine"("id") ON DELETE cascade ON UPDATE no action;