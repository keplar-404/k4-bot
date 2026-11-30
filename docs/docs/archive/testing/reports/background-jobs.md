> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

﻿# background-jobs test report (nothing was run)

## 1. Docs read
docs/features/feature-index-legacy.md, docs/features/routines-and-scheduling.md (whole), TESTING.md. Not read in full: docs/features/e2b-computer-infrastructure.md and agent-core-chat-runtime.md (and docs/audits/ai-agent-audit.md) beyond the sweep source and its header comments plus the index summary of them; the sweep behavior was derived from `packages/shared/src/agent-users.ts` and `computer.ts` directly.
Source read: agent/schedules/routines.ts, agent/lib/start-run.ts, agent/lib/db.ts, shared routines.ts (tables, createRun), shared time.ts, shared agent-users.ts, computer.ts (userDesktop).

## 2. Features -> test files
| Feature | Doc | Source | Test file | Types |
|---|---|---|---|---|
| 15-min dispatcher: cron, due selection, batch cap, claim lock, missed runs, TZ, failures | 08 §4, §11 | apps/ai-agent/agent/schedules/routines.ts, lib/start-run.ts, shared createRun | apps/ai-agent/test/jobs/routine-dispatcher.test.ts | unit/integration |
| Agent-user sweep + hourly throttle | 01/04 cleanup, index §3 | packages/shared/src/agent-users.ts | packages/shared/test/jobs/agent-user-sweep.test.ts | unit |

## 3. Test inventory
- routine-dispatcher.test.ts (~28 tests): schedule cron/UTC; due selection (enabled/null/future/exact-now); real due and claim WHERE rendered with PgDialect (enabled, not null, `<= now`, id, limit 25); batch cap 25 then remaining 5 next tick; claim advances nextRunAt; no double start on second tick, rival claim between select and update, two overlapping dispatchers; once -> null; one catch-up run after long outage; late by <15 min; Dhaka, New York spring DST, weekdays Fri->Mon (via fake clock); send payload (owner principal, Full mode, tz, idempotencyKey, routineRun, title, local-time context, createRun rows, trigger 'schedule'); failures (failed start logged, others proceed, no retry, waitUntil promise never rejects, createRun failure, select failure rejects, failing claim isolation).
- agent-user-sweep.test.ts (~11 tests): keep list from chat sessions + helpers, 30-minute grace command, both driver row shapes, empty chats, script safety guards, failure propagation, sessionTree, maybeSweep once-per-hour per user with fake clock, hourly re-run, per-user throttle, failing sweep logged and still throttled.

## 4. Fixtures/mocks
`apps/ai-agent/test/_support/background-jobs-fakes.ts`: FakeRoutineDb / FakeExecuteDb (applies the due predicate itself, atomic claim, hooks to simulate rival dispatcher and errors), `dbHolder`, `fakeTo`, `makeRoutine`, `renderWhere` (PgDialect). Uses mock.module for `eve/schedules`, `channels/routines`, `lib/db`. Uses test-kit `setTestEnv`, `fakeSandbox`.

## 5. Mismatches / suspected bugs
- SUSPECTED-BUG: the claim `update` is not in a try/catch; one throwing claim aborts the whole tick (test "a failing claim for one routine does not block the others" asserts isolation and will fail if that is the case).
- Documented (asserted as current behavior): no retry for a failed start; next_run_at advanced before start; one catch-up run only; batch of 25 per tick.
- Orphaned `running` run rows (createRun succeeded, send failed) and no sweeper: not asserted, only noted in doc 08.
- Hourly throttle in maybeSweep is set before the sweep, so a failed sweep is not retried for an hour (asserted).

## 6. Gaps
- `userDesktop` triggering `maybeSweep` after ensureStream (computer.ts:271) is untested: needs faking `@e2b/desktop` and `e2b` plus ensureStream commands; belongs with the e2b-computer agent.
- The fake Db applies predicates itself; real SQL semantics are only checked through rendered WHERE text.
- Fake setSystemTime does not affect Intl; fine as zone math is date-argument based.
- No Vercel cron config / eve schedule hosting tests (unknown framework behavior). removeChatUsers (needs computerOn) not covered. Mock.module is process-global: other files mocking `lib/db` or `eve/schedules` differently could interfere.
- Hook `routine-runs.ts` completion / stuck-run behavior belongs to workflow-routines.

## 7. Requests to coordinator
- Optionally promote `FakeRoutineDb`-style drizzle chain fakes to test-kit.
- Confirm `packages/shared` bunfig/test glob picks up `test/jobs/**` and that `@repo/test-kit` resolves from apps/ai-agent and packages/shared (not verified).


