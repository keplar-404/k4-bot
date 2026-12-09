import { zValidator } from "@hono/zod-validator";
import { chatPrefix } from "@repo/shared/files";
import { deletePrefix } from "@repo/shared/r2";
import { overLimit, overLimitInMemory } from "@repo/shared/rate-limit";
import {
	APPROVAL_TTL_MS,
	createRun,
	MAX_ROUTINES,
	nextRun,
	REPEATS,
	routine,
	routineApproval,
	routineRun,
	validStart,
	validTimezone,
} from "@repo/shared/routines";
import { agentEvent, appCache, chat } from "@repo/shared/schema";
import { and, count, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { type Env, requireUser, webUrl } from "./auth";
import { db } from "./db";
import { composio } from "./me";

const id = zValidator("param", z.object({ id: z.uuid() }), (r, c) => {
	if (!r.success) return c.json({ error: "Not found" }, 404);
});
const timing = {
	startAt: z.string().refine(validStart, "YYYY-MM-DDTHH:mm"),
	repeat: z.enum(REPEATS),
	timezone: z.string().max(64).refine(validTimezone, "IANA timezone"),
};
const fields = z.object({
	name: z.string().trim().min(1).max(60),
	instructions: z.string().trim().min(1).max(4000),
	...timing,
});
// An event routine: the Composio trigger type and its settings, instead of a time.
const event = z.object({
	name: fields.shape.name,
	instructions: fields.shape.instructions,
	timezone: timing.timezone,
	trigger: z.object({
		slug: z.string().regex(/^[A-Z0-9_]{3,120}$/),
		config: z
			.record(
				z.string().max(60),
				z.union([z.string().max(500), z.number(), z.boolean()]),
			)
			.default({}),
	}),
});
const SLUG = /^[a-z0-9_-]{1,60}$/;
const DAY = 86_400_000;
type TriggerType = {
	slug: string;
	name: string;
	description: string;
	fields: {
		name: string;
		title: string;
		type: "string" | "number" | "boolean";
		description: string;
		default?: string | number | boolean;
		required: boolean;
	}[];
};
// Same for every user: one Composio call per app per day (app_cache).
async function triggerTypes(app: string): Promise<TriggerType[]> {
	const key = `triggers:${app}`;
	const [hit] = await db.select().from(appCache).where(eq(appCache.key, key));
	if (hit && Date.now() - hit.updatedAt.getTime() <= DAY)
		return hit.data as TriggerType[];
	const { items } = await composio().triggers.listTypes({ toolkits: [app] });
	type Prop = {
		type?: string;
		title?: string;
		description?: string;
		default?: unknown;
		deprecated?: boolean;
	};
	const data: TriggerType[] = items.map((t) => {
		const config = (t.config ?? {}) as {
			properties?: Record<string, Prop>;
			required?: string[];
		};
		return {
			slug: t.slug,
			name: t.name,
			description: (t.description ?? "").split("\n")[0].slice(0, 300),
			fields: Object.entries(config.properties ?? {})
				.filter(
					([, p]) =>
						!p.deprecated &&
						(p.type === "string" ||
							p.type === "number" ||
							p.type === "integer" ||
							p.type === "boolean"),
				)
				.map(([name, p]) => ({
					name,
					title: p.title ?? name,
					type: (p.type === "integer" ? "number" : p.type) as
						| "string"
						| "number"
						| "boolean",
					description: (p.description ?? "").slice(0, 300),
					...(["string", "number", "boolean"].includes(typeof p.default)
						? { default: p.default as string | number | boolean }
						: {}),
					required: !!config.required?.includes(name),
				})),
		};
	});
	await db
		.insert(appCache)
		.values({ key, data, updatedAt: new Date() })
		.onConflictDoUpdate({
			target: appCache.key,
			set: { data, updatedAt: new Date() },
		});
	return data;
}
const eveUrl = process.env.EVE_URL ?? webUrl;
const mine = (userId: string, routineId: string) =>
	and(eq(routine.id, routineId), eq(routine.userId, userId));

export const routines = new Hono<Env>()
	.use(requireUser)
	.get("/", async (c) => {
		const userId = c.get("user").id;
		const rows = await db
			.select({
				id: routine.id,
				name: routine.name,
				enabled: routine.enabled,
				// Table-qualified on purpose: a bare "id" here would mean the subquery's own a.id.
				needs: sql<number>`(select count(*)::int from user_routine_approval a where a.routine_id = "user_routine"."id" and a.status = 'pending')`,
			})
			.from(routine)
			.where(eq(routine.userId, userId))
			.orderBy(desc(routine.createdAt));
		return c.json({ routines: rows }, 200);
	})
	// The trigger types an app offers, with their settings.
	.get(
		"/triggers",
		zValidator("query", z.object({ app: z.string().regex(SLUG) })),
		async (c) => {
			if (overLimitInMemory(`routine-triggers:${c.get("user").id}`, 30, 60_000))
				return c.json({ error: "Too many requests" }, 429);
			const types = await triggerTypes(c.req.valid("query").app).catch(
				() => null,
			);
			if (!types)
				return c.json({ error: "Could not load this app's events." }, 502);
			return c.json({ triggers: types }, 200);
		},
	)
	.post("/", zValidator("json", z.union([fields, event])), async (c) => {
		const userId = c.get("user").id;
		const body = c.req.valid("json");
		const [{ n }] = await db
			.select({ n: count() })
			.from(routine)
			.where(eq(routine.userId, userId));
		if (n >= MAX_ROUTINES)
			return c.json(
				{ error: `You can have up to ${MAX_ROUTINES} routines.` },
				409,
			);
		const id = crypto.randomUUID();
		if (!("trigger" in body)) {
			await db.insert(routine).values({
				id,
				userId,
				...body,
				nextRunAt: nextRun(body, new Date()),
			});
			return c.json({ id }, 201);
		}
		// Composio refuses when the app isn't connected: that message is the user's next step.
		const made = await composio()
			.triggers.create(userId, body.trigger.slug, {
				triggerConfig: body.trigger.config,
			})
			.catch((e: Error) => e);
		if (made instanceof Error)
			return c.json(
				{ error: `Could not watch this event: ${made.message}`.slice(0, 300) },
				400,
			);
		try {
			await db.insert(routine).values({
				id,
				userId,
				name: body.name,
				instructions: body.instructions,
				// No clock: nextRun("") is null, so the schedule never picks it.
				startAt: "",
				repeat: "once",
				timezone: body.timezone,
				triggerSlug: body.trigger.slug,
				triggerConfig: body.trigger.config,
				triggerId: made.triggerId,
			});
		} catch (e) {
			await composio()
				.triggers.delete(made.triggerId)
				.catch(() => {});
			throw e;
		}
		return c.json({ id }, 201);
	})
	.get("/:id", id, async (c) => {
		const userId = c.get("user").id;
		const rid = c.req.valid("param").id;
		const [r] = await db.select().from(routine).where(mine(userId, rid));
		if (!r) return c.json({ error: "Not found" }, 404);
		const [stats, runs, approvals] = await Promise.all([
			db
				.select({ status: routineRun.status, n: count() })
				.from(routineRun)
				.where(
					and(eq(routineRun.routineId, rid), eq(routineRun.userId, userId)),
				)
				.groupBy(routineRun.status),
			db
				.select({
					id: routineRun.id,
					chatId: routineRun.chatId,
					trigger: routineRun.trigger,
					status: routineRun.status,
					error: routineRun.error,
					startedAt: routineRun.startedAt,
					endedAt: routineRun.endedAt,
				})
				.from(routineRun)
				.where(
					and(eq(routineRun.routineId, rid), eq(routineRun.userId, userId)),
				)
				.orderBy(desc(routineRun.startedAt))
				.limit(50),
			db
				.select({
					id: routineApproval.id,
					runId: routineApproval.runId,
					chatId: routineApproval.chatId,
					title: routineApproval.title,
					summary: routineApproval.summary,
					preview: routineApproval.preview,
					kind: sql<
						"app" | "chat"
					>`case when ${routineApproval.action} is null then 'chat' else 'app' end`,
					createdAt: routineApproval.createdAt,
				})
				.from(routineApproval)
				.where(
					and(
						eq(routineApproval.routineId, rid),
						eq(routineApproval.userId, userId),
						eq(routineApproval.status, "pending"),
						gt(
							routineApproval.createdAt,
							new Date(Date.now() - APPROVAL_TTL_MS),
						),
					),
				)
				.orderBy(desc(routineApproval.createdAt)),
		]);
		const by = Object.fromEntries(stats.map((s) => [s.status, s.n]));
		return c.json(
			{
				routine: { ...r, userId: undefined },
				stats: {
					runs: stats.reduce((t, s) => t + s.n, 0),
					ok: by.ok ?? 0,
					failed: by.failed ?? 0,
					needsYou: approvals.length,
				},
				runs,
				approvals,
			},
			200,
		);
	})
	// Steps and the no-approval list are written only by the agent.
	.patch(
		"/:id",
		id,
		zValidator(
			"json",
			fields
				.extend({
					enabled: z.boolean(),
				})
				.partial(),
		),
		async (c) => {
			const userId = c.get("user").id;
			const rid = c.req.valid("param").id;
			const patch = c.req.valid("json");
			const [r] = await db.select().from(routine).where(mine(userId, rid));
			if (!r) return c.json({ error: "Not found" }, 404);
			if (r.triggerId) {
				// An event routine has no time to edit.
				delete patch.startAt;
				delete patch.repeat;
				if (patch.enabled !== undefined && patch.enabled !== r.enabled)
					await (patch.enabled
						? composio().triggers.enable(r.triggerId)
						: composio().triggers.disable(r.triggerId));
			}
			const next = { ...r, ...patch };
			const [row] = await db
				.update(routine)
				.set({
					...patch,
					nextRunAt: next.enabled ? nextRun(next, new Date()) : null,
				})
				.where(mine(userId, rid))
				.returning({ id: routine.id, nextRunAt: routine.nextRunAt });
			return c.json(row, 200);
		},
	)
	// Paused first, so the schedule can't start a run meanwhile.
	.delete("/:id", id, async (c) => {
		const userId = c.get("user").id;
		const rid = c.req.valid("param").id;
		const [r] = await db
			.update(routine)
			.set({ enabled: false, nextRunAt: null })
			.where(mine(userId, rid))
			.returning({ id: routine.id, triggerId: routine.triggerId });
		if (!r) return c.json({ error: "Not found" }, 404);
		if (r.triggerId)
			await composio()
				.triggers.delete(r.triggerId)
				.catch((e) => console.error("trigger not deleted", r.triggerId, e));
		const runs = await db
			.select({ chatId: routineRun.chatId, sessionId: routineRun.sessionId })
			.from(routineRun)
			.where(and(eq(routineRun.routineId, rid), eq(routineRun.userId, userId)));
		// Failures are logged, never block; five at a time to spare eve and R2.
		for (let i = 0; i < runs.length; i += 5)
			await Promise.all(
				runs.slice(i, i + 5).flatMap((run) => [
					run.sessionId
						? fetch(
								`${eveUrl}/eve/v1/session/${encodeURIComponent(run.sessionId)}/end`,
								{
									method: "POST",
									headers: {
										"content-type": "application/json",
										authorization: c.req.header("authorization") ?? "",
									},
									body: JSON.stringify({ reason: "Routine deleted by user" }),
									signal: AbortSignal.timeout(10_000),
								},
							).catch((e) =>
								console.error("end session failed", run.sessionId, e),
							)
						: undefined,
					deletePrefix(chatPrefix(userId, run.chatId)).catch((e) =>
						console.error("run files not deleted", run.chatId, e),
					),
				]),
			);
		const chatIds = runs.map((x) => x.chatId);
		const sessionIds = runs.flatMap((x) => (x.sessionId ? [x.sessionId] : []));
		await db.transaction(async (tx) => {
			if (sessionIds.length)
				await tx
					.delete(agentEvent)
					.where(
						and(
							inArray(agentEvent.sessionId, sessionIds),
							eq(agentEvent.userId, userId),
						),
					);
			if (chatIds.length)
				await tx
					.delete(chat)
					.where(and(inArray(chat.id, chatIds), eq(chat.userId, userId)));
			await tx
				.delete(routineApproval)
				.where(
					and(
						eq(routineApproval.routineId, rid),
						eq(routineApproval.userId, userId),
					),
				);
			await tx
				.delete(routineRun)
				.where(
					and(eq(routineRun.routineId, rid), eq(routineRun.userId, userId)),
				);
			await tx.delete(routine).where(mine(userId, rid));
		});
		return c.json({ ok: true, chatIds }, 200);
	})
	// The browser then starts the session and PATCHes its id.
	.post("/:id/runs", id, async (c) => {
		const userId = c.get("user").id;
		if (await overLimit(db, `routine-test:${userId}`, 10, 60 * 60_000))
			return c.json({ error: "Too many test runs. Try again later." }, 429);
		const [r] = await db
			.select()
			.from(routine)
			.where(mine(userId, c.req.valid("param").id));
		if (!r) return c.json({ error: "Not found" }, 404);
		return c.json(await createRun(db, r, "test"), 201);
	})
	.patch(
		"/runs/:id",
		id,
		zValidator("json", z.object({ sessionId: z.string().min(1).max(200) })),
		async (c) => {
			const userId = c.get("user").id;
			const { sessionId } = c.req.valid("json");
			// Only a run that has no session yet: a session id is set once.
			const [run] = await db
				.update(routineRun)
				.set({ sessionId })
				.where(
					and(
						eq(routineRun.id, c.req.valid("param").id),
						eq(routineRun.userId, userId),
						isNull(routineRun.sessionId),
					),
				)
				.returning({ chatId: routineRun.chatId });
			if (!run) return c.json({ error: "Not found" }, 404);
			await db
				.update(chat)
				.set({ eveSessionId: sessionId })
				.where(and(eq(chat.id, run.chatId), eq(chat.userId, userId)));
			return c.json({ ok: true }, 200);
		},
	)
	// Claimed in one update, so a double click acts once.
	.post(
		"/approvals/:id",
		id,
		zValidator("json", z.object({ decision: z.enum(["approve", "cancel"]) })),
		async (c) => {
			const userId = c.get("user").id;
			const { decision } = c.req.valid("json");
			const [a] = await db
				.update(routineApproval)
				.set({
					status: decision === "approve" ? "approved" : "cancelled",
					decidedAt: new Date(),
				})
				.where(
					and(
						eq(routineApproval.id, c.req.valid("param").id),
						eq(routineApproval.userId, userId),
						eq(routineApproval.status, "pending"),
						gt(
							routineApproval.createdAt,
							new Date(Date.now() - APPROVAL_TTL_MS),
						),
					),
				)
				.returning();
			if (!a)
				return c.json(
					{ error: "This draft was already handled or expired." },
					409,
				);
			// The run waited only on drafts: with none left, it counts as done.
			const settle = () =>
				db.execute(sql`
				update user_routine_run set status = 'ok'
				where id = ${a.runId} and user_id = ${userId} and status = 'needs_you'
				and not exists (select 1 from user_routine_approval where run_id = ${a.runId} and status = 'pending')`);
			if (decision === "cancel" || !a.action) {
				await settle();
				return c.json({ status: a.status, chatId: a.chatId }, 200);
			}
			const r = await composio()
				.tools.execute(a.action.tool, {
					userId,
					arguments: a.action.arguments,
					dangerouslySkipVersionCheck: true,
				})
				.catch((e: Error) => ({
					successful: false,
					error: e.message,
					data: null,
				}));
			const ok = r.successful === true;
			const result = ok
				? JSON.stringify(r.data ?? {}).slice(0, 2000)
				: String(r.error ?? "The action failed.").slice(0, 2000);
			await db
				.update(routineApproval)
				.set({ status: ok ? "done" : "failed", result })
				.where(eq(routineApproval.id, a.id));
			// Done only after the action worked; a failed action fails the run, so it shows.
			if (ok) await settle();
			else
				await db
					.update(routineRun)
					.set({
						status: "failed",
						error: `Approved action failed: ${result}`.slice(0, 500),
					})
					.where(
						and(eq(routineRun.id, a.runId), eq(routineRun.userId, userId)),
					);
			return c.json(
				{ status: ok ? "done" : "failed", result, chatId: a.chatId },
				ok ? 200 : 502,
			);
		},
	);
