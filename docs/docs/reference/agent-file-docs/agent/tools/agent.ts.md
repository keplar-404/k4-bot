# apps/ai-agent/agent/tools/agent.ts

A one-line re-export that keeps eve's built-in `agent` tool on the K4 agent. With this tool the main agent can start "helpers": copies of itself that each work on one task in parallel and send their reply back later in the same turn. The file has no logic of its own. The slot limit and approvals are added in other files.

## Features

- **5.5 `agent` (helpers)**: starts up to 5 parallel copies of the agent. This file adds the tool, and `agent/lib/helpers.ts` sets the cap.
- Supports **6.2** (each helper gets its own Linux user and desktop through `agentName`) and **11.3** (a helper's slot is freed on `call.settled`), since those act on calls to this tool.

## What's inside

| Export | What it is |
|---|---|
| `default` | eve's built-in `agent` tool, re-exported from `eve/tools/agent`. Input `{ message, taskId? }`: `message` starts a new copy of the root agent, and `taskId` continues an existing one. It runs as a task, so the caller gets a receipt at once and the helper's result arrives later as a `<task_result>` message (the model can wait with `eve__task_wait` or stop it with `eve__task_cancel`). |

## How it works

1. eve finds tools by file name, so this file registers the tool named `agent` (eve docs: Subagents > The built-in `agent` tool). Per those docs, re-exporting `eve/tools/agent` from this path keeps the built-in tool. Putting your own tool or `disableTool()` here would replace or remove it.
2. When the model calls `agent`, the approval policy in `apps/ai-agent/agent/agent.ts` (around lines 131-134) calls `helperSlot(ctx.callId)` from `apps/ai-agent/agent/lib/helpers.ts`. When 5 helpers are already working, the call is denied with a message telling the model to wait or cancel one. The general mode rules there (plan mode denies `agent`, since it is not in the plan-mode tool list) still apply.
3. eve starts a copy of the root agent with the same instructions, tools (except `agent`), connections, auth and sandbox, but an empty conversation and state.
4. When the call ends in any way, `apps/ai-agent/agent/hooks/helpers.ts` sees the `call.settled` event for a call named `agent` and calls `helperDone` to free the slot.
5. `apps/ai-agent/agent/tools/routine.ts` and `apps/ai-agent/agent/lib/start-run.ts` also refer to the `agent` tool or name. That code is not covered here.

## Connections

- **Imports:** `eve/tools/agent` (eve framework).
- **Used by:** eve's tool discovery under `agent/tools/`. The tool name is checked in `agent/agent.ts` (approval policy) and `agent/hooks/helpers.ts` (slot release), and the slot logic is in `agent/lib/helpers.ts`.
- **External services:** none directly. Helpers use the same model provider and sandbox as the main agent.

## Tech stack

TypeScript (ES module re-export) and the eve agent framework's built-in tools.

## Code quality

- **Strengths:** This is the documented way to keep the built-in tool, with no reverse-engineering. The header comment explains what a helper inherits and how results arrive.
- **Problems:** No bugs. The comment's "this agent's ... tools" is slightly loose: per the eve docs, a copy gets every tool except `agent` itself, so helpers cannot start their own helpers.
- **Rating: 5/5.** A minimal, correct re-export that follows the documented pattern.

## Notes

- Only the root session has `agent`. Helpers and declared subagents cannot call it.
- The 5-helper cap is K4's own limit (eve allows 32 tasks), and it lives in `lib/helpers.ts`, not here.
- FEATURES.md 5.5 lists a known gap: helpers cannot save media or files. Per FEATURES.md 5.17, speech output also does not work in a helper.
- To let the model choose a helper's model, eve allows exporting `agent({ models })` here instead of the plain re-export. This file does not do that.
