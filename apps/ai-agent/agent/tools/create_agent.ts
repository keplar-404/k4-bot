// Chat agents plug-in: the Admin chat's agent makes a new chat agent, the same as
// sidebar > New chat (a chat row with a name and instructions). The web adds it to the
// sidebar when this call finishes (components/chat/chat.tsx). Only in the Admin chat
// (lib/admin.ts). Delete this file and nothing else breaks.
import { overLimitInMemory } from "@repo/shared/rate-limit";
import { chat } from "@repo/shared/schema";
import { and, eq, sql } from "drizzle-orm";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { adminOnly, adminUser } from "../lib/admin";
import { db } from "../lib/db";

const tool = defineTool({
	description:
		"Create a new chat agent for the user: a new chat in the sidebar with its own name and instructions (how it should work). The user can then open it, or ask it from any chat by typing @ and its name. Only when the user asks for a new agent.",
	inputSchema: z.object({
		name: z.string().trim().min(1).max(200),
		instructions: z.string().trim().max(4000).optional(),
	}),
	label: { start: ({ name }) => `Create agent ${name ?? ""}` },
	async execute({ name, instructions }, ctx) {
		// Checked again here: the tool's list can be older than this call.
		const userId = await adminUser(ctx.session.auth.current);
		if (!userId) return { error: "Only the Admin chat can create agents." };
		// No Neon write per call: a model loop stops here.
		if (overLimitInMemory(`create-agent:${userId}`, 10, 60 * 60_000))
			return { error: "Too many new agents this hour. Try again later." };
		// One agent per name: a repeated call (models sometimes send one twice) makes no
		// duplicate, and delete_agent's name check stays exact. One indexed read.
		// shortcut: check then insert; two calls in the same instant could both pass.
		const [same] = await db()
			.select({ id: chat.id, title: chat.title })
			.from(chat)
			.where(
				and(
					eq(chat.userId, userId),
					sql`lower(${chat.title}) = lower(${name})`,
				),
			)
			.limit(1);
		if (same)
			return {
				error: `An agent named "${same.title}" already exists (id ${same.id}). Don't create it again; use edit_agent to change it, or pick another name.`,
			};
		const [row] = await db()
			.insert(chat)
			.values({
				id: crypto.randomUUID(),
				userId,
				title: name,
				...(instructions ? { instructions } : {}),
			})
			.returning({ id: chat.id, title: chat.title });
		return { created: true, id: row.id, name: row.title };
	},
});

export default adminOnly(tool);
