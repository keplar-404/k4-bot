import { overLimitInMemory } from "@repo/shared/rate-limit";
import { chat } from "@repo/shared/schema";
import { and, eq } from "drizzle-orm";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { adminOnly, adminUser } from "../lib/admin";
import { db } from "../lib/db";

const tool = defineTool({
	description:
		"Rename one of the user's chat agents and/or replace its instructions, by the id list_agents returned (this Admin chat's own id is in no list: the user edits it in the sidebar). `instructions` replaces them all; an empty string clears them. Only when the user asks.",
	inputSchema: z
		.object({
			id: z.uuid(),
			name: z.string().trim().min(1).max(200).optional(),
			instructions: z.string().trim().max(4000).optional(),
		})
		.refine((v) => v.name !== undefined || v.instructions !== undefined, {
			message: "Give a new name, new instructions, or both.",
		}),
	label: { start: ({ name }) => `Edit agent${name ? ` ${name}` : ""}` },
	async execute({ id, name, instructions }, ctx) {
		const userId = await adminUser(ctx.session.auth.current);
		if (!userId) return { error: "Only the Admin chat can edit agents." };
		if (overLimitInMemory(`edit-agent:${userId}`, 30, 60 * 60_000))
			return { error: "Too many edits this hour. Try again later." };
		const [row] = await db()
			.update(chat)
			.set({
				...(name !== undefined ? { title: name } : {}),
				...(instructions !== undefined
					? { instructions: instructions || null }
					: {}),
			})
			// Only this user's own chats.
			.where(and(eq(chat.id, id), eq(chat.userId, userId)))
			.returning({
				id: chat.id,
				name: chat.title,
				instructions: chat.instructions,
			});
		if (!row) return { error: "No such agent. Call list_agents for ids." };
		return { edited: true, ...row };
	},
});

export default adminOnly(tool);
