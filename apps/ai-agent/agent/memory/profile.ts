import {
	MAX_MEMORY_CHARS,
	memoryFacts,
	readMemory,
	replaceMemory,
} from "@repo/shared/memory";
import { defineMemory, defineMemoryProvider } from "eve/memory";
import { byPrincipal } from "eve/memory/scope";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { appUserId, db } from "../lib/db";
import { modeOf } from "../lib/mode";

type Auth = Parameters<typeof appUserId>[0];
const userOf = (ctx: { session: { auth: { current: Auth } } }) =>
	appUserId(ctx.session.auth.current);

const profileMemory = defineMemoryProvider({
	recall: {
		async "turn.started"(ctx) {
			const userId = userOf(ctx);
			if (!userId) return null;
			const facts = memoryFacts(await readMemory(db(), userId));
			return {
				messages: [
					{
						id: "profile",
						content: facts.length
							? `What you remember about the user:\n${facts.map((f) => `- ${f}`).join("\n")}`
							: "You have nothing saved about the user yet.",
					},
				],
			};
		},
	},
	async tools(ctx) {
		const userId = userOf(ctx);
		if (!userId || modeOf(ctx.session) === "plan") return null;
		return {
			// Rewrites all memory, so every call needs user approval.
			update: defineTool({
				description:
					"Replace the whole memory note with new text, one fact per line. Use it to correct, merge or remove facts. The user must approve each call.",
				inputSchema: z.object({ content: z.string().max(MAX_MEMORY_CHARS) }),
				approval: always(),
				async execute({ content }) {
					return { saved: await replaceMemory(db(), userId, content) };
				},
			}),
		};
	},
});

export default defineMemory({
	description: "Remember stable facts and preferences about the user.",
	provider: profileMemory,
	scope: byPrincipal,
});
