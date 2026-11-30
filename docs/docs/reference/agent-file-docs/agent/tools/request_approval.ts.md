# apps/ai-agent/agent/tools/request_approval.ts

Routines only: saves a draft that needs the user (send an email, post, merge, delete, pay) to the routine's "Need your attention" list instead of doing it.

## Input

`title` (max 120), `summary` (max 200), `preview` (max 8000, exactly what the user will see), optional `action` `{tool: COMPOSIO_SLUG, arguments}`.

## Behavior

- Only offered during a routine run (`routineRunOf(ctx.session)`); hidden otherwise.
- Refuses when 20 drafts are already pending for the run (`MAX_PENDING`).
- Inserts a `user_routine_approval` row (status `pending`) and sets the run status to `needs_you`. Returns `{saved: true, note}` telling the agent not to do the action itself.
- With `action`, the user's Approve runs exactly that Composio tool and arguments once; without it, Approve opens the run's chat.

## Connections

- `@repo/shared/routines` (`routineApproval`, `routineRun`), `lib/routine.ts`, `lib/db.ts`.
- Gate and approval rules: [../../../../features/routines-scheduling.md](../../../../features/routines-scheduling.md). Approvals expire after 7 days (`APPROVAL_TTL_MS`).

## Notes

- The gate that forces user approval for risky tools uses a regex with known gaps (suspected bug, see the routines doc).
