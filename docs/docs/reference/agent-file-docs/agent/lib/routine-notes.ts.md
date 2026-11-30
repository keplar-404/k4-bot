# apps/ai-agent/agent/lib/routine-notes.ts

A small factory that builds a routine-only eve tool. The tool replaces one text "note" stored on a routine: either its saved steps (`steps`) or its "no approval needed for" list (`autoOk`). The tool is offered to the model only when the current session is a routine run.

## Features

- **9.4 Edit routine, saved "Steps that worked", "No approval needed for"**: this file writes the two fields that the edit panel shows and lets the user edit.
- **5.27 `routine_steps`, `routine_auto_ok`**: both tools are built with this factory.
- Supports **9.10 Run status ... notes saved at the end**: the model saves notes during a run so the next run can reuse them.

## What's inside

### `notesTool(field, description)` (export)

- **Inputs**
  - `field`: `"steps" | "autoOk"`, the `routine` table column to overwrite.
  - `description`: the tool description the model sees.
- **Output**: an eve dynamic tool (`defineDynamic`). Each time eve asks for it, it resolves to:
  - `null` (tool hidden) when there is no current turn, or when the session is not a routine run.
  - Otherwise a `defineTool` with:
    - **Input schema**: `{ text: string }`, 1 to `MAX_NOTES` (2000) characters.
    - **Execute**: sets `routine[field] = text` for the row whose `id` is the run's routine and whose `userId` is the run's user, clears the cached run answer for this session, and returns `{ saved: true }`.

## How it works

1. eve resolves the dynamic tool for a turn. If `ctx.turn` is missing, it returns `null` (line 12).
2. It calls `routineRunOf(ctx.session)` from `apps/ai-agent/agent/lib/routine.ts`, wrapped in `ctx.memo` under the key `routine:<turn id>`, so the lookup runs once per turn (lines 13-15). `routineRunOf` has its own 60-second per-session cache. It finds the run by the `routineRun` auth attribute (scheduled runs) or by session id (browser-started runs), and returns it only if the run belongs to the signed-in app user.
3. No run: returns `null`, so the model never sees the tool outside routine runs (line 16).
4. A run: returns the tool. When the model calls it, it runs a Drizzle `UPDATE routine SET <field> = text WHERE id = ... AND user_id = ...` through `db()` from `apps/ai-agent/agent/lib/db.ts` (lines 21-29).
5. It calls `forgetRoutineRun(ctx.session.id)` so the next `routineRunOf` call reads fresh notes from the database (line 30), and returns `{ saved: true }`.

## Connections

- **Imports**
  - `@repo/shared/routines` (`packages/shared/src/routines.ts`): the `routine` Drizzle table and `MAX_NOTES = 2000`.
  - `./db`: the agent's database client `db()`.
  - `./routine`: `routineRunOf` (is this a routine run, and which one) and `forgetRoutineRun` (cache clear).
  - `eve/tools`: `defineDynamic`, `defineTool`.
  - `drizzle-orm`: `and`, `eq`. `zod`: input schema.
- **Used by**
  - `apps/ai-agent/agent/tools/routine_steps.ts`: `notesTool("steps", ...)`.
  - `apps/ai-agent/agent/tools/routine_auto_ok.ts`: `notesTool("autoOk", ...)`.
- **External services**: the Postgres database behind `db()`.

## Tech stack

TypeScript, eve framework tools (`defineDynamic`, `defineTool`, `ctx.memo`), Drizzle ORM, Zod.

## Code quality

**Strengths**
- Very small and focused; one factory serves both tools, so they cannot drift apart.
- Safe by design: the tool only exists in routine runs, and the update is scoped by both routine id and the run's user id (lines 26-27).
- Input length is capped with the shared `MAX_NOTES` constant, matching what the UI allows.
- Clears the run cache after writing so later reads see the new notes.

**Problems**
- Line 31: always returns `{ saved: true }`, even if the update matched no row (for example the routine was deleted during the run). The model would believe the notes were saved. Minor.
- Line 13: the memo key `routine:<turn id>` is generic. If another dynamic tool uses the same key for a different value, they would share the cached result. Today it matches the same `routineRunOf` value, so this is only a thing to watch.

**Rating: 4/5.** Clean, short and correctly scoped; it only loses a point for reporting success without checking the update result.

## Notes

- The tool replaces the whole field; it never appends. The descriptions in the two tool files tell the model this.
- `autoOk` is guidance only. Sending, posting, merging and deleting are still blocked by `routineGate` in `apps/ai-agent/agent/lib/routine.ts`, whatever this list says.
- Within one turn, `ctx.memo` keeps the run found at the start, so a second call in the same turn still uses the same routine id (fine, since only the id and user id are used).
