# apps/ai-agent/agent/schedules/routines.ts

This is the eve schedule that runs routines. Every 15 minutes it reads the routines that are due from the `user_routine` table. It claims each one by moving `nextRunAt` forward, then starts an agent run for it. The table is the source of truth: the web app edits it, and this file only reads due rows and advances them.

## Features

- **9.6 Scheduler every 15 min, claims due routines once.** This is the file that implements it.
- Supports **9.2 Repeat** (it calls `nextRun` to work out the next time) and **9.10 Run status / 9.7 Run chats** (it starts the run that creates them, through `startRun`).

## What's inside

- `BATCH = 25`: the most due routines handled in one tick.
- `default export`: the result of `defineSchedule({...})`:
  - `cron: "*/15 * * * *"`, `timezone: "UTC"`: runs every 15 minutes (the limit on Vercel Hobby).
  - `run({ to, waitUntil })`: the job itself. `to` is eve's handle for sending a message to an agent. `waitUntil` keeps background promises alive after `run` returns. It returns nothing.

## How it works

1. eve calls `run` on the cron tick and sets `now = new Date()`.
2. It selects up to 25 rows from `routine` (`packages/shared/src/routines.ts`) where `enabled = true`, `nextRunAt` is not null and `nextRunAt <= now` (lines 18-28).
3. For each row it runs a conditional `UPDATE` that sets `nextRunAt = nextRun(r, now)` only `WHERE id = r.id AND nextRunAt <= now`, with `RETURNING id` (lines 32-36). If no row comes back, another dispatcher already claimed it, so it skips the row. This is an optimistic claim, so a run starts only once even when ticks overlap. For a `once` routine, `nextRun` returns `null`, which stops it from being picked again.
4. For each claimed row it calls `startRun(to, r, "schedule")` (`apps/ai-agent/agent/lib/start-run.ts`) inside `waitUntil`, and does not await it. `startRun` creates the run row and chat (`createRun`), then sends the routine prompt to the `routines` agent. The run uses the user's identity (`neon-auth`, `mode: "full"`), the idempotency key `routine:<runId>` and the routine name as the title. Any error is caught and logged with `console.error`.

## Connections

- **Imports:** `nextRun` and the `routine` table from `@repo/shared/routines`; `and`, `eq`, `isNotNull` and `lte` from `drizzle-orm`; `defineSchedule` from `eve/schedules`; `db` from `apps/ai-agent/agent/lib/db`; `startRun` from `apps/ai-agent/agent/lib/start-run`.
- **Used by:** the eve runtime, which finds files under `agent/schedules/` and runs them on their cron (on Vercel Cron when deployed).
- **External services:** Neon Postgres (through Drizzle) and the eve agent runtime.

## Tech stack

TypeScript, the eve framework (schedules), Drizzle ORM on Postgres (Neon), and cron on Vercel.

## Code quality

**Strengths:** The file is short and does one job. The atomic "claim by conditional update" is the right way to avoid double runs without locks. It reuses the shared `nextRun` instead of copying schedule logic. Each start is isolated with `.catch`, so one failure does not stop the batch. The comments explain the 15-minute trade-off.

**Problems:**
- Lines 32-42: a failed start loses the run. `nextRunAt` moves forward before `startRun` runs. If `startRun` throws (a DB error in `createRun` or a send failure), the error is only logged (line 40) and that occurrence never runs or retries. Nothing records the failure for the user, unless `createRun` already wrote a row.
- Line 35: the claim `WHERE` does not check `enabled` again. If a user pauses a routine between the select and the update, one more run can still start. The window is small.
- Lines 18-28: there is no `orderBy(routine.nextRunAt)`. When more than 25 routines are due, the rows picked are arbitrary, so the oldest ones may wait for a later tick. Each tick is still bounded, so it drains in the end.
- The claim uses `nextRun(r, now)`. Missed occurrences (for example after downtime) collapse into a single run rather than catching up. This looks intended, but it is not documented.

**Rating: 4/5.** The logic is correct, small and safe against concurrent runs. One point is taken off because a failed start silently drops that run.

## Notes

- Runs can start up to 15 minutes after their set time. The header comment suggests `*/5` on Vercel Pro.
- At most 25 routines start per tick. With the product limit of 10 routines per user, a large user base could build a backlog.
- `startRun` is not awaited (fire and forget through `waitUntil`), so the schedule can finish before the runs are created.
