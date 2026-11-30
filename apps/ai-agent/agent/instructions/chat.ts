// The chat's own agent: the name and instructions the user gave it (sidebar > New chat,
// or the chat's edit dialog). channels/eve.ts puts the chat id in the turn's auth; the
// row is read only if it is this user's. One primary-key read per turn, memoized.
import { chat } from "@repo/shared/schema";
import { and, eq } from "drizzle-orm";
import { defineDynamic, defineInstructions } from "eve/instructions";
import { appUserId, db } from "../lib/db";

export default defineDynamic(async (ctx) => {
	const userId = appUserId(ctx.session.auth.current);
	const chatId = ctx.session.auth.current?.attributes.chat;
	if (!userId || !ctx.turn || typeof chatId !== "string") return null;
	const row = await ctx.memo(`chat:${ctx.turn.id}`, async () => {
		const [r] = await db()
			.select({ title: chat.title, instructions: chat.instructions })
			.from(chat)
			.where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
			.limit(1);
		return r ?? null;
	});
	if (!row?.instructions) return null;
	return defineInstructions({
		content: `In this chat you are "${row.title}". The user gave you these instructions for this chat; follow them unless they conflict with your other rules:\n${row.instructions}`,
	});
});
