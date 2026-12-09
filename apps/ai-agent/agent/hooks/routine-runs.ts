import { routineRun } from "@repo/shared/routines";
import { and, eq, isNull, sql } from "drizzle-orm";
import { calls } from "eve/events";
import { defineHook } from "eve/hooks";
import { db } from "../lib/db";
import { routineRunOf } from "../lib/routine";

const NOTES = ["routine_steps", "routine_auto_ok"];

export default defineHook({
	events: {
		async "turn.settled"(event, ctx) {
			const session = { id: ctx.session.id, auth: ctx.session.auth };
			const found = await routineRunOf(session).catch(() => null);
			if (!found) return;
			const data = event.data as {
				turnId?: string;
				outcome?: string;
				error?: { message?: string };
			};
			const failed = data.outcome !== "completed";
			const [ended] = await db()
				.update(routineRun)
				// Status read in the update, not from the cached run: request_approval may have set needs_you since.
				.set({
					status: failed
						? "failed"
						: sql`case when ${routineRun.status} = 'running' then 'ok' else ${routineRun.status} end`,
					...(failed
						? { error: data.error?.message ?? data.outcome ?? null }
						: {}),
					endedAt: new Date(),
				})
				.where(and(eq(routineRun.id, found.run.id), isNull(routineRun.endedAt)))
				.returning({ id: routineRun.id })
				.catch((e) => {
					console.error("routine run status not saved", e);
					return [];
				});
			if (!ended || failed) return;
			const saved = new Set(
				calls(ctx.view, { kind: "tool", turnId: data.turnId }).map(
					(c) => c.name,
				),
			);
			const missing = NOTES.filter((n) => !saved.has(n));
			if (missing.length)
				ctx.continue(
					`The routine run is finished. Now call ${missing.map((n) => `\`${n}\``).join(" and ")} to save your notes for the next run (short numbered lists; for routine_auto_ok write "None" if every action needed approval). Then reply only "Notes saved."`,
				);
		},
	},
});
