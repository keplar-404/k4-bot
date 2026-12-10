import { expect, test } from "bun:test";
import channel from "../agent/channels/routine-events";

// An unsigned request must stop before any database call.
test("unsigned event is refused", async () => {
	process.env.COMPOSIO_WEBHOOK_SECRET = "test-secret";
	const route = (
		channel as unknown as {
			routes: { handler: (r: Request, c: unknown) => Promise<Response> }[];
		}
	).routes[0];
	const res = await route.handler(
		new Request("http://x/routines/events", {
			method: "POST",
			body: JSON.stringify({ type: "composio.trigger.message" }),
		}),
		{
			to: () => {
				throw new Error("no run");
			},
			waitUntil: () => {},
		},
	);
	expect(res.status).toBe(401);
});
