# apps/ai-agent/agent/tools/connect_app.ts

The `connect_app` agent tool. When the agent needs an app (Gmail, Slack, and so on) that the user hasn't connected through Composio yet, it calls this tool. The tool pauses the turn and asks the user to connect it, and the turn goes on once Composio reports an active connection or the user cancels. It is a durable eve workflow tool built on `ctx.ask` (human in the loop).

## Features

- **Connected apps (Composio)**: the in-chat "Connect app" flow that runs when a tool needs an account the user hasn't linked.
- **Human in the loop / open requests**: the question shows in the web chat as a Connect card.
- **Chat modes**: the tool is hidden in Plan mode.

## What's inside

| Item | Kind | What it does |
|---|---|---|
| `tool` (local) | `defineWorkflowTool(...)` | Input `{ app: string }` (1–100 chars, the app's short lowercase name, such as `gmail`). Output `{ app, connected: true }` or `{ app, connected: false, reason }`. |
| `default` export | `defineDynamic(notInPlan(tool))` | Registers the tool per session. In Plan mode it resolves to `null`, so the tool is not offered. |
| `isConnected(userId, app)` | async `"use step"` function | Opens a Composio session that only has the toolkit `app` enabled (sandbox off), reads `session.toolkits()`, and returns `true` if the first toolkit has `connection.connectedAccount.id`. |

## How it works

1. eve calls the default export for each session. `notInPlan` (`apps/ai-agent/agent/lib/mode.ts`) returns `null` when the session's `mode` attribute is `plan`, and the tool otherwise.
2. `execute` runs as a durable workflow (`"use workflow"`). It gets the K4 user id with `appUserId(ctx.session.auth.current)` from `apps/ai-agent/agent/lib/db.ts`, which returns the principal id only for `neon-auth` sessions. If there is no user id, it returns `connected: false, reason: "Not signed in."`.
3. It loops up to 3 rounds:
   - It runs `isConnected` as a durable step. If the app is already connected, it returns `connected: true`.
   - Otherwise it calls `ctx.ask` with a confirmation question ("Connect {app}") that has two options, `connected` ("I've connected it", primary) and `cancel`. The workflow stays suspended until the user answers.
   - Any answer other than `connected`, or a status other than `answered`, ends the tool with "The user didn't connect it."
4. If all 3 rounds pass without a connection, it returns "It is still not connected."
5. In the web app, `apps/web/src/components/chat/open-requests.tsx` sees an open interaction whose call name is `connect_app` and renders the `ConnectApp` card. The card sends the user to Composio's connect page and answers `connected` when they come back.

## Connections

- **Imports**: `eve/tools` (`defineDynamic`, `defineWorkflowTool`), `zod`, `../lib/db` (`appUserId`), `../lib/mode` (`notInPlan`), and `@composio/core`, which is imported lazily inside the step to keep the bundle small.
- **Used by / referenced from**:
  - `apps/ai-agent/agent/connections/apps.ts` blocks Composio's own `COMPOSIO_MANAGE_CONNECTIONS` tool so that connecting always goes through this tool.
  - `apps/ai-agent/agent/instructions/mcp.ts` and `apps/ai-agent/agent/tools/use_connector.ts` tell the model to call `connect_app` when an app isn't connected.
  - `apps/ai-agent/agent/instructions.md` mentions it.
  - `apps/web/src/components/chat/open-requests.tsx` renders the Connect card.
- **External services**: the Composio API. `new Composio()` reads its API key from the environment (`COMPOSIO_API_KEY`).

## Tech stack

TypeScript, the eve framework (workflow tools, `"use workflow"` / `"use step"` durable directives, `ctx.ask`, dynamic tools), Zod, and the Composio SDK (`@composio/core`, tool router sessions).

## Code quality

**Strengths**
- It is short and follows the documented eve pattern for asking a human. The Composio call is a separate durable step, so the workflow does not repeat it when it replays.
- The retry loop covers a real race: the user may click "connected" before Composio shows the connection.
- `@composio/core` is imported lazily, and the tool is hidden in Plan mode.

**Problems**
- Lines 18–32: the connection is not checked after the last answer. In round 3 (`round === 2`), if the user answers `connected`, the loop ends and the tool returns "It is still not connected." without calling `isConnected` again. Only 2 of the 3 "connected" answers are ever verified. Checking once more after the loop would fix it.
- Lines 12 and 44: `app` is not normalized. The description asks for lowercase, but the schema does not lowercase or trim the value, so the model's input goes straight to Composio as a toolkit slug. An unknown slug probably makes `create` or `toolkits()` throw. That error is not caught, so it would fail the step or tool instead of returning a clear `reason`. This last point is inferred; I didn't check Composio's behaviour.
- Line 47: the code takes `items[0]` and does not check that its slug matches `app`. It relies on Composio listing only the requested toolkit.

**Rating: 4/5.** The code is clean, small and idiomatic. The only flaw is the missing final check in the last round, which is minor but real.

## Notes

- There are at most 3 ask rounds per call. After that the model has to decide whether to call the tool again.
- Users who are not signed in through `neon-auth` (for example dev or anonymous principals) can never connect apps through this tool.
- A Composio session is created on every check. That is fine at this volume, but each check costs an API round trip.
