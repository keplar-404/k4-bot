# apps/ai-agent/agent/lib/browser.ts

Shared plumbing for the agent's two browser tools. It takes a piece of Browser Use harness Python, wraps it in a Python prelude and epilogue, and runs it on the agent's own Chrome on the user's E2B cloud computer. The wrapper handles three things: a free parallel "slot" (its own harness daemon and tab), the shared login cookie jar, and bringing the worked-in tab to the front so the user can watch it live.

## Features

- **5.6 `browser` tool** and **5.9 `computer_browser` tool** (FEATURES.md): both run through `runBrowser`.
- **6.4 Shared browser logins**: cookies are loaded from and merged back into `/home/shared/.k4/cookies.json` on every call.
- **6.5 Up to 4 parallel browser calls per agent (slots)**.
- Live "watch the agent's Chrome" experience: the active tab is shown at the end of each call.

## What's inside

| Name | Kind | What it does |
|---|---|---|
| `Ctx` (type, not exported) | type | The `onComputer` context (`session.id`, `session.auth.current`) plus an `abortSignal`. |
| `SLOT` (not exported) | bash string | Picks a free slot 1–4, then runs `browser-use` (which reads the Python from stdin). |
| `WRAP(script)` (not exported) | function → Python string | Builds the full Python program: cookie jar helpers, load cookies, `exec` the user script, merge cookies back, activate the current tab. |
| `runBrowser(ctx, script)` | exported function | Calls `onComputer(ctx, SLOT, { stdin: WRAP(script), timeoutMs: 180_000, signal: ctx.abortSignal })`. Returns `{ exitCode, stdout, stderr }` (stdout trimmed to 12 000 chars, stderr to 4 000 by `runOnComputer`). Throws `"Sign in to use your computer."` if no app user. |

### SLOT (bash, lines 14–21)
- Loops `i = 1..4`, lock dir `/tmp/k4-bu-$USER-$i`.
- Takes the slot if `mkdir` succeeds, or if the dir's `pid` file names a dead process (`kill -0` fails), in which case it removes and recreates the dir.
- Writes `$$` into `pid`, sets a `trap` to remove the dir on exit, exports `BU_NAME="$USER-$i"` (selects the harness daemon/tab), and stops looping.
- If no slot was taken it prints "All 4 browser slots are busy..." and exits 75.
- Then runs `browser-use`.
- A lock directory is used instead of `flock` because an inherited fd would leak into the harness's background daemon (comment, lines 11–13).

### WRAP (Python, lines 23–87)
- `__k4_jar(update=None)`: makes the jar folder if missing (mode `2770`), takes an exclusive `fcntl.flock` on `cookies.json.lock`, reads the jar (a dict keyed `name|domain|path`). With `update`, it overwrites entries with the given cookies, drops expired ones (session cookies, `expires <= 0`, are kept), writes to a temp file and `os.replace`s it in (atomic). Returns the jar.
- `__k4_param(c)`: keeps only CDP `CookieParam` fields listed in `__k4_fields`; drops `expires` for session cookies.
- Load step: `cdp("Storage.setCookies", cookies=...)` with all jar cookies; if that batch fails, sets them one by one so one bad cookie does not drop the rest. Any failure prints `(shared logins not loaded: ...)` and continues.
- Runs the user script with `exec(__k4_script, globals())`. The script is embedded as `JSON.stringify(script)`, which is a valid Python string literal.
- `finally`: merges `Storage.getCookies` back into the jar, then `activate_tab(current_tab())`. Both silently ignore errors.

## How it works

1. A tool (`apps/ai-agent/agent/tools/browser.ts` or `apps/ai-agent/agent/tools/computer_browser.ts`) builds a Python script and calls `runBrowser(ctx, script)`.
2. `runBrowser` calls `onComputer` in `apps/ai-agent/agent/lib/computer.ts`, which resolves the app user id and calls `runOnComputer` in `packages/shared/src/computer.ts`.
3. `runOnComputer` writes one shell file: it sources the agent's `.k4env`, runs the `SLOT` command, and feeds the `WRAP(script)` text to it as a quoted heredoc (no shell expansion). It runs as the agent's Linux user on the user's E2B sandbox, with the 180 s timeout and the abort signal; it retries once if the sandbox connection broke.
4. On the computer, `SLOT` claims a slot and starts `browser-use`, which runs the Python against the agent's Chrome (from `k4-agent.sh`) with the harness helpers (`cdp`, `activate_tab`, `current_tab`, ...) in globals.
5. The Python loads shared cookies, runs the script, merges cookies back, and shows the tab. Output comes back to the tool as stdout/stderr.

## Connections

- **Imports**: `onComputer` from `./computer` (`apps/ai-agent/agent/lib/computer.ts`).
- **Used by**: `apps/ai-agent/agent/tools/browser.ts` (line 107), `apps/ai-agent/agent/tools/computer_browser.ts` (line 17).
- **External**: E2B sandbox (via `@repo/shared/computer`), Browser Use harness CLI `browser-use`, Chrome DevTools Protocol (`Storage.setCookies`, `Storage.getCookies`), the shared file `/home/shared/.k4/cookies.json` used by every agent on the same computer.

## Tech stack

TypeScript (template strings generating code), Bash (slot locking with `mkdir`, `kill -0`, `trap`), Python 3 (`json`, `os`, `fcntl`, `time`), Browser Use harness, CDP, E2B.

## Code quality

**Strengths**
- Clear file comment explaining all three concerns and why a lock dir beats `flock`.
- Crash-safe slots (dead-pid reclaim, `trap` cleanup).
- Jar writes are locked and atomic (temp file + `os.replace`), with group-shared permissions.
- Script is passed via JSON literal + quoted heredoc, so no quoting bugs from user code.
- Cookie load degrades gracefully (per-cookie fallback); cookie save and tab activation always run in `finally`.

**Problems**
- **Bug, line 20: the "all slots busy" check does not work.** `L` keeps the last loop value (`/tmp/k4-bu-$USER-4`) even when slot 4 was not taken. If slot 4 is held by another live call, `$L/pid` exists, so the check passes. The call then runs `browser-use` with no `BU_NAME` exported and no `trap`, sharing the default harness daemon instead of failing with exit 75. A flag set only on success (or `unset L` on each failed try) would fix it.
- **Race, line 16:** two calls reclaiming the same stale slot at once can both succeed: A does `rm -rf; mkdir` and writes its pid, then B's `rm -rf "$L"` deletes A's fresh lock and B `mkdir`s it. Both then use the same `BU_NAME`. Rare, but possible after a crash.
- **Logouts do not propagate, lines 45–47:** the merge only adds/overwrites cookies. A cookie deleted in Chrome (sign-out) stays in the jar and is pushed back into Chrome on the next call (and into every other agent's Chrome).
- **"Newest wins" is really "last writer wins", line 46:** a long call that finishes later overwrites cookies another call refreshed in the meantime, with its older copy.
- **Session cookies never leave the jar, line 47:** cookies with no expiry are kept forever.
- Partitioned-cookie data (`partitionKey`) is not in `__k4_fields` (line 25), so such cookies are restored unpartitioned (or rejected).
- Cookie save errors are swallowed silently (lines 81–82), so a broken jar would never be reported.

**Rating: 3/5.** Compact and well thought out, with careful locking for the jar, but the slot-busy check is broken, the stale-slot reclaim can race, and the cookie merge cannot handle sign-outs.

## Notes

- The 180 s timeout is longer than the 120 s default of `runOnComputer`; the first call to a fresh agent can also spend up to 120 s in `k4-agent` setup before this timer starts.
- Every agent on the user's computer shares one cookie jar, so a login done by one chat's agent is visible to all others (intended), including any site's tracking cookies.
- The jar file is plain JSON with session tokens, readable by the group that owns `/home/shared/.k4`.
- `activate_tab(current_tab())` steals focus in the live Chrome view on every call, even when several slots run in parallel; the last call to finish wins.
