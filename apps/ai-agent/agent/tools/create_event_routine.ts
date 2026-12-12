// Trigger module: the Admin makes event routines. Same steps as apps/backend/src/routine-triggers.ts POST.
import { routineTrigger } from "@repo/shared/routine-triggers";
import { MAX_ROUTINES, routine, validTimezone } from "@repo/shared/routines";
import { count, eq } from "drizzle-orm";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { adminOnly, adminUser } from "../lib/admin";
import { db, httpDb } from "../lib/db";

const tool = defineTool({
	description:
		"Create a routine that runs when an event happens in one of the user's connected apps (e.g. a new Gmail email), instead of on a clock. First call with only `app` (toolkit slug, e.g. gmail) to list its events and their config fields; then call again with name, instructions (what to do each run, written for yourself; the event's data is given to the run), timezone, slug and config. Confirm with the user first. Runs started by events can't use the computer, browser or helpers.",
	inputSchema: z.object({
		app: z.string().regex(/^[a-z0-9_-]{1,60}$/),
		slug: z
			.string()
			.regex(/^[A-Z0-9_]{3,120}$/)
			.optional(),
		config: z.record(z.string().max(60), z.unknown()).optional(),
		name: z.string().trim().min(1).max(60).optional(),
		instructions: z.string().trim().min(1).max(4000).optional(),
		timezone: z
			.string()
			.max(64)
			.refine(validTimezone, "IANA timezone")
			.optional(),
	}),
	label: {
		start: ({ app, slug }) =>
			slug ? `Create event routine ${slug}` : `List ${app ?? ""} events`,
	},
	async execute({ app, slug, config = {}, name, instructions, timezone }, ctx) {
		const userId = await adminUser(ctx.session.auth.current);
		if (!userId)
			return { error: "Only the Admin chat can create event routines." };
		const { Composio } = await import("@composio/core");
		const composio = new Composio();
		if (!slug) {
			const res = await composio.triggers.listTypes({
				toolkits: [app],
				limit: 100,
			});
			return {
				events: res.items.map((t) => ({
					slug: t.slug,
					name: t.name,
					config: t.config,
				})),
			};
		}
		if (!name || !instructions || !timezone)
			return { error: "Creating needs name, instructions and timezone." };
		if (JSON.stringify(config).length > 4000)
			return { error: "config is too big." };
		const [{ n }] = await db()
			.select({ n: count() })
			.from(routine)
			.where(eq(routine.userId, userId));
		if (n >= MAX_ROUTINES)
			return { error: `The user already has ${MAX_ROUTINES} routines.` };
		// Composio checks the config and the app connection; its message says what's wrong.
		const made = await composio.triggers
			.create(userId, slug, { triggerConfig: config })
			.catch((e: Error) => e);
		if (made instanceof Error) return { error: made.message.slice(0, 300) };
		const id = crypto.randomUUID();
		// Empty startAt: the scheduler never picks it, only events start it.
		// neon-http has no transaction(); batch() is one atomic request.
		const saved = await httpDb()
			.batch([
				httpDb().insert(routine).values({
					id,
					userId,
					name,
					instructions,
					timezone,
					startAt: "",
					repeat: "once",
				}),
				httpDb()
					.insert(routineTrigger)
					.values({ routineId: id, triggerId: made.triggerId }),
			])
			.then(
				() => true,
				() => false,
			);
		if (!saved)
			return {
				error: "A routine already watches this event with these settings.",
			};
		return { created: true, routineId: id, page: `/dashboard/routines/${id}` };
	},
});

export default adminOnly(tool);
