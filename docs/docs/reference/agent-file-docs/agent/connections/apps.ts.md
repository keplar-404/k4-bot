# apps/ai-agent/agent/connections/apps.ts

The eve **dynamic connection** that gives the K4 agent the signed-in user's own apps through Composio Platform. For each chat it creates (once, memoized) a Composio session for the user's Neon Auth id, and connects to that session's MCP server so the model can search for and run actions in Gmail, Slack, Notion, GitHub and 1,000+ other apps, plus the custom MCP servers the user added in Settings.

## Features

- **5.23 Composio app tools (`apps` connection)**: search and run actions in Gmail, Slack, Notion and other connected apps.
- Supports **8.4 Connected apps** and the user's custom MCP servers (toolkits named `CUSTOM_…`): other users' custom toolkits are hidden from this user.
- Respects the chat **modes** (Ask / Plan / Full): no app tools in Plan mode.
- Hands app connecting to the `connect_app` tool (Connect card in the web UI) by blocking Composio's own connection tool.

## What's inside

- **default export** `defineDynamic(async (ctx) => …)`: eve calls it to resolve the connection for a session/turn.
  - Input: eve's dynamic context `ctx` (`ctx.session.auth.current`, `ctx.session`, `ctx.turn`, `ctx.memo`).
  - Output: `null` (no connection) when there is no signed-in app user or the mode is `plan`; otherwise a `defineMcpClientConnection(...)` with:
    - `url`: the Composio session's MCP URL.
    - `description`: tells the model what this connection holds (user apps and `CUSTOM_…` toolkits).
    - `instanceKey: userId`: one connection instance per user.
    - `tools.block: ["COMPOSIO_MANAGE_CONNECTIONS"]`: hides Composio's connect-link tool.
    - `headers["x-api-key"]`: `COMPOSIO_API_KEY` from the environment (empty string if unset).

## How it works

1. `appUserId(ctx.session.auth.current)` (`apps/ai-agent/agent/lib/db.ts`) returns the Neon Auth `principalId`, or `null` for other authenticators (TUI, OIDC callers). `modeOf(ctx.session)` (`apps/ai-agent/agent/lib/mode.ts`) reads the session's mode (unknown defaults to `ask`). If no user, or mode is `plan`, it returns `null` (lines 10-11).
2. If there is a current turn, it loads the hidden custom toolkits once per turn: `ctx.memo("hidden:<turnId>", () => hiddenCustom(db(), userId))`. `hiddenCustom` (`packages/shared/src/mcp.ts`) returns slugs of custom toolkits other users added that this user did not (custom toolkits are shared on Composio's free plan). Without a turn, the list is empty (lines 14-16).
3. It memoizes a Composio session under the key `<userId>:<hidden slugs joined by ",">`. Inside, it lazy-imports `@composio/core` (keeps the bundle small) and calls `new Composio().create(userId, { mcp: true, sandbox: { enable: false }, toolkits: { disable: hidden } })`. Only `session.mcp.url` is stored in the memo, never the key (lines 19-27).
4. It returns the MCP client connection; eve connects to Composio's MCP server with the API key header and exposes its tools (minus `COMPOSIO_MANAGE_CONNECTIONS`) to the model (lines 28-36).
5. When an app needs connecting, the model uses `apps/ai-agent/agent/tools/connect_app.ts` instead, which asks the user (`ctx.ask`) and shows a Connect card in the web app.

## Connections

- Imports: `hiddenCustom` from `@repo/shared/mcp`; `defineDynamic`, `defineMcpClientConnection` from `eve/connections`; `appUserId`, `db` from `../lib/db`; `modeOf` from `../lib/mode`; dynamic import of `@composio/core`.
- Used by: eve itself, which discovers files in `agent/connections/` (no direct importer). Related: `agent/tools/connect_app.ts`, `agent/instructions/mcp.ts` (tells the model which `@`-picked toolkits to run via `COMPOSIO_MULTI_EXECUTE_TOOL`).
- External services: Composio Platform (session API and hosted MCP server), Neon Postgres (the `user_mcp` table read by `hiddenCustom`).
- Env vars: `COMPOSIO_API_KEY` (header here; the `Composio` SDK also reads it by default), `DATABASE_URL` (via `db()`).

## Tech stack

TypeScript, eve framework (dynamic connections, `ctx.memo`, MCP client connections), Composio SDK `@composio/core`, Model Context Protocol, Drizzle ORM on Neon (indirectly).

## Code quality

Strengths:
- Short and focused; follows the documented eve dynamic-connection pattern and Composio session options.
- Lazy SDK import, secret kept out of the memo, Plan mode and non-app users handled up front.
- Hidden list read once per turn, so a newly added custom toolkit is hidden right away; the session memo key includes the list so the session is recreated when it changes.

Possible problems:
- Lines 14-16: when `ctx.turn` is absent, `hidden` is `[]`, so a session created outside a turn would not disable other users' custom toolkits (they would be visible to this user). Depends on whether eve ever resolves connections without a turn.
- Line 19 with `hiddenCustom`: the slugs come from a `selectDistinct` with no `ORDER BY`, so the join order is not guaranteed; a different order gives a different memo key and an unnecessary new Composio session. Sorting the list before joining would avoid this.
- Line 35: a missing `COMPOSIO_API_KEY` silently becomes an empty header, failing later at Composio instead of with a clear error.

Rating: 4/5. Clean and correct for the normal path; the small edge cases above (no-turn fallback, unsorted memo key, silent missing key) are the only concerns.

## Notes

- Composio's user id is the Neon Auth user id, so connected accounts are per K4 user.
- Sandbox/workbench is off: this agent runs no code in Composio.
- Memo lifetime is per chat (eve session), so each chat gets its own Composio session per distinct hidden list.
