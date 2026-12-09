// Composio trigger webhook: each verified event starts one run of the routine that watches it.
import { overLimit } from "@repo/shared/rate-limit";
import { routine } from "@repo/shared/routines";
import { and, eq } from "drizzle-orm";
import { defineChannel, POST } from "eve/channels";
import { db } from "../lib/db";
import { startRun } from "../lib/start-run";

const MAX_EVENT_CHARS = 8000;
const RUNS_PER_HOUR = 20;

export default defineChannel({
	routes: [
		POST("/routines/events", async (request, { to, waitUntil }) => {
			const secret = process.env.COMPOSIO_WEBHOOK_SECRET;
			if (!secret)
				return new Response("Webhook secret not set", { status: 503 });
			const { Composio } = await import("@composio/core");
			// Signature and timestamp checked first: nothing below runs for a forged request.
			const parsed = await new Composio({ allowTracking: false }).triggers
				.parse(request, { verifySecret: secret })
				.catch(() => null);
			if (!parsed) return new Response("Unauthorized", { status: 401 });
			const { payload } = parsed;
			const triggerId = payload.metadata?.id ?? payload.id;
			const [r] = await db()
				.select()
				.from(routine)
				.where(
					and(
						eq(routine.triggerId, triggerId),
						eq(routine.userId, payload.userId),
						eq(routine.enabled, true),
					),
				);
			// 200, not 404: Composio would retry an event nobody is watching.
			if (!r) return Response.json({ ignored: "no active routine" });
			// shortcut: dedupe and burst counters live in rate_limit rows; add a cleanup job if that table grows large.
			const eventId = request.headers.get("webhook-id") ?? payload.uuid;
			if (
				await overLimit(db(), `routine-event:${eventId}`, 1, 24 * 60 * 60_000)
			)
				return Response.json({ ignored: "duplicate" });
			if (
				await overLimit(
					db(),
					`routine-events:${r.id}`,
					RUNS_PER_HOUR,
					60 * 60_000,
				)
			)
				return Response.json({ ignored: "too many events this hour" });
			const data = JSON.stringify(payload.payload ?? {}).slice(
				0,
				MAX_EVENT_CHARS,
			);
			waitUntil(
				startRun(to, r, "event", data).catch((e) =>
					console.error("event run failed to start", r.id, e),
				),
			);
			return Response.json({ started: true }, { status: 202 });
		}),
	],
});
