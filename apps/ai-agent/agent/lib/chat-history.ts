import { agentEvent, chat } from "@repo/shared/schema";
import { and, eq, inArray } from "drizzle-orm";
import { type SessionStreamEvent, transcriptOf } from "eve/client";
import { db } from "./db";

// The text of a chat's current session, from our agent_event copy: only the
// caller's own chat, and only the event types that hold text (not tool output).
// ponytail: last 50 messages; summarize older ones if long chats lose context.
export async function chatHistory(chatId: string, userId: string) {
	if (chatId.length > 100) return undefined;
	const rows = await db()
		.select({
			type: agentEvent.type,
			scope: agentEvent.scope,
			data: agentEvent.data,
			line: agentEvent.line,
			index: agentEvent.index,
		})
		.from(agentEvent)
		.innerJoin(chat, eq(chat.eveSessionId, agentEvent.sessionId))
		.where(
			and(
				eq(chat.id, chatId),
				eq(chat.userId, userId),
				inArray(agentEvent.type, TEXT_EVENTS),
			),
		)
		.orderBy(agentEvent.line, agentEvent.index);
	const events = rows.map((r) => ({
		type: r.type,
		scope: r.scope ?? {},
		data: r.data,
		meta: { position: { line: r.line, index: r.index }, at: "" },
	})) as unknown as SessionStreamEvent[];
	return transcriptOf(events, { maxMessages: 50 }).messages.map((m) => ({
		role: m.role,
		text: m.text,
	}));
}
const TEXT_EVENTS = [
	"delivery.consumed",
	"content.completed",
	"turn.started",
	"turn.settled",
	"context.settled",
	"session.ended",
];
