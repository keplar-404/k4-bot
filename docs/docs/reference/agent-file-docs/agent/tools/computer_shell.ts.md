# apps/ai-agent/agent/tools/computer_shell.ts

Runs a bash command on the user's per-user E2B cloud computer (Ubuntu 22.04) as the agent's own Linux user. Each call is its own process, so parallel chats do not interfere.

## Input

`command` (1-20,000 chars), `timeoutSeconds` (1-600, default 120).

## Behavior

- Calls `onComputer(ctx, command, {timeoutMs, signal})` from `lib/computer.ts`; returns exit code, stdout and stderr.
- The home folder persists; `~/Shared` is shared with the user's other agents. Only `sudo k4-install PKG...` is allowed as sudo; user-level installs (pip --user, uv) work.
- GUI apps should be started in the background (for example `setsid ... &`) so the user can watch the desktop.
- Hidden in Plan mode via `notInPlan` (`lib/mode.ts`).

## Connections

- `lib/computer.ts` (E2B access), `lib/mode.ts`.
- Computer infrastructure: [../../../../features/e2b-computer-infrastructure.md](../../../../features/e2b-computer-infrastructure.md).

## Notes

- A command timeout can be retried by the infrastructure layer, so side-effecting commands may run twice (suspected bug, see the E2B infrastructure doc).
