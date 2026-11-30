# apps/ai-agent/agent/tools/routine_steps.ts

Routines only: saves the numbered steps that made the routine succeed. Built with `notesTool("steps", ...)` from `lib/routine-notes.ts`.

## Input

`text` (1 to `MAX_NOTES` = 2000 chars).

## Behavior

- Offered only during a routine run; hidden otherwise.
- Replaces the routine's `steps` column for that routine and user, clears the cached run lookup (`forgetRoutineRun`), and returns `{saved: true}`.
- The user can see and edit the notes in the Edit routine panel. Should be short and contain no secrets or personal data.

## Connections

- `lib/routine-notes.ts`, `lib/routine.ts`, `@repo/shared/routines`.

## Notes

- Notes are hints for the next run, never rules.
