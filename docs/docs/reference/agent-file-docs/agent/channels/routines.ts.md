# apps/ai-agent/agent/channels/routines.ts

The eve channel that a routine run's session starts on when the agent itself starts the run (the dispatcher schedule, or the routine tool's "Run test"). It opens an eve session keyed to the run, then records that session id on the `routine_run` row and on the run's `chat` row, so the user can open and continue the run in the web chat like any other chat.

## Features

- **Routines**: scheduled and test runs of a user's routine. This file is the entry channel for each run.
- **Chat history / web chat**: links the run's eve session to a normal chat row so it shows up and can be continued in the web app.

## What's inside

- **default export: `defineChannel({...})`**: the channel definition.
  - **`routes`**: one route, `GET /routines/health`, which returns `{ ok: true }`. It exists only because a channel needs a route; it just shows the module is loaded.
  - **`receive({ message, target, ...send }, { from })`**: called when code sends to this channel.
    - Inputs: `message` (the prompt text), `target` (cast to `{ runId, userId }`), and the remaining send options (`auth`, `idempotencyKey`, `title`, `context`) collected as `send`. `from` is eve's helper that opens or resumes a session by a key.
    - Output: the eve `delivery` object (contains `sessionId`).

## How it works

1. `apps/ai-agent/agent/lib/start-run.ts` (`startRun`) creates the run and its chat row via `createRun` in `packages/shared/src/routines.ts`, then calls `to(routines, { runId, userId }).send(prompt, { auth, idempotencyKey: "routine:<runId>", title, context })`.
2. eve calls `receive`. It sends the message into the session keyed `routine-run:<runId>` with `from(...).send(message, send)`, passing the auth (user principal, `mode: "full"`, `routineRun`, `tz`) and other options through.
3. It updates `routine_run` (from `@repo/shared/routines`) setting `session_id` to the delivery's session id, but only where the id and user match and `session_id` is still null. It returns the run's `chat_id`.
4. If a row was updated, it sets `chat.eve_session_id` (from `@repo/shared/schema`) to the same session id, scoped to that chat and user. The web chat opens the run by this session id.
5. It returns the delivery so `startRun` can return `{ runId, chatId, sessionId }`.

## Connections

- Imports: `routineRun` from `@repo/shared/routines`, `chat` from `@repo/shared/schema`, `and`/`eq`/`isNull` from `drizzle-orm`, `defineChannel`/`GET` from `eve/channels`, `db` from `apps/ai-agent/agent/lib/db`.
- Used by: `apps/ai-agent/agent/lib/start-run.ts` (imported as `routines` and passed to `to`), which is called by the dispatcher schedule and the routine tool.
- Related: `runOfSession` in `packages/shared/src/routines.ts` looks a run up by the `session_id` written here; `apps/ai-agent/agent/lib/routine.ts` resolves runs by id.
- External: Postgres (via Drizzle), eve runtime.

## Tech stack

TypeScript, eve framework channels API, Drizzle ORM (Postgres), Web `Response`.

## Code quality

Strengths:
- Very small and focused; comments explain why the channel exists.
- Updates are scoped by user id as well as row id, and the `isNull(sessionId)` guard makes the link write-once, which fits the idempotency key used by the caller.

Problems:
- Lines 17-32: the two updates are not in a transaction. If the `chat` update fails after the `routine_run` update succeeds, a retry finds `session_id` already set, so the `isNull` guard skips both updates and `chat.eve_session_id` is never set. The run would then not open from the web chat.
- Line 14: `target` is cast without checking; a wrong target shape would only fail at the database query.
- Line 13: the rest-spread is named `send`, which reads like a function but is the options object. Minor naming issue.

Rating: 4/5. Correct and clear for its job; the non-atomic two-step write is the only real weakness.

## Notes

- The health route is a placeholder, not a real health check (it does not touch the database).
- The channel has no inbound user path; it is only reached by agent-side code through `to(...)`.
