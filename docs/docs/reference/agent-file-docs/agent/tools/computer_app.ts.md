# apps/ai-agent/agent/tools/computer_app.ts

The `computer_app` eve tool: a thin, low-level pass-through that lets the agent call any single Cua Driver tool (for example `list_windows`, `get_window_state`, `click`, `type_text`) on the user's cloud computer. It works through the accessibility tree and background input rather than screenshots. The tool is hidden in Plan mode, and only one desktop step runs at a time per agent.

## Features

- **Cloud computer / desktop apps**: FEATURES.md row 5.10 `computer_app`, "Advanced raw Cua Driver calls". The friendlier everyday tool is row 5.7 `app` (`apps/ai-agent/agent/tools/app.ts`), which is built on the same driver. `computer_app` covers everything `app` does not.
- **Chat modes**: Plan / Ask / Full gating through `notInPlan`.

## What's inside

- **`tool`** (not exported), from `defineTool`:
  - `description`: tells the model what the tool is for, to load the `cua-driver` skill first, that steps run one at a time, and that the user is watching live.
  - `inputSchema` (zod):
    - `tool`: a string matching `^[a-z][a-z0-9_]{1,63}$`, which is the Cua Driver tool name.
    - `args`: `Record<string, unknown>`, default `{}`, which holds the driver tool's JSON arguments.
  - `label.start`: shows `Desktop: <tool>` in the UI while the call runs.
  - `execute({ tool, args }, ctx)`: builds the driver input, runs it on the computer and returns the result of `onComputer`. That result is `{ exitCode, stdout, stderr }`, with stdout and stderr trimmed to their last 12,000 and 4,000 characters.
- **Default export**: `defineDynamic(notInPlan(tool))`. It gives the tool in Ask and Full modes and `null` in Plan mode, so the model never sees it there.

## How it works

1. The model calls `computer_app` with a driver tool name and its arguments.
2. `execute` builds `input = { session: "k4-<eve session id>", ...args }`. Using one driver session per chat keeps element tokens from one read valid for the next call, and keeps parallel chats apart. `app.ts` uses the same `k4-<id>` name through `K4_SESSION`, so the two tools share driver state.
3. For `get_window_state` it sets `include_screenshot` to `false` unless the caller set it. Screenshots can't reach the model through this path, and the tree is what the model needs.
4. It wraps the command `cua-driver call <tool>` in `oneAtATime` (`apps/ai-agent/agent/lib/computer.ts`). That is a `flock -w 30` on `/tmp/k4-app-$USER.lock`. If the lock is still held after 30 s, the call exits with code 75 and the message "Another desktop step of yours is still running".
5. `onComputer` (`lib/computer.ts`) resolves the signed-in user (it throws "Sign in to use your computer." when no one is signed in) and calls `runOnComputer` (`packages/shared/src/computer.ts`). `runOnComputer` writes a script that feeds the JSON input in as a heredoc on stdin. It runs the script as the chat's own Linux user on the E2B desktop, with a 120 s timeout and the abort signal from eve. A non-zero exit comes back as output rather than as an error, so the model can read it and retry.

## Connections

- **Imports**: `eve/tools` (`defineTool`, `defineDynamic`), `zod`, `../lib/computer` (`onComputer`, `oneAtATime`), `../lib/mode` (`notInPlan`).
- **Used by**: eve auto-discovers files in `agent/tools/`. The `cua-driver` skill (`apps/ai-agent/agent/skills/cua-driver/SKILL.md`) tells the model to use `computer_app` for driver calls.
- **Siblings**: `tools/app.ts` (the simpler app tool) and the other `computer_*` tools, which share `onComputer`.
- **External**: the E2B Desktop sandbox (the user's cloud computer) and the Cua Driver CLI/daemon on that computer.

## Tech stack

TypeScript, the eve tool API (`defineTool`, `defineDynamic`), zod, E2B Desktop (indirectly), Cua Driver, and bash `flock` (through `oneAtATime`).

## Code quality

- **Strengths**:
  - The file is very small and clear, and the comments explain why each choice was made.
  - The regex on the tool name (line 14) makes it safe to put the name into a shell command.
  - The JSON goes in on stdin, so there are no shell-quoting problems with `args`.
  - The lock plus the timeouts stay under the 120 s limit.
  - Plan-mode gating is in place.
- **Problems**:
  - Lines 22-25: `...args` is spread after `session`, so a model-supplied `args.session` overrides the per-chat session. The comment says one session per chat, but nothing enforces it. Putting `session` after the spread would enforce it. This is minor because the model runs as its own Linux user anyway.
  - The 120 s `timeoutMs` (line 30) covers both the up-to-30 s lock wait and the driver call. A driver call that takes close to 120 s after a long lock wait could be cut off. The comment in `lib/computer.ts` assumes driver steps take at most 90 s.
- **Rating: 4/5.** The tool is correct, minimal and well commented. It loses a point for the session override and for passing `args` through with no checks, which is by design for a raw "advanced" tool.

## Notes

- This is a raw escape hatch. The model must know the driver's tool names and argument shapes from the `cua-driver` skill, and wrong names or arguments only show up as driver errors at runtime.
- Screenshots are off by default for `get_window_state`. If a caller sets `include_screenshot: true`, image data would come back as stdout text and be cut to 12,000 characters.
- In Ask mode, any approval before writes is handled in `agent.ts`, not here.
