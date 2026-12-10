// Module: Composio delivers trigger events here (one webhook URL per project). See packages/shared/src/routine-triggers.ts.
import { overLimit } from "@repo/shared/rate-limit";
import { routineTrigger } from "@repo/shared/routine-triggers";
import { routine } from "@repo/shared/routines";
import { and, eq } from "drizzle-orm";
import { defineChannel, POST } from "eve/channels";
import { db } from "../lib/db";
import { startRun } from "../lib/start-run";

// shortcut: repeats are dropped per server copy for 5 min (the signature's max age); share it if we run many copies.
const seen = new Map<string, number>();

export default defineChannel({
	routes: [
		POST("/routines/events", async (request, { to, waitUntil }) => {
			const secret = process.env.COMPOSIO_WEBHOOK_SECRET;
			if (!secret) return new Response(null, { status: 503 });
			if (Number(request.headers.get("content-length") ?? 0) > 256 * 1024)
				return new Response(null, { status: 413 });
			const { Composio } = await import("@composio/core");
			// Signature and age are checked before any database call.
			const parsed = await new Composio().triggers
				.parse(request, { verifySecret: secret })
				.catch(() => null);
			if (!parsed) return new Response(null, { status: 401 });
			const ok = Response.json({ ok: true });
			const { version, rawPayload: raw, payload: event } = parsed;
			const now = Date.now();
			for (const [k, at] of seen) if (now - at > 300_000) seen.delete(k);
			// V3 only: it names the user and has an event id.
			if (
				version !== "V3" ||
				!("id" in raw) ||
				raw.type !== "composio.trigger.message" ||
				seen.has(raw.id)
			)
				return ok;
			seen.set(raw.id, now);
			const { id: triggerId, userId, payload } = event;
			// Unknown triggers are ignored, never deleted: another copy of the app may own them.
			const [r] = await db()
				.select({ routine })
				.from(routineTrigger)
				.innerJoin(routine, eq(routine.id, routineTrigger.routineId))
				.where(
					and(
						eq(routineTrigger.triggerId, triggerId),
						eq(routine.userId, userId),
						eq(routine.enabled, true),
					),
				);
			// Anyone can email the user: cap the runs this can start.
			if (
				!r ||
				(await overLimit(db(), `event-run:${r.routine.id}`, 20, 3_600_000)) ||
				(await overLimit(db(), `event-runs:${userId}`, 50, 86_400_000))
			)
				return ok;
			waitUntil(
				startRun(
					to,
					r.routine,
					"event",
					JSON.stringify(payload).slice(0, 8000),
				).catch((e) =>
					console.error("event run failed to start", r.routine.id, e),
				),
			);
			return ok;
		}),
	],
});
