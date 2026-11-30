# apps/ai-agent/agent/hooks/routine-runs.ts

An eve hook that runs when an agent turn settles in a routine-run session. On the run's first turn it records the result (done or failed) in the `routineRun` table. If the run succeeded but the agent did not save its notes, it asks the agent once more to save them, so the next run can reuse the steps.

## Features

- **Routines**: records each run's status and end time, which the routine page uses for its counts.
- **Routine notes / learned steps**: makes sure `routine_steps` and `routine_auto_ok` get saved after a successful run.
- **Approval drafts ("needs you")**: leaves a run's `needs_you` status alone (set by `request_approval`) when the turn succeeds.

## What's inside

- `NOTES` (line 14): the two note tools a successful run should call, `routine_steps` and `routine_auto_ok`.
- `default export`: a `defineHook({ events: { "turn.settled" } })` handler.
  - **Input**: the `turn.settled` event (`event.data` is cast to `{ turnId?, outcome?, error?: { message? } }`) and the hook `ctx` (session id and auth, `ctx.view`, `ctx.continue`).
  - **Output**: nothing is returned. Side effects are a DB update to `routineRun`, and possibly a `ctx.continue(...)` follow-up prompt.

## How it works

1. Builds `{ id, auth }` from `ctx.session` and calls `routineRunOf` (`apps/ai-agent/agent/lib/routine.ts`). Errors are swallowed and treated as "not a routine run". If there is no run, it returns.
2. Treats any `outcome` other than `"completed"` as a failure.
3. Updates `routineRun` where `id` matches **and `endedAt IS NULL`** (only the first turn counts):
   - It always sets `endedAt = now`.
   - It changes `status`/`error` only if the cached run status is `"running"` or the turn failed. A failure sets `status = "failed"` and `error` to the error message, or to the outcome, or to null. A success sets `"ok"` and clears the error. Otherwise (for example `needs_you`) the status is left unchanged.
   - DB errors are logged and treated as "no row updated".
4. If no row was updated (a follow-up turn, or the save failed) or the turn failed, it stops.
5. Otherwise it collects the names of the tool calls made in this turn with `calls(ctx.view, { kind: "tool", turnId })` from `eve/events`. For any `NOTES` tool that was not called, it uses `ctx.continue(...)` to ask the agent to call the missing tools and reply "Notes saved." That follow-up turn settles with `endedAt` already set, so the hook does nothing on it and cannot loop.

## Connections

- Imports: `routineRun` table from `@repo/shared/routines`; `and`, `eq`, `isNull` from `drizzle-orm`; `calls` from `eve/events`; `defineHook` from `eve/hooks`; `db` from `apps/ai-agent/agent/lib/db.ts`; `routineRunOf` from `apps/ai-agent/agent/lib/routine.ts`.
- Related: `apps/ai-agent/agent/tools/request_approval.ts` sets `status = "needs_you"`. `apps/ai-agent/agent/instructions/routine.ts` tells the model to call the note tools. `apps/ai-agent/agent/lib/routine-notes.ts` implements those tools.
- The eve framework finds the hook automatically from the `agent/hooks/` folder. External service: the Postgres database through Drizzle.

## Tech stack

TypeScript, eve hooks and events API (`defineHook`, `turn.settled`, `ctx.view`, `ctx.continue`), and Drizzle ORM (update with `returning`).

## Code quality

Strengths: short and focused. The `endedAt IS NULL` guard makes the update idempotent and prevents loops from the `ctx.continue` follow-up. DB failures are contained. The header comment explains the intent clearly.

Problems:
- **Stale status can overwrite `needs_you` (lines 20, 31)**: `routineRunOf` caches its answer for 60 s per session (`lib/routine.ts` lines 25–31). `request_approval.ts` (line 64–67) sets `needs_you` but does not call `forgetRoutineRun`. If the run finishes within a minute of the first lookup, `found.run.status` is still the cached `"running"`, so the hook writes `"ok"` over `needs_you`. That breaks the behaviour the header comment promises. The fix is to make the update conditional in SQL (for example, only set `ok` where `status = 'running'`), or to clear the cache in `request_approval`.
- `event.data` is cast without validation (lines 22–26). If `turnId` is missing, `calls(...)` may match calls outside this turn. That is minor.
- Errors from `routineRunOf` are dropped silently (line 20), which can hide DB problems.

Rating: **4/5**. The logic is clean and loop-safe, but it has one real cache-staleness bug in the status handling.

## Notes

- Only the first settled turn of a run is recorded. Later chat in the same session never changes the run.
- The follow-up "save your notes" prompt is sent only once, and only after a successful run.
- When a turn fails, any status (including `needs_you`) is overwritten with `failed`. This is intended by the code.
