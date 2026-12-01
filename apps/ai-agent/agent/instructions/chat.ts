// The chat's own agent: the name and instructions the user gave it (sidebar > New chat,
// or the chat's edit dialog). channels/eve.ts puts the chat id in the turn's auth; the
// row is read only if it is this user's. One primary-key read per turn, memoized.
import { chat } from "@repo/shared/schema";
import { and, eq } from "drizzle-orm";
import { defineDynamic, defineInstructions } from "eve/instructions";
import { rememberAdmin } from "../lib/admin";
import { appUserId, db } from "../lib/db";

export default defineDynamic(async (ctx) => {
	const userId = appUserId(ctx.session.auth.current);
	const chatId = ctx.session.auth.current?.attributes.chat;
	if (!userId || !ctx.turn || typeof chatId !== "string") return null;
	const row = await ctx.memo(`chat:${ctx.turn.id}`, async () => {
		const [r] = await db()
			.select({
				title: chat.title,
				instructions: chat.instructions,
				admin: chat.admin,
			})
			.from(chat)
			.where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
			.limit(1);
		return r ?? null;
	});
	if (!row) return null;
	rememberAdmin(userId, chatId, row.admin); // lib/admin.ts: no second read
	return defineInstructions({
		// The user named this chat's agent: that name replaces "K4" here (instructions.md).
		content: `In this chat your name is "${row.title}" (not K4).${row.admin ? " This is the user's Admin chat: besides everything else you do, you manage the user's chat agents: list_agents finds and searches them, create_agent makes one, edit_agent renames one or changes its instructions, delete_agent deletes one or many (list them first for their ids), when those tools are offered (not in Plan mode). Other chats can't." : ""}${row.instructions ? ` The user gave you these instructions for this chat; follow them unless they conflict with your other rules:\n${row.instructions}` : ""}`,
	});
});
