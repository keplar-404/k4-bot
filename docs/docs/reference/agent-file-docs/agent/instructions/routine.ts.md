# apps/ai-agent/agent/instructions/routine.ts

A dynamic eve instruction that only switches on when the current chat is a **routine run**. It tells the model that nobody may be watching, that sends, posts and deletes must go through `request_approval`, and it adds the routine's saved "steps that worked" and "no approval needed" notes. In any other chat it adds nothing.

## Features

- **9. Routines**: unattended routine runs (9.5 test runs, 9.6 scheduled runs, 9.7 run chats).
- **9.4** Saved "Steps that worked" / "No approval needed for": these notes go into the prompt here.
- **9.8 Routine gate**: the prompt-side half of the gate (the code-side half is `routineGate` in `apps/ai-agent/agent/lib/routine.ts`). It also covers browser and desktop actions, which the code gate cannot inspect.
- **5.27** `request_approval`, `routine_steps`, `routine_auto_ok`: tells the model when to call these routine-only tools.

## What's inside

- **default export**: `defineDynamic(async (ctx) => ...)`. It is resolved on every model turn.
  - Input: eve's dynamic context (`ctx.turn`, `ctx.session`, `ctx.memo`).
  - Output: `null` (no extra instructions) or `defineInstructions({ content })` with the routine prompt.
- The prompt text has these parts:
  1. The routine's name, plus "never wait for the user, never ask questions".
  2. The approval rule: before any action that sends, posts, publishes, replies, merges, deletes or pays, call `request_approval` with a preview. For app actions it passes the exact Composio tool slug and arguments.
  3. `routine.steps` as non-binding notes, or "No saved steps yet: work it out."
  4. `routine.autoOk` (actions that need no approval), or an empty string.
  5. On success, if the steps changed: call `routine_steps` and `routine_auto_ok`. Never put secrets or personal data in them.

## How it works

1. If there is no `ctx.turn` (for example, eve resolves instructions outside a turn), it returns `null`.
2. It calls `routineRunOf(ctx.session)` from `apps/ai-agent/agent/lib/routine.ts`, wrapped in `ctx.memo("routine:<turnId>")`, so it runs at most once per turn. `routineRunOf` has its own 60-second cache per session. It reads the run from the `routineRun` auth attribute (`runById`) for scheduled runs, or by session id (`runOfSession`) for runs started from the browser. Both queries are in `packages/shared/src/routines.ts`. It only returns a run that belongs to the session's user, as plain JSON.
3. If nothing is found, it returns `null`. Otherwise it builds the prompt from `found.routine` (`name`, `steps`, `autoOk`, which are columns of the `user_routine` table).
4. Other parts work alongside this prompt:
   - `routineGate` denies gated Composio calls in code.
   - `apps/ai-agent/agent/tools/request_approval.ts` saves drafts.
   - `apps/ai-agent/agent/lib/routine-notes.ts` provides the `routine_steps` / `routine_auto_ok` tools.
   - `apps/ai-agent/agent/hooks/routine-runs.ts` asks for any notes still missing when the run ends.

## Connections

- Imports: `defineDynamic`, `defineInstructions` from `eve/instructions`; `routineRunOf` from `../lib/routine`.
- Used by: eve directly. Files under `agent/instructions/` are picked up by convention, and nothing imports this file.
- External services: Postgres (through `routineRunOf` → drizzle queries). The prompt refers to Composio tool slugs.

## Tech stack

TypeScript, the eve framework (dynamic instructions, `ctx.memo`), drizzle/Postgres indirectly.

## Code quality

- Strengths:
  - Small, with one job.
  - Lookups are cheap: memoised per turn, with a per-session TTL cache underneath.
  - Does nothing outside routine runs.
  - Clear rules for unattended runs.
  - Combined with a hard gate in code, so it does not rely on the prompt alone.
- Problems:
  - Line 14: the user-supplied `r.name` goes into the prompt as-is inside quotes. A name with quotes or instruction-like text could change the prompt. This is low risk because it is the user's own data.
  - Line 20: when `autoOk` is empty, the template leaves an empty paragraph (extra blank lines). Only cosmetic.
  - The approval rule depends on the model following it for browser and desktop actions. Only Composio and `use_connector` calls are enforced in code.
- Rating: **4/5**. Clean and correct for its size. The only issues are unescaped user text in the prompt and the soft (prompt-only) enforcement for actions the code gate cannot see.

## Notes

- The `routineRunOf` cache lasts 60 s. After notes change, `forgetRoutineRun` must be called, or a later turn may show stale steps. Per-turn memo only avoids repeat calls within one turn.
- The notes are capped at 2000 characters each (`MAX_NOTES` in `packages/shared/src/routines.ts`), which limits how much this file adds to the prompt.
- The list of action words (sends, posts, merges, ...) is separate from `needsUser` in shared code. Keep the two in step (FEATURES 9.8 notes that the code gate misses some slugs).
