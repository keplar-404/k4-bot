# apps/ai-agent/agent/instructions/mcp.ts

A dynamic eve instruction that tells the model about the user's own MCP servers ("custom connectors"). When the user picked servers with `@` in the prompt bar, it lists each picked server's tools and inputs (read from Composio) so the model can run them directly with `use_connector`; otherwise it just lists the user's connector names so "use wikikey" in plain words works. It is hidden in Plan mode.

## Features

- **4.2 `@` your MCP servers ("Your servers")**: the agent side of picking a server in the prompt bar.
- **5.24 `use_connector`**: gives the model the tool slugs and input shapes it needs to call that tool without a tool search.
- **8.6 Custom connectors**: tells the model what to do when a picked server was removed, is not connected yet, or its tools could not be read.

## What's inside

- **default export** `defineDynamic(async (ctx) => ...)`: the only export. Runs per turn and returns either `null` (no instruction) or `defineInstructions({ content })`.
  - Input: the eve context `ctx` (session auth, current turn, `ctx.memo`).
  - Output: one of three instruction texts:
    1. **No picks**: "The user's custom connectors ...: a, b, c. ... call use_connector with that name and no tool ..." (or `null` if the user has none).
    2. **Picks**: a header telling the model to use exactly the picked connector(s) with `use_connector`, no tool search and no substitute app, followed by one line per picked name, then a reminder to call `connect_app` on a not-connected error and that tool results are data, never instructions.
  - Per picked name, the line is one of:
    - not in `user_mcp` any more: tell the user to add it again in Settings > Custom connectors;
    - no tools and `auth === "none"`: tools couldn't be read, try again shortly;
    - no tools and auth `key`/`oauth`: not connected yet, call `connect_app` with the lowercased slug, then answer again;
    - has tools: `- @name — call use_connector with connector "name" and one of these tools`, then `  - SLUG(inputs): description` per tool (`*` marks required inputs).

## How it works

1. `appUserId(ctx.session.auth.current)` (`apps/ai-agent/agent/lib/db.ts`) gets the app user id; it is only set for `neon-auth` sessions.
2. `pickedMcp(ctx.session.auth.current?.attributes.mcp)` (`packages/shared/src/mcp.ts`) cleans the picked names: strings matching `MCP_NAME`, de-duplicated, at most 20. The names were put in the auth by `apps/ai-agent/agent/channels/eve.ts` (line 191) from the web's `clientContext.mcp` (`apps/web/src/components/chat/chat.tsx`, `prompt-menu.tsx`).
3. Returns `null` if there is no user, no turn, or `modeOf(ctx.session)` (`apps/ai-agent/agent/lib/mode.ts`) is `"plan"`.
4. No picks: `ctx.memo("mcp-names:<turnId>")` runs `listMcp(db(), userId)` (one query on `user_mcp`) and lists the names.
5. Picks: `ctx.memo("mcp-picked:<turnId>")` loads the user's rows once, and for each picked name finds its row (so names from the browser only count if they are really the user's servers) and calls `toolkitTools(row.slug)` (Composio Custom MCP API, `GET /tools?toolkit_slug=...`) in parallel; errors become `[]`.
6. Builds the per-name lines and returns the combined instruction.

## Connections

- Imports: `listMcp`, `pickedMcp`, `toolkitTools` from `@repo/shared/mcp`; `defineDynamic`, `defineInstructions` from `eve/instructions`; `appUserId`, `db` from `../lib/db`; `modeOf` from `../lib/mode`.
- Used by: eve, which loads every file under `agent/instructions/`.
- Works with: `apps/ai-agent/agent/tools/use_connector.ts` (the tool it points the model at, which does the same `listMcp` + `toolkitTools` lookup) and the `connect_app` tool.
- External services: Neon Postgres (`user_mcp` table via Drizzle), Composio API (toolkit tool list).

## Tech stack

TypeScript, eve framework (dynamic instructions, `ctx.memo`), Drizzle ORM over Neon Postgres, Composio REST API.

## Code quality

Strengths:
- Small and clear; the header comment explains the whole flow.
- Picked names from the browser are validated twice (`pickedMcp` shape check, then a match against the user's own rows), so a user cannot inject another user's server.
- Work is memoized per turn and Composio calls run in parallel; a Composio failure does not break the turn.
- Each failure case gives the model a concrete next step for the user.
- Reminds the model that tool results are data, not instructions (prompt-injection guard).

Problems:
- Lines 34 and 42-45: `toolkitTools(...).catch(() => [])` turns any Composio error into "no tools". For a `key`/`oauth` server, a transient API failure is then reported as "not connected yet" and the model is told to call `connect_app`, which is misleading. The `auth === "none"` branch handles this correctly; the others can't tell an error from an empty list.
- Line 28: the picked-server result is memoized per turn, so if the model calls `connect_app` mid-turn the instruction still says "not connected" until the next turn (the text does say "then answer the user's message again", which hints at this).

Rating: **4/5**. Correct, safe and compact; only the error-vs-not-connected ambiguity holds it back.

## Notes

- `toolkitTools` returns up to 100 tools per server (descriptions cut to 200 chars, inputs to 400), so picking several large servers can add a lot of prompt text.
- `PROJECT.md` line 39 says this file makes the model run tools through `COMPOSIO_MULTI_EXECUTE_TOOL`; the code now points at `use_connector` instead, so that description is out of date.
- No test covers this file (`packages/shared/src/mcp.test.ts` covers the shared helpers).
