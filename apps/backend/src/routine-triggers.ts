// Module: routines started by a Composio trigger (events arrive in apps/ai-agent/agent/channels/routine-events.ts).
import { zValidator } from "@hono/zod-validator";
import { overLimitInMemory } from "@repo/shared/rate-limit";
import { routineTrigger } from "@repo/shared/routine-triggers";
import { MAX_ROUTINES, routine } from "@repo/shared/routines";
import { count, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { type Env, requireUser } from "./auth";
import { db } from "./db";
import { cached, composio, DAY, store } from "./me";
import { fields } from "./routines";

type Types = { slug: string; name: string; config: unknown }[];

// Called before a routine is deleted; its row goes with the routine (cascade).
export async function dropRoutineTrigger(routineId: string) {
	const [t] = await db
		.select()
		.from(routineTrigger)
		.where(eq(routineTrigger.routineId, routineId));
	if (t)
		await composio()
			.triggers.delete(t.triggerId)
			.catch((e) => console.error("trigger not deleted", t.triggerId, e));
}

export const routineTriggers = new Hono<Env>()
	.use(requireUser)
	// One Composio call per app per day, shared by all users (app_cache).
	.get(
		"/types",
		zValidator(
			"query",
			z.object({ app: z.string().regex(/^[a-z0-9_-]{1,60}$/) }),
		),
		async (c) => {
			if (overLimitInMemory(`trigger-types:${c.get("user").id}`, 30, 60_000))
				return c.json({ error: "Too many requests" }, 429);
			const { app } = c.req.valid("query");
			const hit = await cached<Types>(`triggers:${app}`);
			if (hit && Date.now() - hit.updatedAt.getTime() <= DAY)
				return c.json({ types: hit.data }, 200);
			const res = await composio()
				.triggers.listTypes({ toolkits: [app], limit: 100 })
				.catch(() => null);
			if (!res)
				return c.json({ error: "Could not load this app's events." }, 502);
			const types: Types = res.items.map((t) => ({
				slug: t.slug,
				name: t.name,
				config: t.config ?? {},
			}));
			await store(`triggers:${app}`, types);
			return c.json({ types }, 200);
		},
	)
	.post(
		"/",
		zValidator(
			"json",
			fields.omit({ startAt: true, repeat: true }).extend({
				slug: z.string().regex(/^[A-Z0-9_]{3,120}$/),
				config: z
					.record(z.string().max(60), z.unknown())
					.refine((v) => JSON.stringify(v).length <= 4000),
			}),
		),
		async (c) => {
			const userId = c.get("user").id;
			const { slug, config, ...r } = c.req.valid("json");
			const [{ n }] = await db
				.select({ n: count() })
				.from(routine)
				.where(eq(routine.userId, userId));
			if (n >= MAX_ROUTINES)
				return c.json(
					{ error: `You can have up to ${MAX_ROUTINES} routines.` },
					409,
				);
			// Composio checks the settings and the connection; its message is the user's next step.
			const made = await composio()
				.triggers.create(userId, slug, { triggerConfig: config })
				.catch((e: Error) => e);
			if (made instanceof Error)
				return c.json({ error: made.message.slice(0, 300) }, 400);
			const id = crypto.randomUUID();
			// An empty startAt never matches the clock: only events start it.
			const saved = await db
				.transaction(async (tx) => {
					await tx
						.insert(routine)
						.values({ id, userId, ...r, startAt: "", repeat: "once" });
					await tx
						.insert(routineTrigger)
						.values({ routineId: id, triggerId: made.triggerId });
				})
				.then(
					() => true,
					() => false,
				);
			if (!saved)
				return c.json(
					{
						error: "A routine already watches this event with these settings.",
					},
					409,
				);
			return c.json({ id }, 201);
		},
	);
