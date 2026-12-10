// Module: routines started by a Composio trigger. To remove it, see docs/docs/features/routines-scheduling.md.
import { pgTable, text } from "drizzle-orm/pg-core";
import { routine } from "./routines";

export const routineTrigger = pgTable("user_routine_trigger", {
	routineId: text("routine_id")
		.primaryKey()
		.references(() => routine.id, { onDelete: "cascade" }),
	// Composio upserts: one trigger, one routine.
	triggerId: text("trigger_id").notNull().unique(),
});
