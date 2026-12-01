// Deletes a chat (DELETE /api/chats/:id, the admin's delete_agent tool) or only its
// conversation (/clear: POST /api/chats/:id/clear). Shared so both do the same steps.
// The caller ends the eve session first (`end`), the way it can reach eve.
import { and, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { removeChatUsers, sessionTree } from "./agent-users";
import type { Db } from "./db";
import { chatPrefix } from "./files";
import { deletePrefix } from "./r2";
import { agentEvent, chat } from "./schema";

// The writes, built on the db or transaction that runs them.
export type Writes = [BatchItem<"pg">, ...BatchItem<"pg">[]];

export async function wipeChat(
	db: Db,
	userId: string,
	chatId: string,
	opts: {
		keep: boolean;
		end: (sessionId: string) => Promise<unknown>;
		atomic: (writes: (d: Db) => Writes) => Promise<unknown>;
	},
) {
	const [row] = await db
		.select({ eveSessionId: chat.eveSessionId, admin: chat.admin })
		.from(chat)
		.where(and(eq(chat.id, chatId), eq(chat.userId, userId)));
	if (!row) return "not-found" as const;
	if (row.admin && !opts.keep) return "admin" as const; // the Admin chat stays
	const sid = row.eveSessionId;
	// A failure must not block removing the user's data: logged, and it stays unused.
	if (sid)
		await opts.end(sid).catch((e) => console.error("end session", sid, e));
	await deletePrefix(chatPrefix(userId, chatId))
		.then(({ failed }) => {
			if (failed.length)
				console.error("chat files kept", chatId, failed.length);
		})
		.catch((e) => console.error("chat files kept", chatId, e));
	// The chat's agent and its helpers: read before their rows go.
	const sessions = sid ? await sessionTree(db, userId, sid) : [];
	// Both writes land together: the caller runs them in one transaction (backend,
	// neon-serverless) or one batch (agent, neon-http has no transactions).
	// Clearing keeps the chat, with no session: the next message starts one.
	await opts.atomic((d) => {
		const mine = and(eq(chat.id, chatId), eq(chat.userId, userId));
		const row = opts.keep
			? d.update(chat).set({ eveSessionId: null }).where(mine)
			: d.delete(chat).where(mine);
		return sessions.length
			? [
					d
						.delete(agentEvent)
						.where(
							and(
								eq(agentEvent.userId, userId),
								inArray(agentEvent.sessionId, sessions),
							),
						),
					row,
				]
			: [row];
	});
	// Their Linux users go now if the computer is on (agent-users.ts). Not awaited.
	void removeChatUsers(db, userId, sessions).catch((e) =>
		console.error("chat agent users kept", chatId, e),
	);
	return "ok" as const;
}
