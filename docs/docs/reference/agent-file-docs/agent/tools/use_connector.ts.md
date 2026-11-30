# apps/ai-agent/agent/tools/use_connector.ts

Runs one tool of the user's own custom MCP server (Settings > Custom connectors) through Composio, addressed by connector name.

## Input

`connector` (name), optional `tool` (slug), `arguments` (object, default `{}`).

## Behavior

- Looks up the connector with `listMcp`; errors if the user has none by that name.
- Without `tool`: lists the toolkit's tools (`toolkitTools(row.slug)`), or explains that the server may not be connected.
- With `tool`: checks the slug is in the connector's own tool list, then runs `Composio().tools.execute` for the user. A connection or auth style error on an authenticated connector returns a `fix` hint to call `connect_app`.
- Hidden in Plan mode via `notInPlan` (`lib/mode.ts`).

## Connections

- `@repo/shared/mcp`, `@composio/core`, `lib/db.ts`, `lib/mode.ts`, `instructions/mcp.ts` (lists the picked connectors' tools).
- Docs: [../../../../features/connectors-composio-mcp.md](../../../../features/connectors-composio-mcp.md).

## Notes

- Only the signed-in user's connectors are reachable.
