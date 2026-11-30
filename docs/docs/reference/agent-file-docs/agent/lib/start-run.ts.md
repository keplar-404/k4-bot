# apps/ai-agent/agent/lib/start-run.ts

A small helper that starts one routine run. It creates the run's database records (a chat row and a run row), then sends the routine's instructions to the eve agent on the `routines` channel, acting as the routine's owner in full mode. It returns the ids the caller needs to find the run again.

## Features

- **Routines**: the shared "start a run" step for both scheduled runs (the dispatcher schedule) and runs the agent starts itself (the routine tool's run test).
- **Chat history / web chat**: each run gets its own chat row, so the run shows up and can be continued in the web app.
- **User local time**: the user's local time is attached to the run's message, the same way the web chat does it.

## What's inside

- **`type To`** (internal, lines 9-12): a hand-written type for eve's `to` helper, which tools and schedule handlers receive. eve does not export this type, so the file describes only the shape it uses: `to(channel, { runId, userId })` returns an object with `send(message, options)` that resolves to `{ sessionId }`.
- **`startRun(to, r, trigger)`** (exported, lines 14-46):
  - Inputs:
    - `to`: eve's `to` helper from the caller's context.
    - `r`: the routine: `id`, `userId`, `name`, `instructions`, `timezone`.
    - `trigger`: `"schedule"` or `"agent"`, stored on the run row.
  - Output: `Promise<{ runId, chatId, sessionId }>`.

## How it works

1. Calls `createRun(db(), r, trigger)` from `packages/shared/src/routines.ts`. That inserts a `chat` row (titled `"<name> · <UTC time>"`) and a `user_routine_run` row in one SQL statement and returns new `runId`, `chatId`, and the `prompt` (the routine's instructions).
2. Calls `to(routines, { runId, userId }).send(prompt, options)`, where `routines` is the channel in `apps/ai-agent/agent/channels/routines.ts`. The options are:
   - `auth`: authenticator `neon-auth`, principal = the routine's user, with attributes `mode: "full"` (no one is present to approve actions), `routineRun: runId`, and `tz`.
   - `idempotencyKey: "routine:<runId>"`, so eve delivers this send only once.
   - `title`: the routine's name.
   - `context`: one JSON string `{ userLocalTime }` built with `localTime(new Date(), r.timezone)` from `packages/shared/src/time.ts` (for example "Friday 2026-11-28 14:05 (Asia/Dhaka, GMT+06:00)").
3. The channel's `receive` opens the session keyed `routine-run:<runId>`, writes the session id onto the run row and the chat row, and returns the delivery.
4. Returns `{ runId, chatId, sessionId: delivery.sessionId }`.

## Connections

- Imports: `createRun` from `@repo/shared/routines`, `localTime` from `@repo/shared/time`, the `routines` channel from `apps/ai-agent/agent/channels/routines.ts`, `db` from `apps/ai-agent/agent/lib/db.ts`.
- Used by:
  - `apps/ai-agent/agent/schedules/routines.ts`: the 15-minute dispatcher, which claims each due routine and calls `startRun(to, r, "schedule")` inside `waitUntil`, logging any failure.
  - `apps/ai-agent/agent/tools/routine.ts`: the `run_test` action, which calls `startRun(ctx.to, r, "agent")` and links the user to `/dashboard/routines/<id>/runs/<chatId>`.
- External: Postgres (Neon) through Drizzle, the eve runtime, and Neon Auth as the named authenticator.

## Tech stack

TypeScript, eve channels and `to(...).send` delivery API, Drizzle ORM (inside `createRun`), the `Intl.DateTimeFormat` API (inside `localTime`).

## Code quality

Strengths:
- Short and focused; one shared path for scheduled runs and agent-started runs.
- Comments explain the security choice (full mode, user's own grants) and why the `To` type is hand-written.
- Uses an idempotency key tied to the run id, and `createRun` writes both rows atomically.

Problems:
- Lines 25-44: the database rows are written before the send. If `send` throws (or `localTime` throws on line 41 for an invalid timezone, since `Intl.DateTimeFormat` raises a `RangeError`), the chat and run rows stay behind with no session. The run appears in the web app but can never open. Nothing here cleans them up or marks the run as failed.
- Line 37: the idempotency key uses a fresh `runId` each call, so it only protects against eve retrying the same send. It does not stop a second `startRun` call for the same routine from creating a second run; that protection comes from the dispatcher's claim step instead.
- Lines 9-12: the hand-written `To` type can drift from eve's real type without the compiler noticing, and `options: object` gives no checking of the options passed.

Rating: 4/5. Clear and correct for the happy path; the main weakness is no failure handling between creating the records and sending.

## Notes

- The run is sent in full mode: the routine gate and the routine's instructions are the only limits on what it can do without approval.
- `trigger` accepts only `"schedule"` and `"agent"` here, even though `createRun` also accepts `"test"`.
- The chat title from `createRun` uses UTC time, while the message context uses the user's local time.
