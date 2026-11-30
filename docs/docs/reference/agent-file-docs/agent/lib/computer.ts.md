# apps/ai-agent/agent/lib/computer.ts

A small helper module that connects the eve agent's `computer_*` tools to the signed-in user's cloud computer (an E2B desktop). It turns a tool call's context into a user id and session id and hands the command to `runOnComputer` in `@repo/shared/computer`. It also provides `oneAtATime`, a shell wrapper that makes desktop steps of one agent run one after another instead of at the same time.

## Features

- **5.8 `computer_shell`**: runs bash as the chat's own Linux user (through `onComputer`).
- **5.10 `computer_app`**: raw Cua Driver calls (through `onComputer` + `oneAtATime`).
- The app-control tool in `agent/tools/app.ts` (Python helper driving the desktop).
- **6.1 One computer per user**: every call is routed by user id to that user's single computer.
- **6.6 One desktop step at a time per agent (`flock`)**: implemented here by `oneAtATime`.

## What's inside

| Export | What it does | Inputs | Output |
|---|---|---|---|
| `oneAtATime(command)` | Wraps a shell command in `flock -w 30 -E 75 /tmp/k4-app-$USER.lock <command>`. The lock is per Linux user, so per chat agent. It waits up to 30 s for the lock. If the wait times out, flock exits with code 75, and the wrapper prints "Another desktop step of yours is still running. Try again in a moment." to stderr. The command's own exit code is passed through. | `command: string` (a simple command; flock runs it directly, not through a shell) | `string`, the wrapped shell command |
| `onComputer(ctx, command, opts?)` | Gets the app user id from the session's auth. If there is none, it throws `"Sign in to use your computer."`. Otherwise it calls `runOnComputer(db(), userId, ctx.session.id, command, opts)`. | `ctx` (needs `session.id` and `session.auth.current`), `command: string`, `opts?: { timeoutMs?, signal?, stdin? }` (the type of `runOnComputer`'s 5th parameter) | `Promise<{ exitCode, stdout, stderr }>` from `runOnComputer` (output is trimmed to the last 12,000 / 4,000 characters) |
| `Ctx` (local type) | The smallest piece of the eve tool context this module needs. | — | — |

## How it works

1. A tool's `execute` in `agent/tools/computer_shell.ts`, `agent/tools/computer_app.ts` or `agent/tools/app.ts` calls `onComputer(ctx, command, opts)`. The desktop tools first wrap their command with `oneAtATime(...)`.
2. `appUserId` (`agent/lib/db.ts`) returns `principalId` only when the authenticator is `neon-auth`. TUI or OIDC callers get `null`, and the call throws a sign-in error.
3. `db()` (`agent/lib/db.ts`) returns a lazily created Drizzle client on the Neon HTTP driver.
4. `runOnComputer` (`packages/shared/src/computer.ts`) loads `e2b` on demand, reuses or reconnects the user's desktop (warm cache, 60 s), makes sure the chat's Linux user exists (`k4-agent <name>`), writes the command and stdin into one temp script, and runs it as that user in its home folder. A non-zero exit comes back as output. Connection errors are retried once.
5. For wrapped commands, the script runs `flock` as the agent user. A second desktop step from the same chat waits for the first one, for up to 30 s.

## Connections

- **Imports**: `runOnComputer` from `@repo/shared/computer` (`packages/shared/src/computer.ts`); `appUserId`, `db` from `./db` (`apps/ai-agent/agent/lib/db.ts`).
- **Used by**: `apps/ai-agent/agent/tools/computer_shell.ts` (`onComputer`), `apps/ai-agent/agent/tools/computer_app.ts` and `apps/ai-agent/agent/tools/app.ts` (both functions).
- **External services**: E2B Desktop sandboxes (through the shared module) and Neon Postgres (to look up the user's computer).

## Tech stack

TypeScript, the eve tool context (`ctx.session`), Drizzle ORM + `@neondatabase/serverless`, the E2B SDK (loaded only when needed), and Linux `flock` / bash on the sandbox.

## Code quality

**Strengths**
- Very small and focused. All the E2B and connection logic stays in the shared package, and the comment at line 3 points out that E2B loads only when a tool runs, which keeps the bundle light.
- The type of `opts` is taken from `runOnComputer` (line 20), so the two cannot drift apart.
- Clear error for unsigned callers (line 23). The lock-timeout message tells the model what to do next.
- The comments explain the timing budget (30 s wait + 90 s step < 120 s tool timeout).

**Problems / things seen in the code**
- Line 15: `flock` runs `${command}` as an argument list, not through a shell. A command with pipes, `&&`, redirects or quotes that need a shell would be split wrongly or only partly locked. The current callers pass simple commands (`cua-driver call <tool>`, `env K4_SESSION=... python3 -`), so this is a trap for future callers, not a live bug.
- Line 15: if the wrapped command itself exits with code 75, the user gets the "Another desktop step ..." message even though the lock was not the problem. This is unlikely, but possible.
- Line 13: the "a step's 90 s" budget only holds where the caller limits the step itself (the Python helper in `tools/app.ts` uses `timeout=90`). `computer_app.ts` runs `cua-driver call` with no 90 s limit of its own, so a 30 s wait plus a long step can reach the 120 s tool timeout. Then `runOnComputer` gets a timeout rather than a clean result. See also FEATURES 6.11: timeouts are retried once, so the command runs twice.

**Rating: 4/5.** Clean, minimal glue with good comments. Points off because the `flock` wrapper only works for simple commands and the timing promise depends on the callers.

## Notes

- The lock file is `/tmp/k4-app-$USER.lock`. `$USER` is expanded on the sandbox inside the agent user's shell, so each chat's agent has its own lock. Different chats of the same user do not block each other.
- `computer_shell` does not use `oneAtATime`, so shell commands can run at the same time as desktop steps.
- FEATURES.md marks 6.6 as not yet verified (⬜).
