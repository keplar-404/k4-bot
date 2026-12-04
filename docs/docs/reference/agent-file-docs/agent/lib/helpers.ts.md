# apps/ai-agent/agent/lib/helpers.ts

A small module that limits how many helper agents (`agent` tool calls) can work at the same time in one chat. It holds the IDs of the helper calls that are running in eve session state. The approval policy uses it to turn down a new helper once 5 are already running.

## Features

- **5.5 `agent` (helpers)**: enforces the "up to 5 parallel copies" limit.
- **11.3 Helper slot cap (5) freed on `call.settled`**: this file holds the slots. `hooks/helpers.ts` frees them.

## What's inside

| Export | Kind | What it does |
|---|---|---|
| `MAX_HELPERS` / `MAX_ADMIN_HELPERS` | `const number` = `1` / `10` | The most `agent` calls that may run at once: 1 in a normal chat, 10 in the Admin chat or a group (chosen in `agent.ts`). `takeSlot` is the pure check, tested in `test/helpers.test.ts`. This is lower than eve's own limit of 32 tasks. |
| `helperSlot(callId: string)` | function → `string \| undefined` | Tries to take a slot for the call with ID `callId`. It returns `undefined` when the call may run: either the call already has a slot, or there was a free slot and the call now holds it. It returns a denial message when `MAX_HELPERS` calls are already working. The message tells the model to wait with `eve__task_wait` or to cancel a helper first. |
| `helperDone(callId: string)` | function → `void` | Gives back the slot held by `callId`. It removes the ID from the list and does nothing if the ID is not there. |

Not exported: `working`, a `defineState<string[]>` with the key `"k4.helpers.working"` and an empty list as its default. It is the list of call IDs that hold a slot, and it is kept per session.

## How it works

1. The model calls the `agent` tool. eve then runs the approval policy in `apps/ai-agent/agent/agent.ts` (lines 118–144).
2. The policy checks the routine gate and the Plan-mode rules first. For `toolName === "agent"` it then calls `helperSlot(ctx.callId)` (line 132).
3. `helperSlot` reads `working`:
   - If the call ID is already in the list, it allows the call. eve can run the policy twice for one call (a recheck), so the same call never takes two slots.
   - If 5 or more IDs are in the list, it returns the denial message. The policy passes it back as `{ type: "denied", reason }`.
   - Otherwise it adds the ID to the list and allows the call.
4. When the call ends in any way (it finishes, fails or is cancelled), `apps/ai-agent/agent/hooks/helpers.ts` handles the `call.settled` event. It checks that the call's name is `"agent"` and calls `helperDone(callId)`, which frees the slot.

The list is kept in state, not worked out from the session's call history, because the approval policy has no session view (see the file's header comment).

## Connections

- **Imports:** `defineState` from `eve/context`.
- **Used by:** `apps/ai-agent/agent/agent.ts` (uses `helperSlot`) and `apps/ai-agent/agent/hooks/helpers.ts` (uses `helperDone`). Nothing else imports `MAX_HELPERS`.
- **External services:** none. eve's state system stores the list.

## Tech stack

TypeScript, eve framework (`eve/context` state API). It reads `eve__task_wait` by name only in the user-facing message.

## Code quality

**Strengths**
- Small and focused, with a header comment that explains why it is built this way: no session view, and the policy can run twice.
- The recheck case is handled safely (line 15).
- `update` uses new arrays and does not change the old one.

**Problems / things to watch**
- Lines 18 and 23: the check and the update are separate steps (`get`, then `update`). This is fine if eve runs the policy calls of one session one at a time. If several `agent` calls in one step are checked at the same time, they could all read the same count and go past the limit. I did not check this in the eve docs.
- A slot comes back only through the `call.settled` hook. A call that took a slot but never settles would keep it. For example, the session might end, or a later step might deny the call without eve sending `call.settled` for it. Right now no later rule in `agent.ts` blocks `agent` calls (`agent` is not in `WRITE_TOOLS`), so this cannot happen today.
- Line 17: the message names `eve__task_wait`, so it breaks if eve renames that tool.

**Rating: 4/5.** The code is small, clear and correct for its job. It depends on the hook to free slots, and it may not hold the limit when several calls are checked at once.

## Notes

- The limit is per chat session, not per user.
- FEATURES.md 11.3 marks the slot cap as not yet verified (⬜).
