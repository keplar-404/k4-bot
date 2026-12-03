// Per-agent memory: one note per chat, read and written only by that chat's sessions.
// Remove this file to turn it off; the global `profile` memory is untouched.
import {
	MAX_MEMORY_CHARS,
	memoryFacts,
	readChatMemory,
	replaceChatMemory,
} from "@repo/shared/memory";
import { defineMemory, defineMemoryProvider } from "eve/memory";
import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { appUserId, db } from "../lib/db";
import { modeOf } from "../lib/mode";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Auth = Parameters<typeof appUserId>[0] & {
	attributes: Record<string, unknown>;
};
// The chat id comes from the verified session (channels/eve.ts), never model input.
function ownerOf(ctx: { session: { auth: { current: Auth | null } } }) {
	const auth = ctx.session.auth.current;
	const userId = appUserId(auth);
	const chatId = auth?.attributes.chat;
	return userId && typeof chatId === "string" && UUID.test(chatId)
		? { userId, chatId }
		: null;
}

const chatMemory = defineMemoryProvider({
	recall: {
		async "turn.started"(ctx) {
			const me = ownerOf(ctx);
			if (!me) return null;
			const facts = memoryFacts(
				await readChatMemory(db(), me.userId, me.chatId),
			);
			return {
				messages: [
					{
						id: "chat",
						content: facts.length
							? `Your own notes as this chat's agent:\n${facts.map((f) => `- ${f}`).join("\n")}`
							: "You have no notes of your own as this chat's agent yet.",
					},
				],
			};
		},
	},
	async tools(ctx) {
		const me = ownerOf(ctx);
		// Helpers (subagents) read the notes but never write them.
		if (!me || ctx.session.parent || modeOf(ctx.session) === "plan")
			return null;
		return {
			update: defineTool({
				description:
					"Replace your whole note with new text, one fact per line: what you learned doing your job in this chat (decisions, how the user wants this work done, where things are). Facts about the user in general go in profile memory instead. Send every fact still true plus the new ones. The user must approve each call.",
				inputSchema: z.object({ content: z.string().max(MAX_MEMORY_CHARS) }),
				approval: always(),
				async execute({ content }) {
					const saved = await replaceChatMemory(
						db(),
						me.userId,
						me.chatId,
						content,
					);
					return saved === null ? { error: "No such chat." } : { saved };
				},
			}),
		};
	},
});

export default defineMemory({
	description: "This chat agent's own notes, private to it.",
	provider: chatMemory,
	// Routine runs and other sessions without a chat id get no slot.
	scope: (ctx) => {
		const me = ownerOf(ctx);
		return me ? [me.userId, me.chatId] : null;
	},
});
