// Group chats of agents. Plug-in module: mounted with one line in index.ts.
// A group is a normal chat (same id) plus members; /clear works on it like any chat.
import { zValidator } from "@hono/zod-validator";
import { wipeChat } from "@repo/shared/chat-wipe";
import { agentGroup, groupMember, MAX_GROUPS } from "@repo/shared/groups";
import { newGroup } from "@repo/shared/groups-input";
import { chat } from "@repo/shared/schema";
import { and, count, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { type Env, requireUser, webUrl } from "./auth";
import { attentionSql, statusSql } from "./chats";
import { db } from "./db";

const eveUrl = process.env.EVE_URL ?? webUrl;
const groupId = zValidator("param", z.object({ id: z.uuid() }), (r, c) => {
	if (!r.success) return c.json({ error: "Not found" }, 404);
});

// The user's own agents among `ids`: not the Admin (always in), a group or a routine run.
const ownAgents = (userId: string, ids: string[]) =>
	db
		.select({ id: chat.id, title: chat.title })
		.from(chat)
		.where(
			and(
				eq(chat.userId, userId),
				eq(chat.admin, false),
				inArray(chat.id, ids),
				notInArray(
					chat.id,
					db
						.select({ id: agentGroup.id })
						.from(agentGroup)
						.where(eq(agentGroup.userId, userId)),
				),
				sql`not exists (select 1 from user_routine_run r where r.chat_id = ${chat.id})`,
			),
		);

// Members are told apart by name (AS_MEMBER), so two with one name would share a helper.
const sameName = (agents: { title: string }[]) =>
	agents.find((a, i) => agents.findIndex((b) => b.title === a.title) !== i)
		?.title;

const mine = (userId: string, id: string) =>
	and(eq(agentGroup.id, id), eq(agentGroup.userId, userId));

export const groups = new Hono<Env>()
	.use(requireUser)
	// With member ids, so the edit dialog needs no extra request.
	.get("/", async (c) => {
		const userId = c.get("user").id;
		const [rows, members] = await Promise.all([
			db
				.select({
					id: agentGroup.id,
					name: chat.title,
					updatedAt: chat.updatedAt,
					attention: attentionSql(chat.eveSessionId),
					status: statusSql(chat.eveSessionId),
				})
				.from(agentGroup)
				.innerJoin(chat, eq(chat.id, agentGroup.id))
				.where(eq(agentGroup.userId, userId))
				.orderBy(desc(agentGroup.createdAt)),
			db
				.select({
					groupId: groupMember.groupId,
					chatId: groupMember.chatId,
					title: chat.title,
				})
				.from(groupMember)
				// Own chats only: a member title never leaks across users.
				.innerJoin(
					chat,
					and(eq(chat.id, groupMember.chatId), eq(chat.userId, userId)),
				)
				.where(eq(groupMember.userId, userId)),
		]);
		return c.json(
			{
				groups: rows.map((g) => {
					const inGroup = members.filter((m) => m.groupId === g.id);
					return {
						...g,
						members: inGroup.map((m) => m.chatId),
						// No reply yet: the line under the name lists who is in it.
						status:
							g.status ?? (inGroup.map((m) => m.title).join(", ") || null),
					};
				}),
			},
			200,
		);
	})
	.post("/", zValidator("json", newGroup), async (c) => {
		const userId = c.get("user").id;
		const { name, members } = c.req.valid("json");
		const [[{ n }], agents] = await Promise.all([
			db
				.select({ n: count() })
				.from(agentGroup)
				.where(eq(agentGroup.userId, userId)),
			ownAgents(userId, members),
		]);
		if (n >= MAX_GROUPS)
			return c.json({ error: `You can have up to ${MAX_GROUPS} groups.` }, 409);
		if (!agents.length)
			return c.json({ error: "Pick at least one of your agents." }, 400);
		const dup = sameName(agents);
		if (dup)
			return c.json(
				{ error: `Two agents are named "${dup}". Rename one first.` },
				400,
			);
		const id = crypto.randomUUID();
		await db.transaction(async (tx) => {
			await tx.insert(chat).values({ id, userId, title: name });
			await tx.insert(agentGroup).values({ id, userId });
			await tx
				.insert(groupMember)
				.values(agents.map((a) => ({ groupId: id, chatId: a.id, userId })));
		});
		return c.json({ id }, 201);
	})
	// Rename and set the members (add or remove). The Admin picks it up within a minute.
	.put("/:id", groupId, zValidator("json", newGroup), async (c) => {
		const userId = c.get("user").id;
		const id = c.req.valid("param").id;
		const { name, members } = c.req.valid("json");
		const [[group], agents] = await Promise.all([
			db.select({ id: agentGroup.id }).from(agentGroup).where(mine(userId, id)),
			ownAgents(userId, members),
		]);
		if (!group) return c.json({ error: "Not found" }, 404);
		if (!agents.length)
			return c.json({ error: "Pick at least one of your agents." }, 400);
		const dup = sameName(agents);
		if (dup)
			return c.json(
				{ error: `Two agents are named "${dup}". Rename one first.` },
				400,
			);
		await db.transaction(async (tx) => {
			await tx
				.update(chat)
				.set({ title: name })
				.where(and(eq(chat.id, id), eq(chat.userId, userId)));
			await tx.delete(groupMember).where(eq(groupMember.groupId, id));
			await tx
				.insert(groupMember)
				.values(agents.map((a) => ({ groupId: id, chatId: a.id, userId })));
		});
		return c.json({ ok: true }, 200);
	})
	// Same as deleting the chat (session, helpers, events, files), plus the group rows.
	.delete("/:id", groupId, async (c) => {
		const userId = c.get("user").id;
		const id = c.req.valid("param").id;
		const [group] = await db
			.select({ id: agentGroup.id })
			.from(agentGroup)
			.where(mine(userId, id));
		if (!group) return c.json({ error: "Not found" }, 404);
		const done = await wipeChat(db, userId, id, {
			keep: false,
			atomic: (writes) =>
				db.transaction(async (tx) => {
					for (const q of writes(tx)) await q;
					await tx.delete(groupMember).where(eq(groupMember.groupId, id));
					await tx.delete(agentGroup).where(mine(userId, id));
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
						body: JSON.stringify({ reason: "Group deleted by user" }),
						signal: AbortSignal.timeout(10_000),
					},
				);
				// 404/410: already gone; 409: already ending.
				if (!res.ok && ![404, 409, 410].includes(res.status))
					throw new Error(String(res.status));
			},
		});
		if (done === "not-found") {
			// The chat is gone already (deleted from Recent): drop the leftover rows.
			await db.transaction(async (tx) => {
				await tx.delete(groupMember).where(eq(groupMember.groupId, id));
				await tx.delete(agentGroup).where(mine(userId, id));
			});
		}
		return c.json({ ok: true }, 200);
	});
