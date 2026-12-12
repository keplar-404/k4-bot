import { zValidator } from "@hono/zod-validator";
import { AVATAR_REF } from "@repo/shared/avatar";
import { wipeChat } from "@repo/shared/chat-wipe";
import { agentGroup, groupMember } from "@repo/shared/groups";
import { MAX_MEMORY_CHARS, memoryFacts } from "@repo/shared/memory";
import { agentEvent, chat } from "@repo/shared/schema";
import { type AnyColumn, and, desc, eq, gt, or, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { type Env, requireUser, webUrl } from "./auth";
import { ownsAvatar } from "./avatars";
import { db } from "./db";

const chatId = zValidator("param", z.object({ id: z.uuid() }), (result, c) => {
	if (!result.success) return c.json({ error: "Not found" }, 404);
});

const instructions = z.string().trim().max(4000).optional();
const avatar = z.string().regex(AVATAR_REF).nullable().optional();

const eveUrl = process.env.EVE_URL ?? webUrl;

// Chained so Hono RPC infers route types.
// Approvals and questions still waiting for the user in a session.
export const attentionSql = (
	session: AnyColumn,
) => sql<number>`(select count(*)::int from agent_event o
	where o.session_id = ${session} and o.type = 'interaction.opened'
	and not exists (select 1 from agent_event s
		where s.session_id = o.session_id and s.type = 'interaction.settled'
		and s.data->>'interactionId' = o.data->>'interactionId'))`;

// The agent's last reply, trimmed: the sidebar's status line.
// ponytail: walks the session's events backwards via the PK; add a last_reply column if lists get slow.
export const statusSql = (session: AnyColumn) => sql<
	string | null
>`(select left(e.data->>'value', 80) from agent_event e
	where e.session_id = ${session} and e.type = 'content.completed' and e.data->>'kind' = 'text'
	order by e.line desc, e.index desc limit 1)`;

export const chats = new Hono<Env>()
	.use(requireUser)
	// Admin chat made on first visit; unique index blocks parallel inserts.
	.get("/", async (c) => {
		const userId = c.get("user").id;
		const list = () =>
			db
				.select({
					id: chat.id,
					title: chat.title,
					admin: chat.admin,
					avatar: chat.avatar,
					// Trimmed in SQL: the list carries a preview, not the whole text.
					blurb: sql<string | null>`left(${chat.instructions}, 80)`,
					updatedAt: chat.updatedAt,
					// Approvals and questions still waiting for the user in this chat's session.
					attention: attentionSql(chat.eveSessionId),
					status: statusSql(chat.eveSessionId),
				})
				.from(chat)
				.where(
					and(
						eq(chat.userId, userId),
						// Routine runs have their own history (routines.ts), not Recent.
						sql`not exists (select 1 from user_routine_run r where r.chat_id = ${chat.id})`,
					),
				)
				.orderBy(desc(chat.updatedAt));
		let rows = await list();
		if (!rows.some((r) => r.admin)) {
			await db
				.insert(chat)
				.values({
					id: crypto.randomUUID(),
					userId,
					title: "Admin",
					admin: true,
				})
				.onConflictDoNothing();
			rows = await list();
		}
		return c.json({ chats: rows }, 200);
	})
	.post(
		"/",
		zValidator(
			"json",
			z.object({
				title: z.string().trim().min(1).max(200),
				instructions,
				avatar,
			}),
		),
		async (c) => {
			const userId = c.get("user").id;
			if (!(await ownsAvatar(userId, c.req.valid("json").avatar ?? null)))
				return c.json({ error: "Unknown avatar" }, 400);
			const [row] = await db
				.insert(chat)
				.values({
					id: crypto.randomUUID(),
					userId,
					...c.req.valid("json"),
				})
				.returning({ id: chat.id });
			return c.json({ id: row.id }, 201);
		},
	)
	// `after`: only events newer than the browser cache (Neon bills egress).
	.get(
		"/:id",
		chatId,
		zValidator(
			"query",
			z.object({ after: z.coerce.number().int().min(-1).optional() }),
		),
		async (c) => {
			const [row] = await db
				.select()
				.from(chat)
				.where(
					and(
						eq(chat.id, c.req.valid("param").id),
						eq(chat.userId, c.get("user").id),
					),
				);
			if (!row) return c.json({ error: "Not found" }, 404);
			// Token deltas aren't saved; eve rebuilds state without them.
			const after = c.req.valid("query").after ?? -1;
			const rows = row.eveSessionId
				? await db
						.select({
							line: agentEvent.line,
							index: agentEvent.index,
							type: agentEvent.type,
							scope: agentEvent.scope,
							data: agentEvent.data,
							createdAt: agentEvent.createdAt,
						})
						.from(agentEvent)
						.where(
							and(
								eq(agentEvent.sessionId, row.eveSessionId),
								// Security: PATCH accepts any eveSessionId, so filter by owner.
								eq(agentEvent.userId, c.get("user").id),
								gt(agentEvent.line, after),
							),
						)
						.orderBy(agentEvent.line, agentEvent.index)
				: [];
			// Rows saved before `scope` existed can't rebuild the view: replay as before.
			const events = rows.every((e) => e.scope !== null)
				? rows.map((e, i) => ({
						type: e.type,
						scope: e.scope,
						data: e.data,
						meta: {
							position: { line: e.line, index: e.index },
							at: e.createdAt.toISOString(),
							// eve ends a line on an event without this flag.
							...(rows[i + 1]?.line === e.line ? { endOfLine: false } : {}),
						},
					}))
				: [];
			return c.json({ chat: row, events }, 200);
		},
	)
	.patch(
		"/:id",
		chatId,
		zValidator(
			"json",
			z
				.object({
					eveSessionId: z.string().min(1).max(200).optional(),
					title: z.string().trim().min(1).max(200).optional(),
					instructions,
					avatar,
					memory: z.string().max(MAX_MEMORY_CHARS).optional(),
					// The memory the editor started from: a save the agent made since wins.
					memoryWas: z.string().max(MAX_MEMORY_CHARS).optional(),
				})
				.refine((b) => Object.values(b).some((v) => v !== undefined))
				.refine(
					(b) => (b.memory === undefined) === (b.memoryWas === undefined),
				),
		),
		async (c) => {
			const { memory, memoryWas, ...rest } = c.req.valid("json");
			const id = c.req.valid("param").id;
			const userId = c.get("user").id;
			if (rest.avatar && !(await ownsAvatar(userId, rest.avatar)))
				return c.json({ error: "Unknown avatar" }, 400);
			const [row] = await db
				.update(chat)
				.set({
					...rest,
					...(memory === undefined
						? {}
						: { memory: memoryFacts(memory).join("\n") }),
				})
				.where(
					and(
						eq(chat.id, id),
						eq(chat.userId, userId),
						memoryWas === undefined ? undefined : eq(chat.memory, memoryWas),
					),
				)
				.returning({ id: chat.id });
			if (row) return c.json({ id: row.id }, 200);
			if (memoryWas !== undefined) {
				const [mine] = await db
					.select({ id: chat.id })
					.from(chat)
					.where(and(eq(chat.id, id), eq(chat.userId, userId)));
				if (mine)
					return c.json(
						{
							error:
								"The agent changed its memory meanwhile. Reopen and try again.",
						},
						409,
					);
			}
			return c.json({ error: "Not found" }, 404);
		},
	)
	.delete("/:id", chatId, async (c) => {
		const done = await wipe(c, false);
		if (done === "admin")
			return c.json({ error: "The Admin chat can't be deleted." }, 403);
		if (done === "not-found") return c.json({ error: "Not found" }, 404);
		return c.json({ ok: true }, 200);
	})
	.post("/:id/clear", chatId, async (c) => {
		if ((await wipe(c, true)) === "not-found")
			return c.json({ error: "Not found" }, 404);
		return c.json({ ok: true }, 200);
	});

const wipe = (c: Context<Env>, keep: boolean) =>
	wipeChat(db, c.get("user").id, c.req.param("id") ?? "", {
		keep,
		atomic: (writes) =>
			db.transaction(async (tx) => {
				for (const q of writes(tx)) await q;
				if (keep) return;
				// The chat may be a group or a group member: drop their group rows too.
				const id = c.req.param("id") ?? "";
				const userId = c.get("user").id;
				await tx
					.delete(groupMember)
					.where(
						and(
							eq(groupMember.userId, userId),
							or(eq(groupMember.groupId, id), eq(groupMember.chatId, id)),
						),
					);
				await tx
					.delete(agentGroup)
					.where(and(eq(agentGroup.id, id), eq(agentGroup.userId, userId)));
			}),
		end: async (sid) => {
			const res = await fetch(
				`${eveUrl}/eve/v1/session/${encodeURIComponent(sid)}/end`,
				{
					method: "POST",
					headers: {
						"content-type": "application/json",
						authorization: c.req.header("authorization") ?? "",
					},
					body: JSON.stringify({
						reason: keep ? "Cleared by user" : "Deleted by user",
					}),
					signal: AbortSignal.timeout(10_000),
				},
			);
			// 404/410: session already gone or expired; 409: already ending.
			if (!res.ok && ![404, 409, 410].includes(res.status))
				throw new Error(String(res.status));
		},
	});
