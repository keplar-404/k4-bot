# apps/ai-agent/agent/hooks/helpers.ts

A 13-line eve hook that frees a helper slot once a helper call ends. K4 lets at most 5 helper agents (`agent` tool calls) work at once in a chat. This hook does the release half of that limit: when an `agent` call settles in any way, its call id is removed from the "working" list in `agent/lib/helpers.ts`.

## Features

- **5.5 `agent` (helpers)**: starts up to 5 parallel copies of the agent.
- **11.3 Helper slot cap (5) freed on `call.settled`**: this file is the "freed on `call.settled`" part (FEATURES.md lists `lib/helpers.ts` and `hooks/helpers.ts`).

## What's inside

- **default export** `defineHook({ events: { "call.settled"(event, ctx) } })`
  - Input: the `call.settled` event (`event.data.callId`) and the hook context (`ctx.view`, the session view).
  - Looks the call up with the `call(ctx.view, callId)` selector. If the call's `name` is `"agent"`, it calls `helperDone(callId)`.
  - Output: none. It only changes state as a side effect.

## How it works

1. The model calls the built-in `agent` tool to start a helper.
2. The approval policy in `apps/ai-agent/agent/agent.ts` (lines 131-134) calls `helperSlot(ctx.callId)` from `apps/ai-agent/agent/lib/helpers.ts`. If 5 ids are already in the `k4.helpers.working` state, the call is denied. Otherwise the id is added to the list.
3. When the call ends (completed, failed, cancelled or denied), eve records `call.settled`, and this hook runs.
4. The hook reads the call's current observation from the session view. This is the pattern the eve docs recommend (`docs/concepts/session-views-and-selectors.md`: react to `call.settled`, then read `call(ctx.view, callId)`).
5. For `agent` calls, `helperDone` removes the id from the working list, which frees a slot for the next helper.

## Connections

- **Imports**: `call` from `eve/events` (session-view selector), `defineHook` from `eve/hooks`, `helperDone` from `../lib/helpers` (`apps/ai-agent/agent/lib/helpers.ts`).
- **Used by**: eve itself. Files in `agent/hooks/` are found and run by the framework. No code imports this file.
- **Paired with**: `agent/lib/helpers.ts` (state and `MAX_HELPERS = 1`, `MAX_ADMIN_HELPERS = 10` (Admin chat and groups)) and the approval policy in `agent/agent.ts`.
- **External services**: none.

## Tech stack

TypeScript, eve framework (hooks API, event selectors, and `defineState` session state through `lib/helpers.ts`).

## Code quality

- **Strengths**: very small and single-purpose. Uses the documented eve pattern (event plus selector) instead of keeping its own call table. Safe for calls that were never counted: `helperDone` filters, so removing an id that is not in the list does nothing (for example a call that the policy denied).
- **Problems**: no bugs seen in this file.
- **Rating: 5/5**. It does one thing, the documented way, with a clear header comment linking it to `lib/helpers.ts`.

## Notes

- The limit only works if `call.settled` for an `agent` call fires when the helper's work ends, not when the model gets its receipt. eve docs say an `agent` call "returns a receipt" and the result arrives later, but also say to "read outcomes from `call.settled`". FEATURES.md row 11.3 is still untested (⬜), so this timing should be checked in a real run: if `call.settled` fired at the receipt, slots would be freed right away and the cap would not limit anything.
- Only calls named exactly `"agent"` are counted. Follow-up calls that reach a running helper task by its `taskId` (if they use another tool name) are not counted or freed here, which is consistent with how `helperSlot` counts.
- The `call(...)` lookup uses `?.`, so an unknown call id is ignored safely.
