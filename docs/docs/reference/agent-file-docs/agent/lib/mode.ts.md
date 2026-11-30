# apps/ai-agent/agent/lib/mode.ts

A small helper module that reads the chat's mode (Ask, Plan or Full) from the eve session, and gives tools a one-line way to hide themselves in Plan mode. Any missing or unknown mode counts as Ask, the safe default, and never as Full.

## Features

- **3.5 Mode Ask**: `modeOf` returns `"ask"` by default. `agent.ts` uses it to require approval for writes.
- **3.6 Mode Plan**: `notInPlan` hides every wrapped tool, so the model sees only web reading, skills and math.
- **3.7 Mode Full**: `modeOf` returns `"full"` only when the session says exactly `"full"`.

## What's inside

| Name | Kind | Input | Output |
|---|---|---|---|
| `Session` (line 5) | local type, not exported | - | The minimal shape it reads: `auth.current?.attributes` (a record, nullable). |
| `MODES` (line 9) | local const | - | `["ask", "plan", "full"] as const`. |
| `modeOf(session)` (line 12) | exported function | A session-like object | `"ask" \| "plan" \| "full"`. It is the matching value in `MODES` for `session.auth.current?.attributes.mode`, otherwise `"ask"`. The match is exact, so `"FULL"` gives `"ask"`. |
| `notInPlan(tool)` (line 16) | exported curried generic | A tool definition `T` | A function `(ctx: { session }) => T \| null` for `defineDynamic`. It returns `null` in Plan mode and the tool in any other mode. |

## How it works

1. The web picker sends `mode` in the client context. `apps/ai-agent/agent/channels/eve.ts` checks it against its own copy of `MODES` (line 16, line 181) and stores it in the turn's auth attributes.
2. For each turn, eve resolves dynamic tools. Each tool file in `apps/ai-agent/agent/tools/*.ts` (app, browser, computer_*, connect_app, delete_file, download_file, media, share_file, use_connector, video, view_file) exports `defineDynamic(notInPlan(tool))`. In Plan mode the tool resolves to `null`, so the model never sees it. `tools/routine.ts` (line 92) calls `notInPlan(tool)(ctx)` inside its own dynamic resolver.
3. Other dynamic parts call `modeOf` directly and return `null` in Plan mode: `connections/apps.ts` (line 11), `instructions/mcp.ts` (line 14) and `memory/profile.ts` (line 44).
4. `apps/ai-agent/agent/agent.ts` (line 123) calls `modeOf` in its `approval` policy. Plan denies any tool outside `PLAN_TOOLS` as a backstop. Ask asks for approval before writes, `computer_*` tools and Composio executes.

## Connections

- **Imports**: none.
- **Used by**: `agent/agent.ts`, `agent/connections/apps.ts`, `agent/instructions/mcp.ts`, `agent/memory/profile.ts`, 13 files in `agent/tools/`.
- **External services**: none. It follows the eve `defineDynamic` pattern (eve docs: dynamic-configuration).

## Tech stack

TypeScript (const tuple, generics, optional chaining). The eve framework's session and dynamic-definition contract.

## Code quality

**Strengths**
- Fails safe: anything unexpected becomes Ask, never Full (line 13).
- It uses a narrow structural `Session` type, so it works without eve.
- One helper keeps the Plan-hiding rule the same in every tool file.

**Problems**
- `MODES` (line 9) is duplicated in `channels/eve.ts` (line 16). If someone adds a mode in one place and not the other, the two files drift apart. A shared export would fix this.
- `Session` (line 5) is not exported, and `modeOf` has no explicit return type. Callers get the inferred union, which works, but the mode type has no name to import.
- No bugs seen.

**Rating: 5/5.** Tiny, correct, and safe by default.

## Notes

- Hiding tools only shapes what the model sees. The real enforcement is the `approval` denial in `agent.ts`.
- FEATURES.md 3.5 says the `routine` tool runs with no approval in Ask. That gap is in `agent.ts`/`tools/routine.ts`, not in this file.
- The mode check is case-sensitive by design.
