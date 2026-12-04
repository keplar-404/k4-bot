# Agent Architecture

## Purpose

The ai-agent app runs K4's conversational and tool-executing agent on the eve framework. It handles chat turns, tool calls, approvals, memory, connectors, computer/file/media operations, and scheduled routine runs.

## Core Components

| Component | Path | Responsibility |
|---|---|---|
| Agent definition | `apps/ai-agent/agent/agent.ts` | Model selection, reasoning, approval policy, limits/session behavior. |
| Chat channel | `apps/ai-agent/agent/channels/eve.ts` | Auth, session ownership, clientContext validation, reseed/history behavior. |
| Routine channel/schedule | `apps/ai-agent/agent/channels/routines.ts`, `agent/schedules/routines.ts`, `agent/lib/start-run.ts` | Scheduled/unattended run dispatch and execution. |
| Instructions | `agent/instructions.md`, `agent/instructions/*.ts`, `agent/instructions/subagents.md` | Static and dynamic system instructions (MCP/skills/routines in `.ts`; helpers in `subagents.md`). |
| Tools | `agent/tools/*.ts` | User-facing and internal tool capabilities. |
| Hooks | `agent/hooks/*.ts` | Event persistence, helper slot cleanup, routine run bookkeeping. |
| Memory | `agent/memory/profile.ts` | Per-user profile memory recall/update behavior. |
| Lib helpers | `agent/lib/*.ts` | Mode/owner/db/files/media/computer/browser/page-text/routine/routine-notes/start-run/skills/providers/helpers (slot counter) helpers. |

## Execution Flow

```mermaid
sequenceDiagram
	participant W as Web/Eve Client
	participant C as Channel
	participant A as Agent
	participant T as Tool
	participant D as DB/R2/E2B/External

	W->>C: message + clientContext + bearer
	C->>C: verify auth, ownership, rate/context validation
	C->>A: start/resume turn
	A->>A: resolve model/mode/instructions/memory
	A->>T: tool call (policy-gated)
	T->>D: external/system operation
	D-->>T: result
	T-->>A: tool output
	A-->>W: streamed events
	A->>D: hooks persist events/state
```

## Modes and Approval Model

| Mode | Intended behavior | Status/caveats |
|---|---|---|
| Ask | User approval before actions that change things / sensitive operations | Implemented; some tool-policy edge cases documented as suspected bugs. |
| Plan | Read/planning-oriented; mutating tools hidden/denied | Implemented; relies on tool wrappers and approval backstop. |
| Full | Runs without normal approval prompts | Implemented; destructive actions still require care by policy/docs. |

Routine runs add an unattended safety gate (`routineGate`/`needsUser`) that forces draft approvals for risky/send-like actions.

## Tool Domains

- **General:** `web_search` (Firecrawl; `agent/tools/web_search.ts`), `web_fetch` (eve built-in), ask_question, time, calculate.
- **Computer:** browser/app/computer_shell/computer_browser/computer_app.
- **Files/media:** view/download/share/delete, media generation, video workflow.
- **Skills:** find/load/read/search skill files.
- **Connectors:** connect_app, Composio app tools, use_connector.
- **Routines:** routine, request_approval, routine_steps, routine_auto_ok.
- **Subagents/helpers:** `agent` (`agent/tools/agent.ts` re-exports eve's built-in `eve/tools/agent`). A helper is a copy of the agent with the same instructions, tools and auth (so the same mode and approvals), its own session and an empty conversation. At most `MAX_HELPERS = 1`, `MAX_ADMIN_HELPERS = 10` (Admin chat and groups) helpers work at once per chat (`agent/lib/helpers.ts`; `subagents.md` tells the model the same). The approval policy in `agent/agent.ts` calls `helperSlot(callId)` for the `agent` tool and denies a sixth call with a reason telling the model to wait with `eve__task_wait` or cancel one; the slot is counted in eve state and freed by `agent/hooks/helpers.ts` on `call.settled` of an `agent` call. The check runs after the routine gate and the Plan-mode denial. eve's own limit is 32 tasks (per the code comment). Helpers cannot use `share_file`/`download_file` and exchange files in `/home/shared` (`subagents.md`).
- **Disabled:** `bash`, `read_file`, `write_file`, `edit_file` are `disableTool()` stubs (no sandbox shell/file tools); `web_fetch` is eve's built-in (allowed in Plan mode).

## Persistence & State

- Eve stream events are persisted to `agent_event` through hooks (batching/flush behavior documented in feature docs).
- Chat/session linkage is stored in `chat`.
- Memory/profile stored in `agent_memory`.
- Routine/run/approval state stored in routine tables.

## Known Risks / Unknowns

- Eve runtime internals (approval option semantics, compaction details, schedule hosting) are partially external to repo code.
- Prompt injection through external tool/web/content outputs remains a model-level and application-boundary risk.
- Routine classifier gaps and timeout double-run behavior are documented suspected bugs.
- Unit tests live in `apps/ai-agent/test/` (`bun test`); see [../testing/README.md](../testing/README.md).
