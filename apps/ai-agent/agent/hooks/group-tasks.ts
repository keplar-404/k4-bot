// Group chats: remember which helper task is which member, so it is continued.
import { call } from "eve/events";
import { defineHook } from "eve/hooks";
import { rememberTask } from "../lib/group";

export default defineHook({
	events: {
		"call.started"(event, ctx) {
			const taskId = event.data.taskId;
			const c = call(ctx.view, event.data.callId);
			if (!taskId || c?.name !== "agent" || ctx.session.parent) return;
			rememberTask(
				(c.input as { message?: unknown } | undefined)?.message,
				taskId,
			);
		},
	},
});
