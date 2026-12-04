> **Documentation status:** Consolidated from prior feature documentation during documentation reorganization (2026-11-29).
> This file preserves detailed findings; verify against current code before treating behavior as runtime-confirmed.
> For navigation, see [README.md](./README.md).
# 02 - E2B Cloud Computer: agent tools, agent-side logic and web UI

Scope: everything the **agent** (apps/ai-agent) and the **web app** (apps/web) do with the user's E2B cloud computer, including the "Take control" live view and the Terminal tab. The sandbox lifecycle, template/boot scripts and backend route internals belong to agent #1 and are documented in [e2b-computer-infrastructure.md](./e2b-computer-infrastructure.md). This file only restates #1's code where it is needed to follow a call path end to end (marked "(#1)").

All statements below come from code read in full in this session. Where code cannot tell, the text says **unknown**. Paths are relative to the repository root. Line numbers refer to the files as read.

---

## 0. Overview

K4 gives each signed-in user **one** E2B desktop sandbox ("the computer", template `k4-desktop`, Ubuntu 22.04 + XFCE). Every chat's agent (an eve *session*) works on it as its **own Linux user on its own X display**; the user's own desktop is display `:0`. The agent drives the computer through 5 tools that all reduce to "run a bash script as the agent's Linux user on the VM":

| Tool name (eve) | File | Purpose | Runs through |
|---|---|---|---|
| `computer_shell` | `apps/ai-agent/agent/tools/computer_shell.ts` | raw bash on the VM | `onComputer` |
| `browser` | `apps/ai-agent/agent/tools/browser.ts` | simple, numbered-element Chrome control (small-model friendly) | `runBrowser` -> `onComputer` |
| `computer_browser` | `apps/ai-agent/agent/tools/computer_browser.ts` | advanced Browser Use harness Python on Chrome | `runBrowser` -> `onComputer` |
| `app` | `apps/ai-agent/agent/tools/app.ts` | simple, numbered-element desktop-app control (Cua Driver accessibility tree) | `onComputer` + `oneAtATime` flock |
| `computer_app` | `apps/ai-agent/agent/tools/computer_app.ts` | raw Cua Driver tool calls | `onComputer` + `oneAtATime` |

Plus file-movement tools that target the computer: `download_file` (R2 -> `~/Uploads`), `share_file` (computer -> R2 download card), `media`/`video` (`toComputer` -> `~/Media`), `view_file` (reads computer files via `fromComputer`). Built-in eve `bash` is disabled (`tools/bash.ts`: `disableTool()`).

The user sees the computer in the **Computer panel** (right panel, tab "Computer"): a noVNC iframe pointed **directly at the E2B sandbox** (no relay), view-only by default, with a **Take control** toggle, a power button (pause/turn on), an expand button, an uptime clock and an "Activity - computer steps" list. A separate **Terminal** tab gives a root shell (xterm.js <-> backend WebSocket <-> E2B PTY).

### File inventory (my area)

Agent side (apps/ai-agent/agent):
- `lib/computer.ts` (25 lines) - `onComputer`, `oneAtATime`
- `lib/browser.ts` (95) - `runBrowser`, slot/cookie-jar wrapper
- `lib/mode.ts` (19) - `modeOf`, `notInPlan`
- `lib/files.ts` (178) - `fromComputer`, `r2ToComputer`, `toComputer`, `viewLink`, `saveBytes`
- `lib/page-text.ts` (42) - caps stored computer output
- `lib/db.ts`, `lib/routine.ts` - `appUserId`, `db()`, routine gate (read for call paths)
- `tools/computer_shell.ts`, `computer_browser.ts`, `computer_app.ts`, `browser.ts`, `app.ts`, `bash.ts`, `download_file.ts`, `share_file.ts`, `ask_question.ts`, `agent.ts`
- `agent.ts` (166) - approval policy (Ask/Plan/Full)
- `instructions.md` (43), `instructions/subagents.md`, `instructions/skills.ts`
- `skills/browser-use/SKILL.md`, `skills/cua-driver/{SKILL,RUNTIME,LINUX,...}.md` (eve skills the model loads before the advanced tools)

Web side (apps/web/src):
- `components/computer-panel.tsx` (247) - live view, Take control, pause/turn on, activity
- `components/right-panel.tsx` (321) - tabs (Start, Computer, Files, Terminal, plus the routine-edit tab), shortcuts, `Terminal` component
- `components/dashboard-shell.tsx` - auto-opens panel when agent uses the computer
- `lib/chat-ui.ts` - zustand store (`computerBusy`, `computerSession`, `computerSteps`, panel tabs)
- `components/chat/chat.tsx` (lines ~345-392) - derives busy/steps/session from the agent message stream
- `components/chat/messages.tsx` (`ToolRow`, `ToolDetail`), `components/chat/open-requests.tsx` (`Approval`)
- `lib/api.ts` (29 lines in the file read as `api.ts`) - typed Hono RPC client with bearer token

Backend/shared files followed for call paths (#1 owns them): `packages/shared/src/computer.ts`, `apps/backend/src/computer.ts`, `apps/backend/src/terminal.ts`, `apps/backend/src/index.ts`, `apps/backend/src/auth.ts`, `packages/shared/src/agent-users.ts`, `packages/shared/scripts/k4-agent.sh`, `packages/shared/scripts/computer-template.ts`, `packages/shared/src/schema.ts` (`userComputer`), `packages/shared/src/rate-limit.ts`.

Note: `apps/web/src/components/settings-dialog.tsx` contains **no** computer-related code (grep for "comput|terminal|take control" returned nothing). There is no computer setting in the Settings dialog.

### End-to-end architecture

```mermaid
flowchart LR
  subgraph Web[apps/web]
    Chat[chat.tsx<br/>derives computerBusy / steps / session]
    Panel[ComputerPanel<br/>iframe noVNC + Take control]
    Term[Terminal tab<br/>xterm.js]
  end
  subgraph Back[apps/backend Hono]
    GetC[GET /api/me/computer?session=]
    Stat[GET /api/me/computer/status]
    Pause[POST /api/me/computer/pause]
    WS[GET /api/terminal WebSocket]
  end
  subgraph Agent[apps/ai-agent eve]
    Tools[computer_shell / browser / computer_browser / app / computer_app]
    Lib[lib/computer.ts onComputer]
    Run[runOnComputer shared/computer.ts]
  end
  subgraph E2B[E2B sandbox k4-desktop]
    Env[k4-agent NAME -> Linux user, Xvfb :N, XFCE, x11vnc 5900+N, Chrome CDP 9222+N, cua-driver]
    WebS[websockify 6080 JWT token + noVNC]
  end
  DB[(Postgres user_computer, chat)]
  Chat --> Panel
  Panel -->|bearer| GetC & Stat & Pause
  Panel -. iframe https://sbx-host:6080/vnc.html?...token... .-> WebS
  Term -->|first msg: token,cols,rows| WS --> E2B
  Tools --> Lib --> Run --> E2B
  Run --> DB
  GetC --> DB
  GetC --> E2B
```

---

## 1. Feature: Agent computer tools (`computer_shell`, `browser`, `computer_browser`, `app`, `computer_app`)

### 1.1 Feature name and purpose
"Agent works on its own cloud computer." Gives the model a shell, a real Chrome and real desktop apps (LibreOffice, GIMP, file manager...) on a per-user Ubuntu VM, visible live to the user. Two tiers: everyday simple tools for small models (`browser`, `app`, numbered elements) and advanced escape hatches (`computer_browser` Python, `computer_app` raw Cua Driver, `computer_shell` bash).

### 1.2 What it does and how it works internally

**Common plumbing - `apps/ai-agent/agent/lib/computer.ts`**
- `onComputer(ctx, command, opts)` (lines 17-25): resolves `userId = appUserId(ctx.session.auth.current)` (`lib/db.ts`: only `authenticator === "neon-auth"` yields an id; TUI/OIDC callers get `null`). If null it **throws `Error("Sign in to use your computer.")`**. Otherwise calls `runOnComputer(db(), userId, ctx.session.id, command, opts)` from `@repo/shared/computer` (#1). `db()` is a Drizzle neon-http client (`DATABASE_URL` required).
- `oneAtATime(command)` (lines 14-15) wraps a command in
  `flock -w 30 -E 75 /tmp/k4-app-$USER.lock <command> || { s=$?; [ $s = 75 ] && echo "Another desktop step of yours is still running. Try again in a moment." >&2; exit $s; }`.
  It serialises desktop steps *per agent Linux user* (lock file under `$USER`), because "Cua: keep one controller for a shared desktop". 30 s lock wait + a step's 90 s subprocess timeout (app.ts HELPER `timeout=90`) stays under the 120 s tool timeout (comment). Used by `app` and `computer_app` only.

**`runOnComputer` (#1, `packages/shared/src/computer.ts` 337-383) - what each tool call really does**
1. `name = agentName(sessionId)` = `"a" + sha256(sessionId).hex[0..10]` (a Linux user name).
2. Builds a script file `/tmp/k4-<uuid>.sh`: `. /home/<name>/.k4env` then `{ <command> } <<'K4_<uuid>' <stdin> K4_<uuid>`. So the tool's `stdin` is delivered as a quoted heredoc on the command's stdin (no shell quoting issues). `.k4env` (written by `k4-agent.sh`) exports `DISPLAY=:N`, `DBUS_SESSION_BUS_ADDRESS`, `PATH=/usr/local/bin:/usr/bin:/bin`, `BU_CDP_URL=http://127.0.0.1:(9222+N)`, `BU_NAME`, `HOME`, `USER`.
3. `warmDesktop(db, userId)`: in-process cache of the connected `Sandbox` per user for `FRESH_MS = 60 s` (max 50 users, oldest dropped); on miss it calls `userDesktop` (#1: DB lookup of `user_computer`, `Sandbox.connect` (resumes if paused), create if none, `ensureStream`, async hourly `maybeSweep`).
4. If this agent was not confirmed in the last 60 s: runs `k4-agent <name>` as root (timeout 120 s) which creates (once) and starts everything for that agent (Linux user, Xvfb :N, D-Bus, XFCE, x11vnc, Chrome with CDP, cua-driver daemon) and prints N. At most `K4_MAX_AGENTS` (default 4) agent desktops; the least-recently-used *idle* one is stopped to give up its slot; if all are busy it exits 75 "All 4 agent desktops are busy. Try again in a moment.".
5. Writes the script as the agent user (`sbx.files.write(path, script, {user: name})`) and runs `bash <path>; s=$?; rm -f <path>; exit $s` as `user: name`, `cwd: /home/<name>`, `timeoutMs: opts.timeoutMs ?? 120_000`, with `opts.signal` (eve abort signal).
6. **Result shaping**: `{ exitCode, stdout: tail(stdout, 12_000), stderr: tail(stderr, 4_000) }`. `tail` keeps the **end** of long output, prefixed with `…(earlier output trimmed)\n`. The model therefore gets exit code + trimmed stdout/stderr as a plain JSON object (no `error` field).
7. **Error mapping**:
   - `CommandExitError` (non-zero exit) is caught and **returned as a normal result** (`result(error)`), so the model reads exit code/stderr and can retry. This also applies when the `k4-agent` pre-step itself exits non-zero (the `k4-agent` call is inside the same `try`), e.g. exit 75 "All 4 agent desktops are busy": the agent's command never runs and it receives that exit code/stderr; `w.agents` is not updated so the next call tries again.
   - Any other error (connection broke, sandbox paused/replaced/not found, E2B timeout error) -> `warm.delete(userId)` and **one retry** (`attempt > 0 || signal.aborted` -> rethrow). A rethrown error surfaces as an eve tool failure (see section 6.3 for how the UI shows it).
   - **Edge case (code-verified, runtime error class inferred)**: because the retry is for "any error that is not CommandExitError", a command that hits its E2B `timeoutMs` is almost certainly thrown as a non-`CommandExitError` and would be **re-run once** from the top (side effects may repeat; the total wall time can double). Exactly which error class E2B throws on a command timeout is not in this repo (unknown), so treat this as likely rather than certain.

**Tool-by-tool**

`computer_shell` (`tools/computer_shell.ts`)
- Input: `{ command: string (1..20000), timeoutSeconds: int 1..600, default 120 }`.
- `execute`: `onComputer(ctx, command, { timeoutMs: timeoutSeconds*1000, signal: ctx.abortSignal })`.
- Label: ``Run `<first 60 chars>` on the computer``.
- Description tells the model: Ubuntu 22.04, own Linux user and own desktop watched live, home persists, `~/Shared` shared with the user's other agents, install with `sudo k4-install PKG...` (only sudo allowed) or user-level tools, start GUI apps with `setsid ... &`.
- Note (observation): `.k4env` sets `PATH=/usr/local/bin:/usr/bin:/bin`, so `~/.local/bin` is not on the PATH even though the description mentions `pip --user`/uv user-level tools.

`browser` (`tools/browser.ts`, everyday Chrome)
- Input: `{ action: "open"|"read"|"click"|"type"|"back", url?: url<=2000, element?: int 1..80, text?: <=5000, submit?: boolean }`.
- Missing arguments are returned as a **result** `{ error: "open needs url" | "<action> needs element" }` (not thrown).
- Executes `runBrowser(ctx, READ + ACTIONS[action](input))`. `READ` defines `__k4_read()`: waits for load, runs JS in the page that collects up to 80 visible `a[href], button, input (non-hidden), textarea, select, [role=button], [role=link], [contenteditable=true]` elements, **writes numbers into the DOM as `data-k4="N"`**, prints `Page: <title> - <url>`, up to 4000 chars of `document.body.innerText`, and a list `[N] link|button|field[:type]|select: <label up to 80 chars>`.
- `open`: if the current tab is a real page -> `goto_url`, else `new_tab`; then read. `click`: finds `[data-k4="N"]`, scrolls it into view, `click_at_xy` at its center (CDP mouse event), then read; if missing prints "Element N is not on the page any more: call read again." `type`: focuses and clears the element, clicks it, `cdp("Input.insertText")`, optional Enter via two `Input.dispatchKeyEvent`, then read. `back`: `history.back()` then read.
- Every action returns the whole page text + elements again.
- Label strings: "Open <url>", "Click element N", "Type into element N", "Go back", "Read the page".

`computer_browser` (`tools/computer_browser.ts`)
- Input `{ script: string 1..20000 }` -> `runBrowser(ctx, script)`: arbitrary Browser Use harness Python (helpers pre-imported: `new_tab, goto_url, page_info, wait_for_load, click_at_xy, js, cdp, list_tabs, switch_tab...`). Description: "Prefer the simpler `browser` tool"; load the `browser-use` skill first; user can take control for captcha/sign-in.

`lib/browser.ts` - `runBrowser` (shared by both browser tools)
- Command (`SLOT` shell): up to **4 parallel slots per agent**: for `i in 1..4`, a lock **directory** `/tmp/k4-bu-$USER-$i` containing the owner's pid; a stale one (owner pid dead) is reclaimed; `trap 'rm -rf "$L"' EXIT`; sets `BU_NAME="$USER-$i"` so each parallel call has its own harness daemon and tab; then runs `browser-use` with the Python on stdin. If no slot: stderr "All 4 browser slots are busy; wait for one to finish." and **exit 75** (returned as a normal result).
- Python wrapper (`WRAP`): loads the **shared cookie jar** `/home/shared/.k4/cookies.json` (flock'd, 0660, dir 2770) into the agent's Chrome via `Storage.setCookies` (falls back cookie by cookie), `exec`s the script, and in `finally` merges the Chrome cookies back into the jar (newest wins, drops expired) and `activate_tab(current_tab())` so the tab the agent used is the visible one for the watching user. Logins are therefore shared by all the user's agents.
- Timeout: `timeoutMs: 180_000`.

`app` (`tools/app.ts`, everyday desktop apps)
- Input `{ action: open|read|click|type, name?<=200, window?<=200, element?: int 0..10000, elements?: int[] (<=30), text?<=5000, submit? }`. Missing args -> returned `{ error: "<action> needs name|element" }`.
- Runs `python3 -` under `oneAtATime(env K4_SESSION="k4-<sessionId>" python3 -)`, stdin = `HELPER + ACTION[action]`, `timeoutMs 120_000`.
- `HELPER` (python): `call(tool,args)` shells `cua-driver call <tool>` with `{"session": K4_SESSION, ...args}` (90 s timeout; non-JSON output -> `sys.exit(last 1500 chars)`). State file `~/.k4-app.json` stores `{pid, window_id, snapshot}` so element numbers stay valid between calls even if another server instance handles the next one. `pick()` chooses a window (on screen, excludes Xfdesktop/Xfce4-panel/Wrapper-2.0; by title substring or last window; highest z-index). `read()` calls `get_window_state` (`include_screenshot:false, max_elements:150`), saves the snapshot id and prints up to 6000 chars of `tree_markdown` + "(Use a [number] above with click or type.)". `act()` calls the driver tool with `element_token="<snapshot>:<n>"` and prints effect/hint.
- `open`: `launch_app` by name (error text suggests command names like `libreoffice --calc`), sleep 2 s, read that pid. `click`: clicks `elements` (or `[element]`) in order with 0.2 s gaps, stops at the first failure, sleeps 0.4 s, re-reads. `type`: tries `set_value`, falls back to `type_text`, optional `press_key Return`, re-reads. All paths return the (re)read window tree.
- Labels: "Open <name>", "Read the window", "Click item N", "Type into item N".

`computer_app` (`tools/computer_app.ts`)
- Input `{ tool: string matching /^[a-z][a-z0-9_]{1,63}$/, args: record (default {}) }`.
- Builds `input = { session: "k4-<sessionId>", ...args }` (note: `args` is spread **after**, so a model-supplied `session` would override the per-chat session), forces `include_screenshot ??= false` for `get_window_state` ("screenshots can't reach the model here"), then `onComputer(ctx, oneAtATime("cua-driver call <tool>"), { stdin: JSON.stringify(input), timeoutMs: 120_000, signal })`.
- Output is the raw `{exitCode, stdout, stderr}`; Cua's JSON is in stdout. Label "Desktop: <tool>". Description tells the model to load the `cua-driver` skill first.

**Instructions/prompt text (apps/ai-agent/agent/instructions.md)** - the "Tools" section says: the user has an Ubuntu desktop computer; you work as your own Linux user on your own desktop and Chrome, which the user watches live in the Computer panel; prefer `web_search`/apps tools when enough; `~/Shared` is shared; `browser` first for web, `app` for desktop apps, `computer_shell` for commands/files/install (`sudo k4-install`), `computer_browser`/`computer_app` advanced (load the `browser-use` / `cua-driver` skill first); calls can run in parallel (several `browser` calls get own tabs); every agent's home is readable by others. **Handoff rule (take control):** "Captcha, sign-in, 2FA or a payment step: don't try to get past it. Call `ask_question` saying what the step is and asking the user to click **Take control** in the Computer panel, do it, and answer 'Done'; then continue from where the page is." The prompt also says memory/mode: the mode is deliberately **kept out of the model's context** (channels/eve.ts comment) and enforced by tools and approval.
- `skills/browser-use/SKILL.md` and `skills/cua-driver/SKILL.md` start with an "In K4" banner redirecting the model to the `computer_browser` / `computer_app` tools (not CLI/MCP), noting Linux/XFCE, own display per chat, the user watching live, and "Keep one controller for a shared desktop".
- `instructions/skills.ts`: tells the model user skill files are **never on the computer**.
- `instructions/subagents.md`: helpers (`agent` tool) have "its own desktop"; files between main agent and helpers go via `/home/shared`; helpers cannot use `share_file`/`download_file`.

### 1.3 Complete user flow
1. User sends a message in chat (mode picker: Ask/Plan/Full; stored in `localStorage k4.mode`, default `ask`, sent as client context; `channels/eve.ts` validates it into auth attribute `mode`).
2. Model decides it needs a real browser/desktop and calls e.g. `browser {action:"open", url}`.
3. **Ask mode**: `agent.ts approval` returns `"user-approval"` (every `computer_*`, `browser`, `app`, plus `share_file`, `download_file`, `delete_file`, `media`, `video`, `use_connector`, `*COMPOSIO_MULTI_EXECUTE_TOOL`). The web shows an "Allow this action?" card (`open-requests.tsx Approval`, tool input in a foldable Details). **Full mode**: no prompt. **Plan mode**: these tools are hidden (see 1.10).
4. Tool runs on the VM (flow above). Chat marks the tool as running -> `computerBusy` true -> `DashboardShell` opens the right panel (40% width on desktop) on the Computer tab -> `ComputerPanel` fetches the live-view URL.
5. Results come back as text; model continues. When it hits a captcha/login it calls `ask_question` (eve built-in `eve/tools/ask_question`, `tools/ask_question.ts`); chat keeps the panel open (`asking && usedComputer`); the user clicks Take control, solves it, clicks again to hand back, and answers "Done"; the agent resumes ("continue from where the page is").

```mermaid
sequenceDiagram
  participant M as Model
  participant T as tool (browser/app/shell)
  participant R as runOnComputer
  participant V as E2B VM (agent Linux user)
  M->>T: call (Ask mode: user approves first)
  T->>R: onComputer(command, stdin, timeout)
  R->>R: warmDesktop (60s cache) or userDesktop (connect/resume/create)
  R->>V: k4-agent NAME (if not confirmed <60s)
  R->>V: write /tmp/k4-ID.sh as agent user
  R->>V: bash script (cwd /home/NAME, timeout)
  V-->>R: exit code, stdout, stderr
  R-->>T: {exitCode, stdout<=12000 tail, stderr<=4000 tail}
  T-->>M: result (or thrown error -> tool failed)
```

### 1.4 Frontend involved
See sections 3 and 4 (panel, activity list, approval card). Tool rows are rendered by `ToolRow` (`messages.tsx` 388-415): title = `part.label`, red `part.error.message` if present, input JSON and output (`ToolDetail`, a `<Terminal>` code block of the raw output JSON, `max-h-64`).

### 1.5 Backend APIs/services/functions
No HTTP endpoint is used by these tools; they run inside the **ai-agent** process and talk to E2B directly through `@repo/shared/computer` (`runOnComputer`, #1). Key functions: `onComputer`, `oneAtATime` (`lib/computer.ts`), `runBrowser` (`lib/browser.ts`), `runOnComputer`/`warmDesktop`/`userDesktop`/`agentName` (#1).

### 1.6 Database
- `user_computer` (`packages/shared/src/schema.ts` 66-75): `user_id text PK`, `sandbox_id text not null`, `stream_password text not null`, `stream_key text null` (null = made before the direct stream), `created_at timestamp default now`. Read by `userDesktop`; written on create; deleted when the sandbox is not found or pre-stream-key.
- `chat.eve_session_id` links a chat to the eve session id, which `agentName()` hashes into the Linux user (used by `lib/files.ts chatOf`, backend chat delete and the sweep).
- Tool results are persisted by the persist hook through `withoutPageText` (`lib/page-text.ts` 11-42, with `slimOutput`): stored `stdout` capped at 2000 chars and `stderr` at 1000 chars (the model already saw up to 12 000/4 000); `exitCode` is kept; any output over 20 000 JSON chars becomes `{trimmed:true, preview}`.

### 1.7 External services
E2B (`@e2b/desktop ^2.5.0`, `e2b ^2.64.0` in `packages/shared/package.json`), Cua Driver (installed in the template via `https://cua.ai/driver/install.sh`; skill pack version 0.54.0), Browser Use harness `browser-use==1.0.6` over Chrome DevTools Protocol, Google Chrome, Neon Postgres. See #1.

### 1.8 Connections to other features
- Files: `download_file`, `share_file`, `media`, `video`, `view_file` use `onComputer` through `lib/files.ts` (section 5).
- Sub-agents ("helpers", `tools/agent.ts` re-exports eve's built-in `agent`): each helper session has its own session id -> own Linux user, own desktop; same tools, same mode/approvals; the main chat's panel shows only the main session's desktop. Mismatch to be aware of: up to 5 helpers + the main agent can exist but only `K4_MAX_AGENTS = 4` desktops run, so idle ones are evicted (LRU; their user and files stay, desktop restarts on next use).
- Routines: `routineGate` (`lib/routine.ts`) only gates connector/Composio tools; browser and desktop steps "can't be inspected here" (comment) and are covered by routine instructions. `routine_auto_ok` mentions the computer in guidance only.
- Chat deletion: backend `chats.ts` calls `removeChatUsers` (if the computer is on) to delete the Linux users of the chat's session and its helper sessions (`sessionTree`); hourly sweep otherwise.
- Memory/skills: unrelated, except skills are never copied to the computer.

### 1.9 Technologies
Bun/TypeScript, eve `^1.0.0-rc.18` (`defineTool`, `defineDynamic`, `defineAgent`), zod (tool schemas), Drizzle ORM `^0.45.4` + `@neondatabase/serverless`, E2B SDKs, Python 3 on the VM (heredoc scripts), flock, Browser Use harness, Cua Driver.

### 1.10 Auth/authorization/permissions/security
- Identity: only `neon-auth` sessions have a user id; others throw "Sign in to use your computer.". The user id always comes from the verified auth, never from model input; the session id used for the Linux user is `ctx.session.id`.
- Mode gating (`lib/mode.ts`, `agent.ts`): `modeOf` returns `ask|plan|full`, **missing/unknown = `ask`, never full**. `notInPlan(tool)` makes the tool's `defineDynamic` return `null` in Plan mode, so the model never sees `computer_*`, `browser`, `app`, `download_file`, `share_file` etc. Backstop in `approval`: in Plan, any tool not in `PLAN_TOOLS` (web_search, web_fetch, ask_question, find_skill, load_skill, read_skill_file, search_skill, time, calculate) and not `eve__*` is `denied` ("Plan mode only reads the web."). Ask: `user-approval` for `computer_*` prefix + `WRITE_TOOLS`. Full: `undefined` (no prompt). Note `view_file` is not in WRITE_TOOLS (reads only).
- Isolation on the VM: each agent is a separate Linux user (`useradd -m -G k4`), home `chmod 750` group `k4` (every agent and the user **can read every agent's home**; each writes only its own), only sudo is `k4-install PKG` (package-name regex, written to `/etc/sudoers.d/k4-agents` on every start). Agents share `/home/shared` (`~/Shared`).
- Shell injection hygiene: tool input travels via file/heredoc; file paths, URLs, names for `lib/files.ts` arrive on stdin; JS/Python interpolations use `JSON.stringify` or zod-validated ints.
- Cookie jar `/home/shared/.k4/cookies.json` is shared by all the user's agents (by design) with 0660/group `k4`.

### 1.11 Error handling, edge cases, limitations
- Output limits: stdout 12 000 chars, stderr 4 000 chars (tail kept). `browser` text 4000 chars, 80 elements; `app` tree 6000 chars, 150 elements.
- Timeouts: shell 1-600 s (default 120); app/computer_app 120 s (inner `cua-driver` 90 s, flock wait 30 s); browser tools 180 s; `k4-agent` pre-step 120 s. (The comment in `lib/computer.ts` refers to "the tools' 120 s timeout"; whether eve itself imposes a separate tool timeout is **unknown**.)
- Busy states: "Another desktop step of yours is still running. Try again in a moment." (exit 75), "All 4 browser slots are busy..." (exit 75), "All 4 agent desktops are busy..." (exit 75). All come back as results, not exceptions.
- Retry-once on non-exit errors (above), including possible double execution after a command timeout.
- `warm` cache means for up to 60 s a call reuses an already-connected sandbox object and a confirmed agent desktop without re-checking; after the VM changes underneath (killed, logged out) the first call within the window can fail or run against a broken desktop (see section 8).
- `app` tool state file is per agent home (`~/.k4-app.json`), so two parallel `app` calls are serialised by the lock, and window numbers from an older read can go stale ("Read the window first." / stale token messages from the driver).
- The `session` override in `computer_app` args (above) and `computer_app`'s `args` being free-form mean the raw driver can be pointed at any session name (only affects that agent's own driver daemon).

### 1.12 Background jobs / async
No queue or schedule in this area. Async elements: browser slots/daemons run detached on the VM (`browser-use` daemon, Chrome, cua-driver serve started by `k4-agent`); `maybeSweep` (#1) runs in the background at most hourly per user on a (re)connect; `computer_*` tool calls may run in parallel (eve), serialised only by the flock/slots described above.

---

## 2. Feature: Mode gating (Ask / Plan / Full) for computer tools

### 2.1 Purpose
Let the user decide how much the agent may do on the computer (and elsewhere): Ask = confirm each write, Plan = read-only web, Full = autonomous.

### 2.2 How it works
- Web: `chat.tsx` `MODES = ["ask","plan","full"]` (line 111), state `mode` via `useStored("k4.mode", defaultMode)` (`pickers.tsx` `defaultMode = "ask"`), sent with each message in the client context (`{model, reasoning, mode, mcp}`).
- Agent channel `channels/eve.ts`: `safeMode = MODES.find(m => m === mode) ?? "ask"` -> auth attribute `mode`.
- `lib/mode.ts modeOf(session)` reads `session.auth.current.attributes.mode`, default `ask`.
- Tools: every computer-targeting tool exports `defineDynamic(notInPlan(tool))`.
- `agent.ts approval` (lines 118-144): routine gate first; Plan backstop denial; helper-slot denial for `agent`; Ask -> `"user-approval"` for names starting `computer_`, in `WRITE_TOOLS`, or ending `COMPOSIO_MULTI_EXECUTE_TOOL`.

### 2.3 User flow
Pick mode in the prompt bar -> send message -> in Ask, an approval card appears per computer call (approve/deny buttons; options come from eve; the card shows the call input in Details) -> in Full the call just runs.

### 2.4 Frontend
`chat.tsx` (mode state), `pickers.tsx`, `open-requests.tsx` `Approval` (card "Allow this action?", `ShieldCheckIcon`, the primary button is the option whose label matches `/^(approve|allow|yes)/i`).

### 2.5-2.9 Backend/DB/external/connections/tech
Agent-only logic in `agent.ts` and `lib/mode.ts`; no DB; eve's human-in-the-loop (`approval` policy -> `"user-approval"` interaction).

### 2.10 Security
Unknown/absent mode never upgrades to Full. The **Terminal tab and the Computer panel's Take control are user actions and are not gated by mode** (the user is the actor).

### 2.11 Edge cases
- Sub-agent (`agent` tool) calls inherit mode/approvals ("same mode and approvals" comment in `tools/agent.ts`); a helper's Ask-mode approval requests are surfaced in the chat (`subagents.tsx` mentions approvals).
- `ask_question` is allowed in every mode.

### 2.12 Background
None.

---

## 3. Feature: Files into and out of the computer (`download_file`, `share_file`, `media`/`video` saves, `view_file`)

### 3.1 Purpose
Move bytes between the user's chat (Cloudflare R2) and the agent's computer. R2 holds only what the user attached and what the agent gives back; the computer is the agent's workspace (instructions.md "Files and media"). (Agent #9 documents file storage in depth; this is only the computer-facing side.)

### 3.2 How it works (`apps/ai-agent/agent/lib/files.ts`)
- `chatOf(ctx)`: finds `chat.id` where `chat.eve_session_id = ctx.session.id AND chat.user_id = userId`; null -> tools return `NOT_SAVED` = `{error: "This chat isn't saved yet. Try again in a moment."}` (the web saves the session id in the background on the first turn).
- `fromComputer(ctx, path)` (used by `share_file`, and by `view_file`/`media` via `viewLink`): (1) `LOCATE` script on the VM: path read from **stdin**, `realpath -e`, must be under `$HOME`, `/home/shared/`, or `/tmp/`, must be a regular file, prints real path and size; (2) checks size <= `MAX_FILE_BYTES` (100 MB) and type in `ALLOWED_FILE_TYPES` (`@repo/shared/files`); (3) key = `fileKey(userId, chatId, realPath)` (keeps the path so deleting in the app deletes the VM copy); (4) `presignUpload(key, {name,type,size})` (60 s, exact size/type); (5) the **VM uploads straight to R2** with `curl -sfS -T` (timeout 300 s), so no bytes pass through the agent process; (6) `headFile(key)` verifies size and type, else deletes the object and returns `Upload failed: ...`. Result: `{key, name, size, type}`, rendered by the web as a download card.
- `r2ToComputer(ctx, key, name, folder)`: `presignDownload(key, name, 60)`; VM runs `mkdir -p "$HOME/$d" && curl -sfS -o "$HOME/$d/$n" "$u" && echo path` with folder/name/url on stdin; returns `{path}` or `{error: "Copy to the computer failed: <stderr>"}`.
- `toComputer(ctx, name, type, bytes)`: media bytes cannot ride a command's output, so they go to a short-lived R2 object (`saveBytes`, name prefixed with a base-36 timestamp), are copied to `~/Media` via `r2ToComputer`, and the temp object is deleted.
- `saveBytes`: presigned PUT, 120 s timeout. `viewLink`: either an owned attached file id (`ownsKey`) or a computer `path` (via `fromComputer`) -> presigned download URL valid 7 days (eve resends file URLs on each model call).
- `download_file` (`tools/download_file.ts`): input `{fileId: string 1..1024}`; requires user id and `ownsKey(userId, fileId)` else `{error:"No such file."}`; name via `cleanFileName`; copies into `~/Uploads`.
- `share_file` (`tools/share_file.ts`): input `{path: 1..4096, no newlines}`; label "Share <basename>".
- All three are `notInPlan`; `download_file`/`share_file` are in Ask-mode `WRITE_TOOLS` (approval required). Helpers cannot use them (instructions/subagents.md); they exchange files via `/home/shared` using absolute paths (tools do not expand `~`).

### 3.3 User flow
Attach file (browser PUTs to R2 via a backend-signed link, `chat.tsx attach`) -> message includes the file and its id -> agent calls `download_file` -> file at `~/Uploads/<name>` -> agent works on it -> `share_file path` -> download card in chat and in the Files tab. Deleting a file in the app (backend `DELETE /api/files?key=`, `apps/backend/src/files.ts` 112-135) removes the R2 object and, not awaited, runs a REMOVE script on the computer through `runOnComputer` for that chat's session (this can wake a paused computer).

### 3.4 Frontend
`chat.tsx attach`, file cards (`components/chat/file-card`), `right-panel.tsx Files` tab (lists `GET /api/files/list?chatId`, cached 60 s in memory, delete via `DELETE /api/files?key`).

### 3.5 Backend
`apps/backend/src/files.ts` (`/api/files`, `/api/files/upload`, `/api/files/list`), `packages/shared/src/files.ts` (key layout, limits), `packages/shared/src/r2.ts` (presign/head/delete). Agent side as above.

### 3.6 DB
`chat` (`id`, `user_id`, `eve_session_id`). R2 object keys encode user/chat/name-or-path.

### 3.7 External
Cloudflare R2 (presigned URLs), curl on the VM.

### 3.8 Connections
Computer tools (`onComputer`), chat persistence, Files tab, media/video tools (`~/Media`), `view_file` (vision-model description when the main model lacks vision).

### 3.9 Technologies
Presigned URLs, curl, realpath, Drizzle.

### 3.10 Security
Path whitelist (home, /home/shared, /tmp), `ownsKey` prefix check, stdin-only paths/URLs, type allow-list, 100 MB cap, size/type verification after upload, 60 s signed links.

### 3.11 Errors
"No such file.", "Only files in your home, ~/Shared or /tmp can be shared.", "Not a file.", "Files over 100 MB can't be shared.", "<type> files can't be shared.", "Upload failed: ...", `NOT_SAVED`; thrown computer errors propagate as tool failures.

### 3.12 Background
Backend's VM-side delete after a file delete runs un-awaited (`void runOnComputer(...).catch(console.error)`).

---

## 4. Feature: Computer panel, live view and "Take control" (web UI)

File: `apps/web/src/components/computer-panel.tsx` (247 lines). Mounted by `right-panel.tsx` in `<TabsContent value="computer">`.

### 4.1 Purpose
Show the user the computer live (their own desktop before any agent used it; the chat's agent desktop afterwards), let them **take control** (mouse and keyboard) for captchas, sign-ins and payments, power it off/on, expand it, and see the agent's computer steps.

### 4.2 How it works internally
State (React, local to the component): `view {url, desktop: "yours"|"agent", startedAt, session}`, `error`, `control` (false), `attempt`, `paused` (initially **true**), `expanded`. Store (zustand `chat-ui.ts`): `computerBusy`, `computerSession`, `computerSteps`.

1. **Mount (panel tab shown)**: `GET /api/me/computer/status` -> `{on}` (only asks E2B, never resumes). If `on`, `turnOn()` (sets `paused=false`, bumps `attempt`). Opening the tab never starts or bills a computer by itself.
2. **Fetch effect** (deps `[attempt, session, busy]`): returns early if `paused && !busy` (an agent starting a computer tool resumes the computer, so `busy` un-pauses); returns early if the view already is `desktop === "agent"` for this `session` ("keep the stream, no new link"); else `GET /api/me/computer?session=<eveSession>`. If the new link has the same `desktop` and `session` as shown, the old view object is kept so the iframe does not reload. If the answer is `desktop: "yours"` while a session exists and (`busy` or already retrying), it re-asks every 2 s, at most 15 times (`retries.current`), because the agent's desktop is created inside its first computer call. Errors set `error=true` -> "Couldn't start your computer." + **Try again** (`turnOn`).
3. **Iframe**: `src = control ? url : url + "&view_only=true"`; `<iframe key={src} allow="clipboard-read; clipboard-write">`. The `url` is the noVNC page built by the backend: `https://<sandbox-host-6080>/vnc.html?autoconnect=true&resize=scale&path=websockify?token=<JWT>&password=<VNC password>&reconnect=true&reconnect_delay=1000`.
4. **Take control** is the pointer-click icon button (`aria-pressed`, title "Take control"/"Give control back", disabled until a url exists) and toggles `control`. It is **purely client-side**: it adds/removes noVNC's `view_only=true` query parameter. Because `key={src}` changes, **the iframe is remounted and the VNC/WebSocket session reconnects** on every toggle. Nothing is sent to the backend or the agent; no lock, no flag, no message. The `control` state is lost on any remount (switching right-panel tabs, closing the panel, page reload) and is reset to view-only by `pause()`.
5. **Power button**: when on -> `pause()`: sets `paused=true`, `control=false`, drops the view *first* (comment: E2B resumes a paused computer when traffic reaches it), then `POST /api/me/computer/pause`; on failure toast "Could not stop the computer. Try again.". When off -> `turnOn()`. Off text: "Your computer is off. Nothing is billed; files are kept."
6. **Header**: dot + label "Live" (url held) / "Off" / "Starting"; "Agent's desktop" vs "Your desktop"; **uptime** `HH:MM:SS` from `now - startedAt` (1 s `setInterval`, wraps after 24 h per the code comment; `startedAt` is `sbx.getInfo().startedAt` from the backend).
7. **Expand**: toggles `expanded`; the same `<section>` becomes `fixed inset-4 z-50` over a backdrop (not moved in the tree, so the iframe is not remounted); Escape or backdrop click closes.
8. **Activity list**: `useComputerSteps()` -> `ToolRow` per step; "No computer steps yet." when empty.
9. **Chat -> panel coupling** (`chat.tsx` 345-392): one pass over `agent.messages` collects tool parts whose name starts with `computer_` or equals `browser` or `app` (`usedComputer`, `computerSteps`); if any is in a running state -> `usingComputer`; `asking && usedComputer` (a pending `ask_question` after computer use) also counts. Effects call `setComputerBusy`, `setComputerSteps`, `setComputerSession(agent.session.sessionId, chatId)` (cleanups reset). `DashboardShell` (`dashboard-shell.tsx` 36-41) on `computerBusy`: `openPanelTab("computer")` and, on desktop when collapsed, `panel.resize("40%")`. Phones use a sheet. `download_file`/`share_file`/`media`/`view_file` are **not** counted as computer steps.
10. A new chat never shows the previous chat's screen: an effect on `session` resets `view` and `retries`.

### 4.3 Complete user flow (take control, end to end)
1. Agent works with the panel open (auto-opens). The user sees the agent's desktop, view-only.
2. Agent hits a captcha -> calls `ask_question` ("click Take control, solve it, answer Done"). The question card appears in chat; the panel stays open.
3. User clicks **Take control** (iframe reloads without `view_only`); mouse/keyboard go over VNC to the X display of **that desktop** (x11vnc `-shared`, so other viewers can coexist).
4. User solves the captcha in the agent's Chrome (that profile is the agent's own; cookies merge into the shared jar when the next `browser`/`computer_browser` call finishes).
5. User clicks the button again ("Give control back": iframe reloads view-only) and answers **Done** in chat.
6. Agent continues with `browser read` from where the page is.

**Who has input focus / what the agent does meanwhile**: not coordinated by the system. There is no mutual exclusion: agent tools keep working if called (Chrome via CDP `Input.*`/`click_at_xy`, Cua via accessibility/background input) while the user's VNC events are injected into the same X server. The only coordination is the prompt convention (the agent is told to stop and wait for "Done" via `ask_question`; its turn waits for the user's answer). If the user takes control with no pending question, nothing prevents the agent from acting at the same time.

### 4.4 Frontend components
`ComputerPanel`, `useUptime` (same file); `RightPanel`/`TOOLS`/`TabsContent` (`right-panel.tsx`); `DashboardShell`; `ToolRow` (`messages.tsx`); shadcn `Button`; lucide icons (`MousePointerClickIcon`, `PowerIcon`, `MaximizeIcon`, `XIcon`, `LoaderCircleIcon`); `sonner` toast. Keyboard: Ctrl/Cmd+D opens the Computer tab (`TOOLS.computer.key = "d"`), Ctrl+P Files, Ctrl+` Terminal (window `keydown`, `preventDefault`). The Start tab has a card per tool. Inactive tabs **unmount** (Base UI Tabs; comment in `right-panel.tsx`), so switching from Computer to another tab destroys the iframe (stream disconnects, control resets) and returning re-runs status -> link -> stream.

### 4.5 Backend APIs (apps/backend/src/computer.ts; internals are #1)
- `GET /api/me/computer?session=ID` (zod `session` string max 200, optional) -> `userDesktop(db, user.id)` (starts/resumes/creates), `agentDisplay(sbx, session)` (runs `k4-agent --peek NAME`; if the agent has a display it **restarts whatever stopped** with `k4-agent NAME` and `ensureXfce`; returns N or null), `streamToken(streamKey, 5900 + (display ?? 0))` (JWT HS256 `{host:"localhost", port}`, 15 min), URL `https://<sbx.getHost(6080)>/vnc.html` with the params above, `startedAt` from `sbx.getInfo()`. Response `{url, desktop: "yours"|"agent", startedAt}`.
- `GET /api/me/computer/status` -> `{on: boolean}` via `computerOn` (`Sandbox.getInfo(...).state === "running"`; false if no row or on error; never resumes).
- `POST /api/me/computer/pause` -> `{paused: boolean}` via `pauseComputer` (`Sandbox.pause`, retries on `ServiceBusyError` up to 3 attempts with 1 s, 2 s backoff; false if the user has no computer).
- All behind `requireUser` (bearer token via `userFromBearer`, then rate limit: reads 240/min in-memory, writes 60/min DB counter) and the global CORS allow-list (`allowedOrigin`). Client: `apps/web/src/lib/api.ts` `hc<AppType>` adds `Authorization: Bearer <Neon Auth token>` and retries once on 401 after `forgetToken()`.

### 4.6 DB
`user_computer` (see 1.6) read/written by `userDesktop`; `rate_limit` (write limiter).

### 4.7 External
E2B sandbox host `getHost(6080)` (public traffic allowed; the computer's firewall admits only 6080 and 49983 from outside), noVNC + websockify (JWTTokenApi plugin) on the VM, x11vnc, `jose` for the token.

### 4.8 Connections
Chat stream (busy/steps/session), ask_question flow, right-panel tabs, Terminal (same computer), file tools, agents' Linux users, `chat-ui.ts` store.

### 4.9 Technologies
Next.js 16.4.6, React 19.3.0, zustand ^5.1.0, lucide-react ^1.73.0, Hono 4.13.18 RPC client, noVNC (served from the VM), jose ^6.2.17.

### 4.10 Security
- The live stream never passes through the backend; the browser connects to the sandbox. Locks: the signed JWT (names the VNC port, 15 min, checked by websockify at connect), the VNC password (`stream_password`, handed only to the owner via the authenticated GET) and the VM's iptables policy (only 6080 and envd 49983 reachable; other TCP dropped).
- `GET /api/me/computer?session=` resolves a display only on the **caller's own** computer, so another user's session id exposes nothing.
- **View-only is client-side only**: `view_only=true` is a noVNC URL parameter. The backend issues no read-only tokens; the same token/password allow full control if the URL is edited. The VNC password is in the iframe URL query string.

### 4.11 Errors, edge cases, limitations
- Link fetch failure (non-ok or network error) -> `error` state with Try again.
- The token lasts 15 minutes and is verified only when the stream connects; noVNC's automatic reconnects reuse the same URL/token (code comment). The panel never refreshes the URL on its own: it fetches only on `attempt`/`session`/`busy` changes and skips the fetch while the same agent desktop is shown. So **after 15 minutes a reconnect (not an already-open connection) presents an expired token** and would keep failing until the panel remounts (switch tab and back, power off/on, reload). What noVNC displays then is inferred.
- Opening the Computer tab on a paused computer shows "Your computer is off"; an agent starting a computer tool un-pauses the panel (`busy`).
- Idle timeout: the computer is created with `timeoutMs = IDLE_MS (5 min)`, `onTimeout: "pause"`, `autoResume: true`. Watching or controlling through the live view has **no keep-alive** in this code (only Terminal typing calls `sbx.setTimeout`; `userDesktop`'s connect resets the timer). Whether E2B counts proxied websocket traffic as activity is **unknown**. A user controlling for more than 5 minutes without agent calls or panel refetches might see it pause; resume would depend on E2B's `autoResume` (the `pause()` comment says E2B resumes on traffic). Unverified.
- The agent's `warm` cache lives in the agent process, so Stop in the panel does not clear it; the agent's next call within 60 s may hit a paused sandbox (handled by the retry path / E2B autoResume).

### 4.12 Background
Client timers: 1 s uptime ticker; up to 15 re-asks every 2 s while waiting for the agent desktop. Backend: none beyond #1.

---

## 5. Feature: Terminal tab (root shell on the computer)

### 5.1 Purpose
Let the user run commands on their own computer from the browser: right panel > Terminal ("Run commands on your computer", Ctrl+`).

### 5.2 How it works
Browser (xterm.js) <-> WebSocket `GET /api/terminal` (Hono `upgradeWebSocket`, `hono/bun`) <-> E2B PTY (`sbx.pty.create`).
- **Web** (`right-panel.tsx` `Terminal`, 270-321): dynamic imports `@xterm/xterm` (^6.0.0), `@xterm/addon-fit` (^0.11.0), `@xterm/addon-attach` (^0.12.0) + css inside the effect (no SSR). Colors from computed CSS. `term.open(el); fit.fit()`. `ws = new WebSocket(API_URL.replace(/^http/,"ws") + "/api/terminal")`, `binaryType = "arraybuffer"`. `onopen`: sends **one JSON hello** `{token: await getToken(), cols, rows}`, then loads `AttachAddon(ws)` (subsequent keystrokes go as raw frames; PTY bytes are written to the terminal). `onclose`: writes "[disconnected: reopen the tab to reconnect]". Cleanup closes the socket and disposes the terminal. Size is fixed at connect (a `ponytail` comment: no resize messages are sent).
- **Backend** (`apps/backend/src/terminal.ts`): `allowedOrigin(origin)` first (403 otherwise; cross-site WebSocket hijacking guard). First message parsed with zod `Hello {token 1..8192, cols int 10..500, rows int 5..200}`; `userFromBearer("Bearer " + token)`; `overLimit(db, "terminal:<userId>", 10, 60_000)` (10 opens/min); failure -> `ws.close(1008, "Unauthorized")`. Then `userDesktop(db, user.id)` (**starts/resumes/creates the computer**, runs `ensureStream`), `sbx.pty.create({cols, rows, user: "root", cwd: "/root", timeoutMs: MAX_MS (60 min), onData: ws.send})`. `pty.wait()` rejection is swallowed and, when it settles, `ws.close()`. Later messages -> `sbx.pty.sendInput(pid, bytes)`; typing calls `sbx.setTimeout(IDLE_MS)` at most once a minute to keep the computer on. `onClose` -> `sbx.pty.kill(pid)`.

### 5.3 User flow
Open the Terminal tab (or Ctrl+`) -> xterm appears, connects, root prompt in `/root` -> type commands -> close tab / switch tab / `exit` -> "[disconnected: reopen the tab to reconnect]" -> reopen the tab for a new shell.

### 5.4 Frontend
`Terminal` in `right-panel.tsx`; `TOOLS.terminal` entry; Start-tab card.

### 5.5 Backend
`apps/backend/src/terminal.ts` (route mounted at `/api/terminal` in `index.ts`, which also exports Bun's `websocket`).

### 5.6 DB
`rate_limit` (key `terminal:<userId>`); `user_computer` via `userDesktop`.

### 5.7 External
E2B PTY API (`sbx.pty.*`), xterm.js.

### 5.8 Connections
Same VM as the agents and the panel. Terminal changes (files, packages, killed processes) are visible to agents immediately. The Terminal does **not** use the agent Linux users; it is root.

### 5.9 Technologies
xterm 6, Hono 4.13.18 (`hono/bun`), E2B `pty`, zod.

### 5.10 Security
Token not in the URL (first message), origin allow-list, per-user rate limit 10/min, 1 h max shell life. **The shell is root**: it bypasses the agents' restricted sudo, can read every agent's home, stop VNC/websockify/the firewall, edit `/etc/k4/*`, run `poweroff`, etc. The mode picker does not apply to it.

### 5.11 Errors/limits
Failed auth, rate limit or `userDesktop` failure all end as a closed socket (`open(...).catch(() => null)` -> 1008 "Unauthorized"; the UI shows only the generic disconnected line); no resize; PTY is SIGKILLed on socket close (running commands die); shell max 60 min; opening it wakes/bills the computer; output does not extend the idle timer, only input does.

### 5.12 Background
PTY lives on the VM until closed or 60 min; `pty.wait()` awaits exit.

---

## 6. Feature: UI reflection of computer state and tool errors

### 6.1 What the UI knows about the computer
Only three signals exist:
1. `GET /api/me/computer/status`, called **once on panel mount**; no polling, no push.
2. The answer of `GET /api/me/computer` (url, desktop type, startedAt), re-requested only on `attempt`/`session`/`busy` change and when not already showing this chat's agent desktop.
3. The tool parts in the chat stream (running/failed, error message, output).

There is **no heartbeat, WebSocket or health channel** for the live view or VM state. The header "Live" label means only that a url is held; the uptime clock is computed locally from `startedAt` and keeps ticking even if the VM is gone.

### 6.2 How a failing computer tool appears
- Non-zero exit / stderr: a normal result (`exitCode`, `stdout`, `stderr`) shown in the tool row's Details block as JSON; the row is not marked failed.
- Thrown error (sign-in missing, E2B errors, `"Could not start the computer."` after 3 attempts, errors rethrown after the single retry): eve marks the part `failed`; `ToolRow` shows the error status and `part.error.message` in destructive color in the expanded content; the same row appears in the panel's Activity list. The model also sees the error.

### 6.3 Dead-session handling
`chat.tsx isDeadSession` (HTTP 404, or error code `session_expired`/`session_stranded`/`session_not_active`) concerns the eve session, not the VM.

---

## 7. Feature: Agent desktop selection for the live view (`desktop: "yours" | "agent"`)

- The panel passes the eve session id; the backend asks the VM `k4-agent --peek <agentName>`. If the chat's agent never used the computer it has no display -> `desktop: "yours"` (VNC port 5900 = user's own `:0`). Once the agent runs its first computer tool, `k4-agent` assigns display N (VNC 5900+N) and the panel switches (via the busy-triggered refetch or the 2 s retry loop) to `desktop: "agent"`.
- If an agent gave its slot to a newer agent (LRU eviction), `--peek` prints nothing -> falls back to "yours".
- The agent's Chrome runs on that display; the user sees exactly what `browser` does.

---

## 8. REQUIRED ANSWERS: user takes control, then shuts down / logs out / kills VNC / closes the tab

Definitions: "control" is only a client flag (section 4). The backend and the agent keep no record of it. The user can act on the VM in three ways: the desktop in the iframe (their `:0` desktop or the chat agent's `:N`), the root Terminal tab, and processes launched inside the VM.

### 8.1 Summary table

| Scenario | What the code does | Agent's next tool call | UI | Recreated automatically? |
|---|---|---|---|---|
| **Shut down the machine from inside the VM** (XFCE shutdown menu, `poweroff` in Terminal as root) | **No handler anywhere.** No code detects a guest power-off. What E2B does to the sandbox afterwards is **unknown**. | Depends on the sandbox state (8.2) | iframe unchanged; no state change | Only if E2B reports the sandbox gone (`NotFoundError`) |
| **Log out of the desktop session** | User `:0`: self-heals in ~2 s (k4-keep loop) and on every connect (`ensureXfce`). Agent `:N`: restarted only when `k4-agent`/`agentDisplay` runs. | Tool still runs; desktop-dependent steps may fail until XFCE is back; browser tools may work | iframe blank/disconnected until recovered | Desktop session yes (VM not involved) |
| **Kill the VNC server** | User x11vnc restored <= 2 s by k4-keep; agent x11vnc by `k4-agent`; websockify by `ensureStream` | Unaffected (VNC is only the viewer) | noVNC retries every 1 s | Services yes |
| **Close the tab** | Nothing server-side; iframe and terminal socket close | Unaffected | none | Not needed; computer stays on until idle timeout |

### 8.2 Shut down the machine from inside the VM (as precisely as code allows)

1. **Nothing in the app detects it.** `computer-panel.tsx` has no health check; the backend has no webhook/poll; `computerOn()` runs only when the panel mounts and returns only `state === "running"`.
2. **What E2B does with a powered-off guest is unknown** (decided by E2B, not this repo).
3. **Next agent tool call** (`runOnComputer`):
   - With a `warm` entry (<60 s) the call is attempted against the dead sandbox; any error other than `CommandExitError` -> `warm.delete(userId)` and one more pass.
   - Second pass: `warmDesktop` -> `userDesktop` -> `Sandbox.connect(row.sandboxId)`:
     - **`NotFoundError`** (sandbox gone): row deleted, `create()` builds a **brand-new sandbox** from `k4-desktop` (new `sandbox_id`, `stream_password`, `stream_key`), `ensureStream`, then `k4-agent <name>` makes a fresh Linux user and desktop. The call then succeeds on the new machine. **The agent is not told**; files, installed packages, browser logins and open apps of the old VM are gone (a later `share_file`/`cat` on an old path returns "No such file."). The model sees no error unless a command depends on old state.
     - **`GuestUnresponsiveError`** (paused while hung): reconnect with `onResume: "reboot"` (cold boot from disk: files stay, apps close).
     - **Paused or running sandbox**: connect resumes it; the call works.
     - **Other error** persisting on the second pass (`attempt > 0`): rethrown -> tool part `failed`, message from E2B or `userDesktop` (for example `"Could not start the computer."` after 3 loop attempts). The model sees it; the UI shows it in red in the tool row and the Activity list. The next call starts from scratch.
4. **UI**: if the sandbox was replaced, the iframe still points at the **old sandbox host with an old token**. For `desktop === "agent"` the panel effect returns early ("Already showing this chat's agent desktop"), so **it does not fetch the new URL**; the stale stream stays until the panel remounts, the chat changes, or the user presses power off then on (`pause()` clears `view`, but it would also pause the new computer). If the view was `"yours"`, a `busy` change refetches and `setView` swaps in the new link only when `desktop`/`session` differ. noVNC retries forever (`reconnect=true`, 1 s), so the user sees a frozen/disconnected screen with the header still "Live" and the uptime still counting.
5. **Terminal**: `pty.wait()` settles when the shell dies -> `ws.close()` -> xterm prints "[disconnected: reopen the tab to reconnect]". Reopening runs `userDesktop` (resume/create) and gives a fresh root shell.

### 8.3 Log out from inside the VM

- **User's own desktop (`:0`)**: logging out leaves a `<defunct>` `xfce4-session` and kills x11vnc (code comment in `packages/shared/src/computer.ts` 110-112). The `k4-keep` loop (script `KEEP`, started by `ensureStream`, survives pause/resume) every 2 s restarts x11vnc if missing and, if no live (non-zombie) `xfce4-session` exists, `pkill`s leftover `xfwm4|xfdesktop|xfce4-panel|xfsettingsd|Thunar`, sleeps 1 s, runs `startxfce4`, waits 10 s. `ensureXfce(sbx,"user",":0")` also runs on every `ensureStream` (every `userDesktop` call: panel GET, terminal open, non-warm agent call) and disables the screensaver/locker. noVNC's `reconnect` picks the stream back up. No error reaches the agent or the UI.
- **Agent's desktop (`:N`)**: **no k4-keep-style loop** exists for agent desktops. Recovery happens only when `k4-agent <name>` runs (`up "xfce4-session" || startxfce4`, plus x11vnc/Chrome/cua-driver restarts; `up` uses `pgrep -f`, and the `ensureXfce` comment says a logged-out session's defunct process is still counted by pgrep, so whether `k4-agent` alone restarts XFCE is **unknown**) or when `agentDisplay`/`ensureXfce` runs (panel GET with `?session=`; clears leftover wm processes, restarts XFCE for the agent user, waits up to 60 attempts). `runOnComputer` runs `k4-agent` only if the agent was not confirmed in the last 60 s and **never calls `ensureXfce`**; the panel GET is not repeated while the agent view is shown. Consequence: browser tools keep working if Chrome is still alive (started by `k4-agent` via `setsid`, not by the session; survival after logout is **unknown**), desktop-app tools (`app`/`computer_app`) may return Cua errors in stdout/stderr (for example "No app window is open. Use action open first." from `app`'s `pick()`; other driver errors unknown), and the iframe shows a blank or disconnected screen until a `GET /api/me/computer?session=` re-runs (panel remount or chat change; not automatic).
- The Terminal (root, `/root`) is unaffected by desktop logout.

### 8.4 Kill the VNC server

- `x11vnc` for `:0`: `k4-keep` (2 s loop: `pgrep -u user -x x11vnc || x11vnc -bg ...`). noVNC `reconnect=true`, `reconnect_delay=1000` returns in a few seconds; the token stays valid up to 15 min from issue.
- `x11vnc` for agent N: restored by `k4-agent` (`up "x11vnc -display :N " || bg x11vnc ... -rfbport 5900+N`) on the agent's next `runOnComputer` pre-step (if >60 s since last confirm) or by `agentDisplay` (panel GET). Agent tool results never depend on VNC, so they are unaffected.
- `websockify` (6080)/noVNC: not covered by `k4-keep`. `ensureStream` (every `userDesktop`) checks x11vnc, k4-keep, `pgrep -f '[t]oken-plugin JWTTokenApi'`, the iptables DROP rule and the sudo/install files; if any is missing it rewrites keys/files, reapplies the firewall and restarts websockify, waiting until `:6080` listens. So websockify returns the next time anything calls `userDesktop` (panel GET, terminal open, non-warm agent call), not by itself. An already-loaded noVNC page keeps retrying; after websockify is back the reconnect needs a still-valid (15 min) token.
- No UI error is shown for any of these; the frame shows whatever noVNC displays.

### 8.5 Close the browser tab (or the Computer panel)

- The panel unmounts (also when switching right-panel tabs): iframe and websocket die; `control` state is lost; nothing is sent to the backend; closing the Terminal tab/socket kills its PTY (`onClose -> sbx.pty.kill`).
- The computer keeps running (x11vnc is `-forever -shared`); the agent continues unaffected. After E2B's 5-minute idle timer (`IDLE_MS`, reset by every `userDesktop` connect and by Terminal typing at most every 60 s; warm agent calls skip the reset) it **pauses** (`onTimeout: "pause"`): files, apps, logins kept.
- Reopen: the panel shows "Off" until `/status` says on, then GET `/api/me/computer` issues a fresh token/URL; control is back to view-only.
- If the user closes the tab **while holding control and the agent is blocked on `ask_question`**, the agent waits for the answer (eve session state; `sessionTimeoutMs` 7 days in `agent.ts`) until the user returns or answers from another tab; nothing hands control back automatically.

### 8.6 Is the computer recreated automatically?
- Yes **if E2B reports the sandbox as not found** (`NotFoundError`): `userDesktop` deletes the `user_computer` row and creates a new sandbox (`create()` uses `onConflictDoNothing`; the loser of a race kills its sandbox). Happens on the next agent tool call, panel GET or terminal open. The old VM's contents are lost.
- A pre-direct-stream row (`stream_key` null) is replaced once.
- `GuestUnresponsiveError` -> reboot-resume from disk (files kept).
- A powered-off-but-still-existing sandbox: **unknown**.

---

## 9. Cross-feature notes and gotchas (code-verified)

1. **Per-chat Linux user**: `agentName(sessionId)`; chat delete -> `removeChatUsers` (if computer on) else the hourly `maybeSweep` removes users whose session belongs to no chat (30 min grace, skips users running `bash /tmp/k4-*`).
2. **Eve skills vs user skills**: `browser-use`/`cua-driver` are bundled eve skills; user skills (`load_skill`) are read from R2 and never put on the computer.
3. **Tool-name coupling**: the web decides "computer step" by name (`computer_*`, `browser`, `app` in `chat.tsx`); the agent's Ask gating uses the `computer_*` prefix plus `browser`, `app` in `WRITE_TOOLS`. Renaming a tool requires changing both sides.
4. **Helpers**: each has its own desktop; the panel shows only the main chat's; limit 4 desktops vs up to 11 agents in the Admin chat or a group (main + 10 helpers; 2 in a normal chat).
5. **The panel does not poll**; stale URLs are possible (15-minute tokens, sandbox replacement).
6. **VNC password in URL** and **client-only view-only** (4.10).
7. **Retry-once** can double-run a timed-out command (1.2).
8. `settings-dialog.tsx` has no computer settings; no per-user switch to disable the computer.

---

## 10. Verified vs unknown

**Verified in code (read in full)**
- Tool names, schemas, labels, timeouts, result shaping (12 000/4 000 tail), error returns, exit-75 busy messages, retry-once logic, flock/slot mechanisms, cookie-jar merge, state file `~/.k4-app.json`, `session` spread order in `computer_app`.
- Mode logic: unknown mode = Ask; Plan hides the tools (`defineDynamic` null) and denies others; Ask = `user-approval` for `computer_*`, `browser`, `app`, `share_file`, `download_file`, `delete_file`, `media`, `video`, `use_connector`, Composio executor.
- Panel behavior: status on mount, paused by default, fetch-effect rules, 15x2 s retry, control = `view_only` URL flag with iframe remount, no backend/agent signalling, power button, expand, activity list, tab-unmount semantics, auto-open on `computerBusy`.
- Backend endpoints `/api/me/computer`, `/status`, `/pause`, `/api/terminal`: behavior, 15 min token, URL params, rate limits, origin check, root PTY, 60 min cap.
- Self-healing: `k4-keep` for `:0` (x11vnc, XFCE), `ensureStream` for websockify/firewall/sudo, `k4-agent` + `ensureXfce` for agent desktops, and which call paths trigger them.
- Sandbox-not-found -> automatic new sandbox; `GuestUnresponsiveError` -> reboot resume.
- DB: `user_computer`, `chat.eve_session_id`, `rate_limit`.

**Unknown / not verifiable from this repo**
- What E2B does when the guest OS is shut down (`poweroff`) from inside: killed, paused, errored or left "running", and therefore which `userDesktop` branch applies.
- Whether E2B throws a non-`CommandExitError` on a command timeout (so the retry re-runs it): inferred, not seen.
- Whether proxied live-view websocket traffic counts as activity for E2B's idle timer, and whether a sandbox paused by the 5-minute timeout resumes on websocket traffic (repo comments say E2B resumes on traffic).
- What noVNC displays on token expiry or disconnect (noVNC runtime is not in the repo).
- Whether an agent desktop's Chrome, x11vnc and cua-driver survive an XFCE logout of that agent's session, and whether `k4-agent`'s `pgrep -f xfce4-session` treats a defunct session as alive.
- Whether eve imposes its own tool-call timeout beyond the E2B `timeoutMs` values.
- Exact eve behavior for abort (`ctx.abortSignal`) beyond passing it to E2B.
- Runtime behavior of the web (nothing was run: no servers, builds or tests).


