import { chat } from "@repo/shared/schema";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { adminOnly, adminUser } from "../lib/admin";
import { db } from "../lib/db";

const MAX = 100;

const tool = defineTool({
	description:
		"List the user's chat agents, newest first, or search them by `query` (matches the name or the instructions). Returns each one's id, name and instructions. Use it before deleting, to get the ids, and whenever the user asks what agents they have.",
	inputSchema: z.object({ query: z.string().trim().max(200).optional() }),
	label: {
		start: ({ query }) =>
			query ? `Search agents for ${query}` : "List agents",
	},
	async execute({ query }, ctx) {
		const userId = await adminUser(ctx.session.auth.current);
		if (!userId) return { error: "Only the Admin chat can manage agents." };
		// Escape ILIKE wildcards so the query matches as plain text.
		const like = query ? `%${query.replace(/[\\%_]/g, "\\$&")}%` : undefined;
		const rows = await db()
			.select({
				id: chat.id,
				name: chat.title,
				instructions: chat.instructions,
				updatedAt: chat.updatedAt,
			})
			.from(chat)
			.where(
				and(
					eq(chat.userId, userId),
					eq(chat.admin, false),
					// Routine runs have their own history (routines.ts).
					sql`not exists (select 1 from user_routine_run r where r.chat_id = ${chat.id})`,
					like
						? or(ilike(chat.title, like), ilike(chat.instructions, like))
						: undefined,
				),
			)
			.orderBy(desc(chat.updatedAt))
			.limit(MAX + 1);
		return {
			agents: rows.slice(0, MAX).map((r) => ({
				id: r.id,
				name: r.name,
				instructions: r.instructions?.slice(0, 300) ?? "",
				updatedAt: r.updatedAt.toISOString(),
			})),
			...(rows.length > MAX ? { more: "Over 100: search to narrow it." } : {}),
		};
	},
});

export default adminOnly(tool);
