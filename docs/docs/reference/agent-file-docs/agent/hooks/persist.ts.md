# apps/ai-agent/agent/hooks/persist.ts

An eve hook that copies every event the agent records (thoughts, tool calls, search results, replies, usage, lifecycle events) into the `agent_event` table in Neon Postgres. Rows are buffered in memory and written in batches, so a reply costs a few database requests instead of one per event. It is the source of saved chat history: the backend reads these rows back when a chat is reopened.

## Features

- **11.1 Every eve event copied to `agent_event` (batched, page text stripped)**: this file is the implementation.
- Supports chat persistence and resume (reopening `/dashboard/chat/[id]` loads saved events as eve `initialEvents`, via `apps/backend/src/chats.ts`).
- Supports **11.2 Session owner check**: `apps/ai-agent/agent/channels/eve.ts` reads the session owner (`user_id`) from these rows.
- Indirectly supports seeding a new session with chat history (`chatHistory` in `channels/eve.ts` reads text from `agent_event`) and routine run history (`apps/backend/src/routines.ts`).

## What's inside

| Item | Kind | What it does |
|---|---|---|
| `Row` | type (line 10) | Insert shape of the `agentEvent` Drizzle table (`typeof agentEvent.$inferInsert`). |
| `rows` | module state (line 15) | Pending rows not yet written. Shared by all sessions in the process. |
| `timer` | module state (line 16) | The pending 1-second flush timer, or `undefined`. |
| `flush()` | function (lines 18–34) | Clears the timer, swaps out the buffer, and inserts the batch with `INSERT ... ON CONFLICT DO NOTHING`. Returns a Promise that always resolves; insert errors are logged with `console.error("agent_event insert failed", count, error)` and swallowed. Returns an already-resolved Promise for an empty buffer. |
| `SETTLED` | `Set<string>` (lines 38–43) | Event types where the turn ends or waits on the user: `turn.settled`, `turn.paused`, `interaction.opened`, `session.ended`. These force an immediate, awaited flush. |
| default export | `defineHook({ events: { "*": ... } })` (lines 45–65) | Wildcard handler that runs for every event. Builds a row and decides when to flush. |

Row fields built per event (lines 49–58):

- `sessionId` = `ctx.session.id`
- `line`, `index` = `ctx.position.line` / `ctx.position.index` (the event's stable stream position; with `sessionId` this is the primary key)
- `userId` = `appUserId(ctx.session.auth.initiator)`: the Neon Auth user id, or `null` for TUI / OIDC callers
- `type` = `event.type`
- `scope` = `event.scope` when present, else `{}` (session-level events). `null` in old rows means they were saved before the `scope` column existed (migration `apps/backend/drizzle/0003_agent_event_scope.sql`).
- `data` = `withoutPageText(event.data) ?? null`: the payload with large page text and tool output trimmed

## How it works

1. eve calls the `"*"` handler for each recorded event, passing `event` and `ctx`.
2. The handler reads everything it needs from `ctx` right away, because `ctx` is not valid after the handler returns (comment, line 48), and pushes one row into `rows`.
3. `data` goes through `withoutPageText` (`apps/ai-agent/agent/lib/page-text.ts`): web search results lose scraped markdown, `content`/`stdout`/`stderr` are capped, and any output over 20,000 JSON chars becomes a 2,000-char preview.
4. Flush decision (line 59):
   - If the event type is in `SETTLED`, or the buffer has reached 100 rows, the handler returns `flush()`. eve waits for a hook's returned Promise (eve docs, Hooks > Execution order), so the end of a turn waits until its rows are written.
   - Otherwise it starts a 1-second timer if one is not already running (`timer ??= setTimeout(flush, 1000)`) and returns nothing, so mid-turn events never make the reply wait on Neon.
5. `flush()` gets the Drizzle client from `db()` (`apps/ai-agent/agent/lib/db.ts`, Neon HTTP driver, created once) and does one multi-row insert. `onConflictDoNothing()` makes re-delivered events (same session, line, index) harmless.
6. Readers: `apps/backend/src/chats.ts` returns the saved rows as eve stream events when a chat opens; `apps/ai-agent/agent/channels/eve.ts` reads the owner and recent text; `apps/backend/src/routines.ts` and `packages/shared/src/agent-users.ts` also query the table.

## Connections

- **Imports**: `agentEvent` from `@repo/shared/schema` (`packages/shared/src/schema.ts`); `defineHook` from `eve/hooks`; `appUserId`, `db` from `../lib/db`; `withoutPageText` from `../lib/page-text`.
- **Used by**: eve itself, which discovers hook files under `agent/hooks/`. No code imports this file.
- **External services**: Neon Postgres (over HTTP, via `DATABASE_URL`).

## Tech stack

TypeScript; eve hooks API (`defineHook`, wildcard event handler, `ctx.session`, `ctx.position`); Drizzle ORM (`insert().values().onConflictDoNothing()`) on `drizzle-orm/neon-http` with `@neondatabase/serverless`; Node timers.

## Code quality

Strengths:
- Small, focused, and well commented; each design choice (batching, awaiting only on settle, stable key) is explained.
- Idempotent writes through the `(session_id, line, index)` primary key plus `onConflictDoNothing`.
- A failed copy never breaks the chat (lines 30–32).
- `ctx` is read synchronously, respecting eve's lifetime rule.
- Payloads are slimmed before storage, which keeps chat reloads fast and cheap.

Problems seen in the code:
- Lines 31–32: a failed insert drops the whole batch for good (no retry). The rows are gone from `agent_event`, so the reopened chat and the owner check can miss events. This is a deliberate trade-off, but the log line only records the count, not which session.
- Lines 59 and 62: an earlier timer-started `flush()` can still be in flight when a `SETTLED` flush runs. The settled flush awaits only its own batch, so the claim "a finished turn is always saved" (line 37) does not strictly cover that earlier batch if it is slow or fails, or if the process exits right after.
- Line 15: the buffer is global to the process, so one session's settle also flushes other sessions' rows. Harmless (they just go earlier), but worth knowing.
- Line 61: by design, a crash loses up to about one second of a running turn's events.

Rating: **4/5**. Correct, cheap and idempotent for its purpose; the only weaknesses are the accepted best-effort durability (no retry, the in-flight batch not being awaited on settle).

## Notes

- Uses the `"*"` wildcard. PROJECT.md says only facts (not token deltas) are stored; that relies on eve's hook delivering recorded events rather than stream deltas, not on any filter in this file.
- The 100-row cap and the 1-second delay are hard-coded.
- Rows have `userId = null` for sessions not started through Neon Auth (TUI, OIDC), so owner checks for those fall back elsewhere.
- Deleting a chat (`apps/backend/src/chats.ts`) removes its `agent_event` rows; this hook only inserts.
