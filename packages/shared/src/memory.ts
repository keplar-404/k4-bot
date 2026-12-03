import { and, eq, sql } from "drizzle-orm";
import type { Db } from "./db";
import { agentMemory, chat } from "./schema";

export const MAX_MEMORY_CHARS = 8_000;

export const memoryFacts = (content: string) =>
	content
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);

export async function readMemory(db: Db, userId: string): Promise<string> {
	const [row] = await db
		.select({ content: agentMemory.content })
		.from(agentMemory)
		.where(eq(agentMemory.userId, userId));
	return row?.content ?? "";
}

export async function replaceMemory(db: Db, userId: string, content: string) {
	const clean = memoryFacts(content).join("\n");
	await db
		.insert(agentMemory)
		.values({ userId, content: clean })
		.onConflictDoUpdate({
			target: agentMemory.userId,
			set: { content: clean },
		});
	return clean;
}

// One chat agent's own memory; every query is scoped to the owner.
export async function readChatMemory(db: Db, userId: string, chatId: string) {
	const [row] = await db
		.select({ memory: chat.memory })
		.from(chat)
		.where(and(eq(chat.id, chatId), eq(chat.userId, userId)));
	return row?.memory ?? "";
}

export async function replaceChatMemory(
	db: Db,
	userId: string,
	chatId: string,
	content: string,
) {
	const clean = memoryFacts(content).join("\n");
	const [row] = await db
		.update(chat)
		// Keep updatedAt: a memory save must not move the chat up the sidebar.
		.set({ memory: clean, updatedAt: sql`${chat.updatedAt}` })
		.where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
		.returning({ id: chat.id });
	return row ? clean : null;
}
