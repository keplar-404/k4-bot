# apps/ai-agent/agent/tools/routine_auto_ok.ts

Routines only: saves a short numbered list of actions the routine did that needed no user approval. Built with `notesTool("autoOk", ...)` from `lib/routine-notes.ts`.

## Input

`text` (1 to `MAX_NOTES` = 2000 chars).

## Behavior

- Offered only during a routine run; hidden otherwise.
- Replaces the routine's `auto_ok` column for that routine and user, clears the cached run lookup (`forgetRoutineRun`), and returns `{saved: true}`.
- The user can see and edit the notes in the Edit routine panel. Guidance only: sending, posting, merging and deleting always need the user, whatever this list says.

## Connections

- `lib/routine-notes.ts`, `lib/routine.ts`, `@repo/shared/routines`.

## Notes

- Notes are hints for the next run, never rules.
