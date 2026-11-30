# apps/ai-agent/agent/tools/routine.ts

Lets the agent in a normal chat create a routine (same fields as the web form) or start a test run.

## Input

`action`: `create` | `run_test`. For `create`: `name` (max 60), `instructions` (max 4000), `startAt` (`YYYY-MM-DDTHH:mm`), `repeat` (once/daily/weekdays/weekly/monthly), `timezone` (IANA). For `run_test`: `routineId` (uuid).

## Behavior

- `create` checks the required fields, enforces `MAX_ROUTINES` (10 per user), computes `nextRunAt` with `nextRun`, inserts a `user_routine` row and returns `{created, routineId, nextRunAt, page}`.
- `run_test` loads the user's routine and calls `startRun(ctx.to, routine, "agent")`, returning the run page path.
- Dynamic: hidden in routine runs (a run never makes routines) and in Plan mode. Shares the per-turn memo key `routine:<turnId>` with the routine-only tools.
- The description tells the agent to confirm time and repeat with the user first.

## Connections

- `@repo/shared/routines`, `lib/start-run.ts`, `lib/routine.ts`, `lib/db.ts`, `lib/mode.ts`.

## Notes

- Steps and auto-OK notes are written only inside routine runs (`routine_steps`, `routine_auto_ok`).
