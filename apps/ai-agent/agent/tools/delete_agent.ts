// Chat agents plug-in: the Admin chat's agent deletes the user's chat agents (each a
// chat, with its conversation and files), the same as sidebar > edit > Delete. One
// approval lists every name. Never the Admin chat itself (chat-wipe.ts refuses it).
// Delete this file and nothing else breaks.
import { wipeChat } from "@repo/shared/chat-wipe";
import { overLimitInMemory } from "@repo/shared/rate-limit";
import { chat } from "@repo/shared/schema";
import { and, eq, inArray } from "drizzle-orm";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { adminOnly, adminUser } from "../lib/admin";
import { db, httpDb } from "../lib/db";

const MAX = 20;

const tool = defineTool({
	description: `Delete up to ${MAX} of the user's chat agents (each its chat, conversation and files), by the id and name list_agents returned. The user approves the whole list first. Only when the user asks to delete agents. The Admin chat can't be deleted.`,
	inputSchema: z.object({
		agents: z
			.array(
				z.object({
					id: z.uuid(),
					name: z.string().trim().min(1).max(200),
				}),
			)
			.min(1)
			.max(MAX),
	}),
	label: {
		start: ({ agents }) =>
			agents?.length === 1
				? `Delete agent ${agents[0]?.name ?? ""}`
				: `Delete ${agents?.length ?? ""} agents`,
	},
	approval: {
		request: always(),
		prompt: ({ input }) =>
			`Delete ${input.agents.length === 1 ? "this chat agent" : `these ${input.agents.length} chat agents`} and their whole conversations? This can't be undone: ${input.agents.map((a) => `"${a.name}"`).join(", ")}.`,
	},
	async execute({ agents }, ctx) {
		const userId = await adminUser(ctx.session.auth.current);
		if (!userId) return { error: "Only the Admin chat can delete agents." };
		// One count per agent, in memory (no Neon write), like create_agent.
		if (
			agents.some(() =>
				overLimitInMemory(`delete-agent:${userId}`, 50, 60 * 60_000),
			)
		)
			return { error: "Too many deleted agents this hour. Try again later." };
		const rows = await db()
			.select({ id: chat.id, title: chat.title })
			.from(chat)
			.where(
				and(
					eq(chat.userId, userId),
					eq(chat.admin, false),
					inArray(
						chat.id,
						agents.map((a) => a.id),
					),
				),
			);
		const deleted: { id: string; name: string }[] = [];
		const skipped: string[] = [];
		for (const a of agents) {
			const row = rows.find((r) => r.id === a.id);
			// The approved name must be this id's: the user never approves one name and
			// loses another chat.
			if (!row || row.title.toLowerCase() !== a.name.toLowerCase()) {
				skipped.push(a.name);
				continue;
			}
			await wipeChat(db(), userId, row.id, {
				keep: false,
				// neon-http has no transactions: a batch runs the writes as one (drizzle docs).
				atomic: (writes) => httpDb().batch(writes(httpDb())),
				// A tool can't end another session (eve/server only reads them); with its
				// chat and events gone it just stays idle, as when the backend's end fails.
				end: async () => {},
			});
			deleted.push({ id: row.id, name: row.title });
		}
		return {
			deleted,
			...(skipped.length
				? { notFound: skipped, hint: "Call list_agents for current ids." }
				: {}),
		};
	},
});

export default adminOnly(tool);
