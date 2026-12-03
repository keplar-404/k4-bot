import { hiddenCustom } from "@repo/shared/mcp";
import { defineDynamic, defineMcpClientConnection } from "eve/connections";
import { appUserId, db } from "../lib/db";
import { modeOf } from "../lib/mode";

export default defineDynamic(async (ctx) => {
	const userId = appUserId(ctx.session.auth.current);
	if (!userId || modeOf(ctx.session) === "plan") return null;
	const hidden = ctx.turn
		? await ctx.memo(`hidden:${ctx.turn.id}`, () => hiddenCustom(db(), userId))
		: [];
	// The memo keeps only the session URL, never the key.
	const { url } = await ctx.memo(`${userId}:${hidden.join(",")}`, async () => {
		const { Composio } = await import("@composio/core");
		const session = await new Composio().create(userId, {
			mcp: true,
			sandbox: { enable: false },
			...(hidden.length ? { toolkits: { disable: hidden } } : {}),
		});
		return { url: session.mcp.url };
	});
	return defineMcpClientConnection({
		url,
		description:
			"The user's own apps (Gmail, Calendar, Slack, Notion, GitHub, Airtable, Sheets and 1,000+ more) and the MCP servers they added in Settings (toolkits named CUSTOM_…): search for actions and run them.",
		instanceKey: userId,
		tools: { block: ["COMPOSIO_MANAGE_CONNECTIONS"] },
		headers: { "x-api-key": process.env.COMPOSIO_API_KEY ?? "" },
	});
});
