// Dev only (trigger module): Composio streams trigger events over a WebSocket (subscribe()),
// and each one is signed like production and posted to the local receiver, so the real path runs.
// Usage: bun scripts/trigger-listen.ts http://localhost:<eve port>/routines/events
import { createHmac } from "node:crypto";
import { Composio } from "@composio/core";

const url = process.argv[2];
const secret = process.env.COMPOSIO_WEBHOOK_SECRET;
if (!url || !secret)
	throw new Error("Pass the receiver URL and set COMPOSIO_WEBHOOK_SECRET.");

await new Composio().triggers.subscribe(
	async (e) => {
		const id = crypto.randomUUID();
		const ts = String(Math.floor(Date.now() / 1000));
		const body = JSON.stringify({
			id,
			timestamp: new Date().toISOString(),
			type: "composio.trigger.message",
			metadata: {
				log_id: id,
				trigger_slug: e.triggerSlug,
				trigger_id: e.id,
				connected_account_id: e.metadata.connectedAccount.id,
				auth_config_id: e.metadata.connectedAccount.authConfigId,
				user_id: e.userId,
			},
			data: e.payload ?? {},
		});
		const sig = createHmac("sha256", secret)
			.update(`${id}.${ts}.${body}`)
			.digest("base64");
		const res = await fetch(url, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				"webhook-id": id,
				"webhook-timestamp": ts,
				"webhook-signature": `v1,${sig}`,
				"x-composio-webhook-version": "V3",
			},
			body,
		}).catch((err: Error) => err);
		console.log(
			e.triggerSlug,
			e.id,
			res instanceof Error ? res.message : res.status,
		);
	},
	{},
	(err) => console.error("subscription failed", err),
);
console.log("Listening for trigger events, forwarding to", url);
