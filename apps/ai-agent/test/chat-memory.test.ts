// Runs against the real database (DATABASE_URL); skipped without it. Cleans up its rows.
import { expect, test } from "bun:test";
import { readChatMemory, replaceChatMemory } from "@repo/shared/memory";
import { chat } from "@repo/shared/schema";
import { eq, inArray } from "drizzle-orm";
import { db } from "../agent/lib/db";

test.skipIf(!process.env.DATABASE_URL)(
	"an agent's memory is only reachable by its owner and chat",
	async () => {
		const a = `test-a-${crypto.randomUUID()}`;
		const b = `test-b-${crypto.randomUUID()}`;
		const chatA = crypto.randomUUID();
		const chatA2 = crypto.randomUUID();
		const old = new Date("2020-01-01T00:00:00Z");
		await db()
			.insert(chat)
			.values([
				{ id: chatA, userId: a, title: "A", updatedAt: old },
				{ id: chatA2, userId: a, title: "A2" },
			]);
		try {
			expect(await replaceChatMemory(db(), a, chatA, " one \n\n two ")).toBe(
				"one\ntwo",
			);
			expect(await readChatMemory(db(), a, chatA)).toBe("one\ntwo");
			// Another user can't read or write it.
			expect(await readChatMemory(db(), b, chatA)).toBe("");
			expect(await replaceChatMemory(db(), b, chatA, "hacked")).toBeNull();
			// Another agent of the same user has its own, separate note.
			expect(await readChatMemory(db(), a, chatA2)).toBe("");
			expect(await readChatMemory(db(), a, chatA)).toBe("one\ntwo");
			// A save doesn't move the chat up the sidebar.
			const [row] = await db()
				.select({ updatedAt: chat.updatedAt })
				.from(chat)
				.where(eq(chat.id, chatA));
			expect(row.updatedAt.getTime()).toBe(old.getTime());
		} finally {
			await db()
				.delete(chat)
				.where(inArray(chat.id, [chatA, chatA2]));
		}
	},
	30_000,
);
