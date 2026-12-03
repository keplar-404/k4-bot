import { agentEvent } from "@repo/shared/schema";
import { defineHook } from "eve/hooks";
import { appUserId, db } from "../lib/db";
import { withoutPageText } from "../lib/page-text";

type Row = typeof agentEvent.$inferInsert;

let rows: Row[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function flush() {
	clearTimeout(timer);
	timer = undefined;
	const batch = rows;
	rows = [];
	if (batch.length === 0) return Promise.resolve();
	return db()
		.insert(agentEvent)
		.values(batch)
		.onConflictDoNothing()
		.then(
			() => {},
			// A failed copy must not break the chat.
			(error: unknown) =>
				console.error("agent_event insert failed", batch.length, error),
		);
}

const SETTLED = new Set([
	"turn.settled",
	"turn.paused",
	"interaction.opened",
	"session.ended",
]);

export default defineHook({
	events: {
		"*"(event, ctx) {
			// ctx is invalid after the handler returns.
			rows.push({
				sessionId: ctx.session.id,
				line: ctx.position.line,
				index: ctx.position.index,
				userId: appUserId(ctx.session.auth.initiator),
				type: event.type,
				scope: ("scope" in event ? event.scope : undefined) ?? {},
				data: withoutPageText(event.data) ?? null,
			});
			if (SETTLED.has(event.type) || rows.length >= 100) return flush();
			// Not awaited: a crash loses at most the last second of a turn.
			timer ??= setTimeout(flush, 1000);
		},
	},
});
