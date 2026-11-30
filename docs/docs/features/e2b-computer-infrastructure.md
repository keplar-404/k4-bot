> **Documentation status:** Consolidated from prior feature documentation during documentation reorganization (2026-11-29).
> This file preserves detailed findings; verify against current code before treating behavior as runtime-confirmed.
> For navigation, see [README.md](./README.md).
# 01 - E2B Cloud Computer: Infrastructure and Lifecycle (server / sandbox side)

Scope: how each K4 user's single E2B cloud desktop is built (template), created, resumed, paused,
recreated, kept healthy, exposed (live view), locked down (firewall), reached by the backend
(HTTP + WebSocket), and cleaned up. The agent-facing tools (`computer_app`, `computer_browser`,
`computer_shell`, `browser`, `app`) and the web panel UI are documented by another agent (#2);
they are referenced here only where they touch the lifecycle.

All statements were checked against code read in full. Line numbers refer to the working tree at the
time of writing (branch `agent`, HEAD `f063100`). Where the answer depends on E2B platform behaviour
that cannot be seen from the repo, it is marked **UNKNOWN** or **INFERRED**. Code wins over any prose docs
(the former root `PROJECT.md` / `FEATURES.md` no longer exist in the working tree).

---------------------------------------------------------------------------------------------------

## 0. Overview and file inventory

### 0.1 One-paragraph summary

Every signed-in user owns exactly one E2B sandbox ("the computer"), created from the custom template
`k4-desktop` (Ubuntu 22.04 + XFCE from E2B's `desktop` template, plus Chrome, GIMP, LibreOffice
(from base), Cua Driver, Browser Use, yt-dlp, ffmpeg, iptables, python3-jwcrypto). The sandbox id and
two secrets (VNC password, JWT signing key) live in Postgres table `user_computer` (PK `user_id`).
The sandbox is created with `timeoutMs = 5 min`, `onTimeout: "pause"`, `autoResume: true`, so E2B
pauses it after 5 idle minutes (memory snapshot) and wakes it when traffic arrives. Every code path that
needs the computer calls `userDesktop(db, userId)`, which reads the row, `Sandbox.connect`s (resuming and
resetting the 5 min timer), recreates the sandbox if E2B no longer knows it, and then runs `ensureStream`,
an idempotent "make sure the VM is in the expected state" routine (Xvfb :0, XFCE, x11vnc, `k4-keep`
watchdog, websockify with JWT plugin, iptables firewall, sudoers + `k4-install`). The browser watches the
desktop through noVNC served by the VM itself (port 6080, public, token-gated); the backend only signs a
15 minute JWT naming the VNC port. Each chat's agent gets its own Linux user, X display, VNC port, Chrome
and Cua Driver daemon through `/usr/local/bin/k4-agent` (installed from `k4-agent.sh`).

There is **no background health-checker, no cron, no webhook from E2B, no heartbeat**. Health is verified
and repaired lazily: on every `userDesktop()` call (panel open/refresh, agent call with a cold cache, terminal
open), by a small watchdog loop inside the VM (`k4-keep`, user desktop only), and by `k4-agent` on each
agent call.

### 0.2 File inventory (my area)

| File | Lines | Role |
|---|---|---|
| `packages/shared/src/computer.ts` | 419 | Core: constants, firewall, sudoers/k4-install, watchdog script, `ensureXfce`, `ensureStream`, `streamToken`, `create`, `userDesktop`, `agentDisplay`, warm cache, `runOnComputer`, `computerOn`, `pauseComputer`, `agentName` |
| `packages/shared/scripts/computer-template.ts` | 70 | One-off template build script (`Template.build(...)`, name `k4-desktop`, 4 vCPU / 8192 MB) |
| `packages/shared/scripts/k4-agent.sh` | 100 | Installed in the image as `/usr/local/bin/k4-agent`; per-agent Linux user + display + VNC + Chrome + Cua Driver; slot allocation and LRU eviction (flock) |
| `apps/backend/src/computer.ts` | 64 | Hono router mounted at `/api/me/computer`: `GET /`, `GET /status`, `POST /pause` |
| `apps/backend/src/terminal.ts` | 91 | Hono WebSocket route `/api/terminal`: root PTY in the computer |
| `packages/shared/src/agent-users.ts` | 123 | Removal / sweep of agent Linux users (deleted chats); `sessionTree`, `removeChatUsers`, `sweepAgentUsers`, `maybeSweep` |
| `packages/shared/src/schema.ts` (L64-75) | 153 | `userComputer` table definition |
| `apps/backend/drizzle/0005_massive_supernaut.sql`, `0006_wandering_moira_mactaggert.sql`, `0008_tense_shinobi_shaw.sql` | - | Migrations that built `user_computer` (create; add `stream_password NOT NULL`; add nullable `stream_key`) |
| `apps/backend/drizzle/0002_drop_user_desktop.sql` | - | Dropped the older `user_desktop` table (history) |
| `apps/backend/src/auth.ts` | 31 | `requireUser` (Bearer JWT check + rate limit), `allowedOrigin` |
| `apps/backend/src/index.ts` | 97 | Mounts `/api/me/computer` (L73) and `/api/terminal` (L80), CORS, error handler, exports Bun `websocket` |
| `packages/shared/src/auth.ts` | 47 | `userFromBearer`: verifies Neon Auth EdDSA JWT against JWKS |
| `packages/shared/src/rate-limit.ts` | 57 | `overLimit` (DB counter), `overLimitInMemory` |
| `apps/backend/src/chats.ts` (L175-206) | - | Chat delete -> `sessionTree` + `removeChatUsers` |
| `apps/backend/src/files.ts` (L35-41, L125-132) | - | File delete -> `runOnComputer(REMOVE)` to delete the copy on the computer |
| `apps/ai-agent/agent/lib/computer.ts` | 25 | `onComputer(ctx, cmd, opts)` -> `runOnComputer` (caller side, area #2) |
| `apps/web/src/components/computer-panel.tsx` (247) and `right-panel.tsx` (Terminal fn, L267+) | - | The two web consumers of these endpoints (area #2 documents the UI in depth; summarised here) |

Third-party code consulted to resolve behaviour questions (read-only): `packages/shared/node_modules/e2b`
(v2.64.0 `dist/index.js`, `dist/index.d.ts`) and `packages/shared/node_modules/@e2b/desktop` (v2.5.0).

### 0.3 Component map

```
 Browser (apps/web)                          Backend (Hono/Bun)                       E2B cloud
 ------------------                          ------------------                       ---------
 ComputerPanel --GET /api/me/computer-----> myComputer router --userDesktop()------> E2B control plane
   iframe  <------- noVNC page+WS ---------------------------------------------+     (connect/create/pause/getInfo)
   (6080-<id>.<e2b domain>/vnc.html?...)                                        |
 Terminal tab --WS /api/terminal----------> terminal route --userDesktop()+PTY--> envd (49983) in the VM
                                                                                |
 ai-agent (eve) tools --runOnComputer()  (same shared/computer.ts, own process)-+--> VM: Xvfb :0, XFCE, x11vnc 5900,
                                                                                      websockify 6080 (JWT), k4-keep,
                                                                                      iptables, k4-agent -> users aXXXX
                                                                                      (Xvfb :N, x11vnc 5900+N, Chrome 9222+N)
 Postgres (Neon): user_computer(user_id, sandbox_id, stream_password, stream_key, created_at)
```

### 0.4 Computer lifecycle state machine (E2B state vs. app view)

E2B only exposes `state: 'running' | 'paused'` (`SandboxState`, `e2b/dist/index.d.ts`); a killed/expired-and-deleted
sandbox simply 404s (`Sandbox.getInfo` throws `SandboxNotFoundError`, `index.js` L6366-6374).

```mermaid
stateDiagram-v2
    [*] --> NoRow: user never used computer
    NoRow --> Running: userDesktop -> create() (Sandbox.create k4-desktop, INSERT user_computer)
    Running --> Paused: 5 min without connect/setTimeout (onTimeout=pause) OR POST /pause (Sandbox.pause)
    Paused --> Running: Sandbox.connect (userDesktop) = memory restore, timer reset to 5 min
    Paused --> Running: traffic to a public port / envd (autoResume=true; E2B-side, not driven by repo)
    Paused --> Running: connect fails with GuestUnresponsiveError -> connect(onResume:"reboot") = cold boot from disk
    Running --> Gone: killed on E2B side (console, plan limits, ...) -> connect throws NotFoundError
    Paused --> Gone: same
    Gone --> NoRow: userDesktop deletes the user_computer row
    NoRow --> Running: (same call) create() again, new password + key, all VM state lost
    Running --> LegacyReplaced: row exists with stream_key = NULL -> kill sandbox, delete row, loop
    LegacyReplaced --> NoRow
```

---------------------------------------------------------------------------------------------------

## 1. FEATURE: Per-user computer lifecycle (create / resume / reboot / recreate / pause / status)

### 1.1 Name and purpose
"The user's one cloud computer": provision, find, wake, recreate, pause and report on the single E2B
desktop that all of a user's chats and agents share. Functions: `create`, `userDesktop`, `computerOn`,
`pauseComputer` in `packages/shared/src/computer.ts`.

### 1.2 What it does and how it works internally

Constants (L12-14): `COMPUTER_TEMPLATE = "k4-desktop"`, `IDLE_MS = 5 * 60_000`.
E2B SDK (`@e2b/desktop`, `e2b`) is `import()`ed inside functions, so ordinary chat turns never load it
(file header comment L5-6; each function does `await import(...)`).

**`create(db, userId)` (L188-212)**
1. `Sandbox.create("k4-desktop", { resolution: [1280, 800], timeoutMs: IDLE_MS, lifecycle: { onTimeout: "pause", autoResume: true }, network: { allowPublicTraffic: true }, metadata: { userId } })`.
   The Desktop SDK's `create` (`@e2b/desktop/dist/index.js` L155+) creates the sandbox with `envs.DISPLAY=:0`, then
   `_start`: runs `Xvfb :0 -ac -screen 0 1280x800x24 -retro -dpi 96 -nolisten tcp -nolisten unix` in the background,
   waits for `xdpyinfo`, then `startXfce4()` and waits for xfce4-session/xfwm4/xfdesktop (60 s). If `_start` throws, the
   SDK kills the sandbox and rethrows.
2. Generates `streamPassword = randomBytes(12).toString("base64url")` (16 chars) and
   `streamKey = randomBytes(32).toString("base64url")`.
3. `INSERT INTO user_computer (user_id, sandbox_id, stream_password, stream_key) ... ON CONFLICT DO NOTHING RETURNING *`.
4. If no row came back (another request won the race) -> `sbx.kill().catch(()=>{})` and return `null` (caller loops and reads
   the winner's row).

**`userDesktop(db, userId)` (L215-275)** - the single entry point that every other path goes through.
Loop of at most 3 attempts (`for attempt < 3`), then `throw new Error("Could not start the computer.")`:
1. `SELECT * FROM user_computer WHERE user_id = ?`.
2. **Legacy row** (`row && !row.streamKey`, L235-240): computers made before the direct stream were private and had no key.
   Kill the sandbox (`Sandbox.kill(row.sandboxId)` from base `e2b`, errors ignored), delete the row, `continue`.
3. **Existing row with key** (L241-265): `Sandbox.connect(row.sandboxId, { timeoutMs: IDLE_MS })`.
   `connect` resumes a paused sandbox and sets the new timeout (SDK doc, `index.d.ts` "Connect to a sandbox. If the sandbox
   is paused, it will be automatically resumed"; body sends `timeout`, `index.js` L6687-6711).
   - If it throws `GuestUnresponsiveError` (a pause snapshot was taken while E2B's guest agent envd was not responding), retry
     `Sandbox.connect(id, { timeoutMs: IDLE_MS, onResume: "reboot" })`: cold boot from disk (files stay; open apps/processes are lost).
     `onResume: "reboot"` sends `memory: false` (`index.js` L6700).
   - Any other error that is not `NotFoundError` is rethrown. `NotFoundError` (note `SandboxNotFoundError extends NotFoundError`,
     `index.js` L176-198) means E2B deleted it: delete the row and fall through to create.
4. `got ??= await create(db, userId)`; `if (!got) continue` (lost the creation race).
5. `await ensureStream(got.sbx, got.streamPassword, got.streamKey)` (see Feature 5).
6. Fire-and-forget `maybeSweep(db, userId, sbx)` (hourly agent-user cleanup, Feature 8).
7. Returns `{ sbx, streamPassword, streamKey }`.

**`computerOn(db, userId)` (L386-395)**: row lookup; no row -> `false`; else `Sandbox.getInfo(sandboxId).catch(() => null)` and
`info?.state === "running"`. Never resumes or creates anything. Any failure (404, network, auth) reads as "off".

**`pauseComputer(db, userId)` (L402-419)**: row lookup; no row -> `false`; else `Sandbox.pause(sandboxId)` with up to 3 attempts
retrying only `ServiceBusyError` (HTTP 503) after 1 s then 2 s; returns `true` regardless of whether E2B said "already paused"
(SDK returns `false` for 409 but the code ignores the return value). `SandboxNotFoundError` (404) is thrown, not caught.

**Idle timer semantics.** The timer is reset by: `create` (`timeoutMs`), `Sandbox.connect` in `userDesktop` (`timeoutMs`), and
`sbx.setTimeout(IDLE_MS)` from the terminal route (at most once per 60 s while the user types). `runOnComputer`'s warm path
skips `connect` for 60 s (`FRESH_MS`) - safe because 60 s << 300 s (comment L304-305). Nothing in the repo refreshes the timer
while the user merely *watches* the live view (the panel calls `GET /api/me/computer` only on mount / chat change /
agent-busy change / retry, see 3.x). Whether traffic on the public ports or a running command extends E2B's timer is **UNKNOWN**
(E2B platform behaviour).

### 1.3 Complete user flow
1. User opens the Computer tab: panel calls `GET /api/me/computer/status` -> `{ on }`. If `on === true` it immediately calls
   `GET /api/me/computer?session=<eveSessionId>`; otherwise shows "Your computer is off. Nothing is billed; files are kept."
   so merely opening the tab never starts (or bills) a computer (`computer-panel.tsx` L40-55).
2. User clicks the power button ("Turn on") or the agent starts a `computer_*` tool (`busy` flips true) -> `GET /api/me/computer`
   -> backend `userDesktop` -> create or resume -> `ensureStream` -> returns the signed live view URL.
3. Computer runs; after 5 min without a `connect`/`setTimeout`, E2B pauses it (free while paused).
4. User clicks power button ("Turn off") -> panel drops the iframe first (E2B auto-resumes on traffic), then `POST /api/me/computer/pause`.
5. Any later panel open, agent call or terminal open calls `userDesktop` again, which resumes it (memory restore, so
   open windows/logins are still there), or cold-boots if it hung, or recreates if E2B lost it.

### 1.4 Frontend components involved
`apps/web/src/components/computer-panel.tsx` (`ComputerPanel`): calls `api.api.me.computer.status.$get()`,
`api.api.me.computer.$get({ query: { session } })`, `api.api.me.computer.pause.$post()`; shows "Off" / "Starting" / "Live",
uptime from `startedAt`, error state "Couldn't start your computer." + "Try again" (re-calls `turnOn`). Toast
"Could not stop the computer. Try again." when pause fails. (Area #2 covers UI details.)

### 1.5 Backend functions / endpoints
`@repo/shared/computer`: `userDesktop`, `computerOn`, `pauseComputer`, `create` (private). Endpoints: see Feature 3 section 3.5 (table).

### 1.6 Database
Table `user_computer` (Feature 9). `userDesktop` is the only writer (INSERT in `create`; DELETE on legacy/NotFound).

### 1.7 External services
E2B REST control plane via SDK: `POST /sandboxes` (create), `POST /v2/sandboxes/{id}/connect`, `POST /sandboxes/{id}/pause`,
`GET /sandboxes/{id}`, `DELETE /sandboxes/{id}`, `POST /sandboxes/{id}/timeout`. Auth by `E2B_API_KEY` read implicitly by the SDK
(no explicit key in the repo code; `.env` contents
were not read).

### 1.8 Connections to other features
Feature 3 (live view URL), Feature 5 (ensureStream), Feature 6 (`runOnComputer` -> `warmDesktop` -> `userDesktop`), Feature 7
(terminal opens through `userDesktop`), Feature 8 (sweep triggered from `userDesktop`), `files.ts` delete (calls `runOnComputer`).

### 1.9 Technologies
`e2b` ^2.64.0 (installed 2.64.0), `@e2b/desktop` ^2.5.0 (installed 2.5.0), `drizzle-orm` ^0.45.4, `jose` ^6.2.17, Bun.

### 1.10 Auth / security
All HTTP entry points are behind `requireUser` (Neon Auth JWT). The row is looked up by the authenticated `user.id`, so a
user can only ever reach their own sandbox. `streamPassword` is returned only by `GET /api/me/computer` (to the owner);
`streamKey` never leaves the backend (schema comment L71-72).

### 1.11 Errors, edge cases, limitations
- **Creation race**: handled by PK + `onConflictDoNothing`; loser boots a whole sandbox then kills it (wasteful; up to 2 extra
  attempts). No in-process lock/dedupe (no promise cache).
- **Orphan sandbox**: if the process dies between `Sandbox.create` and the INSERT, the sandbox stays on E2B (metadata `{userId}`
  is set but no code lists/cleans by metadata).
- **ensureStream failure after create**: row already exists, so the next call reuses the sandbox and re-runs `ensureStream`.
- **`NotFoundError` is deliberately broad** (also thrown by envd RPC NotFound). In `userDesktop` only the `connect` call is inside that
  `try`, so only API-level 404 reaches it.
- **Three-attempt cap**: persistent legacy/lost-race loops end in `"Could not start the computer."` -> HTTP 500 via `onError`.
- **`pauseComputer` on a missing sandbox** throws `SandboxNotFoundError` -> HTTP 500; the DB row is not cleaned (it is cleaned on
  the next `userDesktop`).
- **`computerOn` conflates** "paused", "deleted" and "E2B API error" as `false`.
- **Hobby/Pro limits**: `SandboxApi.setTimeout` SDK doc says max lifetime 24 h (Pro) / 1 h (Hobby). How this interacts with pause/resume is E2B-side (UNKNOWN).
- **Long agent commands**: `computer_shell` allows `timeoutSeconds` up to 600 s (`computer_shell.ts` L12-14), but the idle timer is
  only 300 s and is only refreshed by `connect` (at most once per 60 s, and only when a call starts). Whether E2B pauses a sandbox
  with a running command is **UNKNOWN**.

### 1.12 Background jobs / async
No scheduler. Async pieces: E2B's server-side idle timer (auto-pause), `maybeSweep` (fire-and-forget, hourly per process per user).

---------------------------------------------------------------------------------------------------

## 2. FEATURE: Template / image build (`k4-desktop`)

### 2.1 Name and purpose
Builds the E2B template every user computer starts from: `packages/shared/scripts/computer-template.ts`.

### 2.2 How it works
Run manually (comment L2-3): `cd packages/shared && bun --env-file=../../apps/ai-agent/.env scripts/computer-template.ts`.
Uses the E2B `Template` builder:
1. `Template({ fileContextPath: import.meta.dir }).fromTemplate("desktop")`. The base is E2B's `desktop` template (Ubuntu 22.04 +
   XFCE + LibreOffice, xfce4-terminal, gedit, galculator, pcmanfm, xpdf per the file comment L7-8). The base also provides
   noVNC under `/opt/noVNC` (the stream script `cd /opt/noVNC/utils/websockify` relies on it; the Desktop SDK's own novnc command
   uses `/opt/noVNC/utils/novnc_proxy`, `@e2b/desktop/dist/index.js` L437). x11vnc, xdpyinfo, netstat, scrot are likewise assumed
   from the base (the SDK invokes them) - not independently verified in the base image.
2. As root: `apt-get update`; download `google-chrome-stable_current_amd64.deb` from dl.google.com (Ubuntu's `chromium` is a snap stub);
   `apt-get install -y /tmp/chrome.deb gimp ristretto file-roller fonts-noto-core fonts-noto-color-emoji ffmpeg poppler-utils`; clean.
3. As `user`: `curl -fsSL https://cua.ai/driver/install.sh | bash` (Cua Driver, drives apps via accessibility tree); install `uv`
   (`astral.sh/uv/install.sh`); `uv tool install 'browser-use==1.0.6'` (pinned); sanity `cua-driver --version && browser-use --version`.
4. `.copy("k4-agent.sh", "/usr/local/bin/k4-agent", { user: "root", mode: 0o755 })`.
5. As root: install `cua-driver` to `/usr/local/bin`; install browser-use and `yt-dlp` system-wide with
   `UV_TOOL_DIR=/opt/uv/tools UV_TOOL_BIN_DIR=/usr/local/bin UV_PYTHON_INSTALL_DIR=/opt/uv/python`; `groupadd -f k4 && usermod -aG k4 user
   && install -d -m 2775 -g k4 /home/shared && ln -sfn /home/shared /home/user/Shared`; version checks for all tools.
6. As root: `apt-get install -y iptables python3-jwcrypto`; `python3 -c 'import jwcrypto' && iptables --version`.
7. `Template.build(template, "k4-desktop", { cpuCount: 4, memoryMB: 8192, onBuildLogs: defaultBuildLogger() })` (comment: room for the user's
   desktop plus up to 4 agent desktops).

Deliberately **not** in the image (written at every start by `ensureStream`, comment L45-46): `/usr/local/bin/k4-install`,
`/etc/sudoers.d/k4-agents`, `/etc/k4/stream-key`, `/usr/local/bin/k4-keep`. So old images get new rules after a code change.

### 2.3 User flow
Developer/operator only. Existing computers keep their old image (E2B sandboxes do not re-image); to give a user the new image
delete their `user_computer` row and the E2B sandbox (consistent with code: `userDesktop` only recreates on 404).
Exception: the `stream_key IS NULL` legacy-row replacement path.

### 2.4 Frontend
None.

### 2.5 Backend / scripts
`computer-template.ts` imports `COMPUTER_TEMPLATE` from `../src/computer` (single source of truth for the name).

### 2.6 DB
None.

### 2.7 External services
E2B template build API; Google (Chrome .deb), cua.ai (install script), astral.sh (uv), PyPI (browser-use 1.0.6, yt-dlp), Ubuntu apt mirrors.

### 2.8 Connections
`k4-agent.sh` (Feature 6) is baked in; `ensureStream` (Feature 5) assumes `iptables`, `python3-jwcrypto`, noVNC, group `k4`,
`/home/shared`, `k4-agent`, Cua Driver and Browser Use exist.

### 2.9 Technologies
`e2b` `Template` builder; Ubuntu 22.04; Google Chrome stable (unpinned, `current`); Cua Driver (installer script, version **not pinned**
in code; the installed version is unknown); `browser-use==1.0.6` (pinned); `yt-dlp` and `uv` latest at build time.

### 2.10 Security
Supply-chain: `curl | bash` installers and unpinned Chrome/yt-dlp at build time. `k4` group + setgid `/home/shared` (2775) gives all agents a shared folder.

### 2.11 Errors / limitations
Build fails loudly via the `&&` chains and version checks. `Template.build` has no local retry. No version tagging in code (name only);
`COMPUTER_TEMPLATE` has no version suffix, so rollbacks are not modelled. The sudoers rule is not part of the image, avoiding stale images.

### 2.12 Background jobs
None (manual script).

---------------------------------------------------------------------------------------------------

## 3. FEATURE: Live view (noVNC) with stream password + JWT token, and the `/api/me/computer` HTTP API

### 3.1 Name and purpose
Let the signed-in user watch (and optionally control) the desktop of the current chat's agent, or their own desktop, directly from the
browser, without the video passing through the backend.

### 3.2 What it does and how it works internally

Inside the VM (set up by `ensureStream`, Feature 5):
- `x11vnc -display :0 ... -rfbport 5900 -usepw` serves the user's own screen. Password file `~/.vnc/passwd` is written by
  `x11vnc -storepasswd <streamPassword>` (computer.ts L154-156). Agent desktops have their own x11vnc on `5900+N` using a copy of the same password
  file (`k4-agent.sh` L52-58, L88).
- **One** `websockify` on port 6080 (constant `WEBSOCKIFY`, L17-18):
  `cd /opt/noVNC/utils/websockify && exec python3 -m websockify --web /opt/noVNC --token-plugin JWTTokenApi --token-source /etc/k4/stream-key 6080 > /tmp/websockify.log 2>&1`,
  run as root, background, `timeoutMs: 0`. It serves noVNC's static pages (`/vnc.html`) and, for WebSocket connections, validates a JWT with
  its `JWTTokenApi` plugin using the key file `/etc/k4/stream-key` (written `chmod 600`, owner root) and connects to whatever
  `host`/`port` the token names. (The plugin is websockify's own code and is not in the repo; that it reads the key file as the HS256
  secret is **INFERRED** from the signer in `streamToken` and the comments.)
- Because the token names the target port, one websockify serves every screen (5900 = user, 5900+N = agent N).

Backend signing (`streamToken(streamKey, vncPort)`, L180-186): `jose` `SignJWT({ host: "localhost", port: vncPort })`, header `{alg:"HS256"}`,
`exp = 15m`, signed with `Buffer.from(streamKey, "base64url")`. websockify checks it once at connect; noVNC's auto-reconnect reuses the same
URL/token, so it is good for 15 minutes (comment L175-179). There is no refresh endpoint and the panel does not re-fetch the URL on a timer
(see 3.11).

`GET /api/me/computer` (`apps/backend/src/computer.ts` L24-56):
1. `requireUser` -> `userId`.
2. `userDesktop(db, userId)` (starts/resumes/recreates and heals the VM).
3. `agentDisplay(sbx, session)` if `?session=` given: asks the VM which display that eve session's agent owns (Feature 6). Else `null`.
4. `token = streamToken(streamKey, 5900 + (display ?? 0))`.
5. URL: `https://${sbx.getHost(6080)}/vnc.html` with query `autoconnect=true`, `resize=scale`, `path=websockify?token=<jwt>`, `password=<streamPassword>`,
   `reconnect=true`, `reconnect_delay=1000`.
6. `sbx.getInfo()` -> `startedAt` for the panel's uptime clock.
7. Response `200 { url, desktop: "yours" | "agent", startedAt: ISO }`.

The panel appends `&view_only=true` unless the user pressed "Take control" (`computer-panel.tsx` L123-124). View-only is purely a client-side noVNC URL
parameter; anyone holding the URL can remove it. Authorization to view is the token + password, not the flag.

### 3.3 Complete user flow
1. Panel mounts -> `GET /status` (cheap, no resume) -> if `on`, `GET /api/me/computer?session=ID`.
2. Backend returns the URL; panel renders `<iframe src=url key=src allow="clipboard-read; clipboard-write">`.
3. Browser loads `https://6080-<sandboxId>.<e2b-domain>/vnc.html?...` straight from the VM (public port), noVNC opens `wss://.../websockify?token=...`,
   websockify verifies the JWT and bridges to `localhost:<port>`; noVNC authenticates to x11vnc with `password`.
4. If the agent's desktop does not exist yet (`desktop: "yours"` while `session` is set and the agent is busy), the panel re-asks every 2 s up to
   15 times (`retries`, L97-105) until `desktop: "agent"` arrives.
5. "Take control" removes `view_only`; the iframe `src` changes, so it reloads and reconnects (`key={src}`).
6. "Open full view" restyles the same element (no remount, no reconnect).
7. Power button: see Feature 1 flow step 4.

### 3.4 Frontend
`ComputerPanel` (iframe + toolbar). Mounted only while the Computer tab is active (Base UI Tabs unmounts inactive tabs, `right-panel.tsx` comment L82-84), so a
closed tab makes no request and holds no stream.

### 3.5 Backend endpoints (verified)

All mounted by `apps/backend/src/index.ts` L73 `.route("/api/me/computer", myComputer)`; router-level `.use(requireUser)`. JSON errors only
(`notFound` -> 404 `{error:"Not found"}`, `onError` -> 500 `{error:"Internal Server Error"}` with request id logged; `HTTPException` passthrough).

| Method + path | Auth | Request | Handler behaviour | Response |
|---|---|---|---|---|
| `GET /api/me/computer` | Bearer JWT (`requireUser`); read rate limit 240/min/user in memory | query `session?: string (max 200)` validated by `@hono/zod-validator` | `userDesktop` + optional `agentDisplay` + `streamToken` + `sbx.getInfo` (above) | `200 {url, desktop: "yours"/"agent", startedAt}`; `400 {error:"Invalid request.", fields}` on bad query; `401`; `429`; `500` |
| `GET /api/me/computer/status` | same | none | `computerOn(db, userId)` (E2B `getInfo`; never resumes) | `200 {on: boolean}` |
| `POST /api/me/computer/pause` | same; write limit 60/min/user via DB counter `api-write:<id>` | none (no body) | `pauseComputer(db, userId)` | `200 {paused: boolean}` (`false` only when the user has no computer); `500` if E2B errors/404 |
| `GET /api/terminal` (WebSocket) | origin check + first-message token (Feature 7) | - | - | - |

Other global middleware (all in `index.ts`): request id, logger, `secureHeaders`, `compress`, 64 KB `bodyLimit` (11 MB for `POST /api/me/skills`, none for `/api/transcribe`), CORS limited by `allowedOrigin`
(prod: only `WEB_URL`; dev: any localhost). Zod 400s are rewritten to `{error:"Invalid request.", fields:[...]}` (L37-54).

`requireUser` (`auth.ts` L17-31): `userFromBearer` (EdDSA JWT verified against Neon Auth JWKS `NEON_AUTH_JWKS_URL`, `iss`/`aud` = auth origin, requires `exp` and
`sub`) -> 401 if invalid; GET/HEAD use `overLimitInMemory("api:<id>", 240, 60s)`, others `overLimit(db, "api-write:<id>", 60, 60s)` -> 429.

### 3.6 Database
Reads `user_computer.stream_password`, `stream_key`, `sandbox_id` (through `userDesktop`).

### 3.7 External services
E2B public proxy `https://6080-<sandboxId>.<domain>` (host from `sbx.getHost(6080)`), noVNC (in the image), websockify, x11vnc.

### 3.8 Connections
Feature 6 (`agentDisplay` decides which VNC port), Feature 4 (firewall makes 6080 the only live-view port), Feature 5 (starts the services), Feature 1.

### 3.9 Technologies
noVNC + websockify (`JWTTokenApi`, `python3-jwcrypto`), x11vnc, `jose` (HS256), Hono 4.13.18 + `@hono/zod-validator` ^0.9.1 + `zod` ^4.6.7.

### 3.10 Auth / security
- API: Neon Auth bearer token; per-user rate limits.
- Stream: 15 min HS256 JWT bound to one VNC port + the per-computer VNC password. The URL (with token and password in the query string) is only given to the
  authenticated owner. The password appears in the iframe URL and thus in the browser; it is `randomBytes(12)` base64url (16 chars). Classic VNC password auth only uses
  the first 8 characters (protocol property; not verified in repo).
- The sandbox is created with `network.allowPublicTraffic: true` because E2B otherwise needs an access-token *header*, which an iframe cannot send (comment L194-195); the in-VM
  firewall (Feature 4) and the token are the locks. The SDK's `trafficAccessToken` is not used.
- The `session` query is not checked against the user's chats; the agent user name is `a` + first 10 hex of SHA-256(sessionId) and exists only on this user's own VM, so a foreign
  session id resolves to nothing (comment backend `computer.ts` L33-34).
- `vnc.html` and noVNC static assets are served unauthenticated by websockify (only the WebSocket upgrade is token-checked) - **INFERRED** from `--web /opt/noVNC` plus
  `--token-plugin` semantics.

### 3.11 Errors / limitations
- No periodic token refresh: after 15 min a *reconnect* uses an expired token and keeps failing until the panel fetches a new URL (the panel re-fetches only on mount, chat change,
  agent-busy flip, or "Try again"). **INFERRED** from the comment "noVNC's reconnects reuse it, so it lasts 15 minutes" and the panel effect dependencies `[attempt, session, busy]`;
  the exact on-screen noVNC behaviour is not in the repo.
- Panel short-circuit: if already showing this chat's agent desktop (`view.desktop === "agent" && view.session === session`) the effect returns without a new GET (L80), so agent
  activity alone does not re-trigger `userDesktop`/`agentDisplay` healing from the panel.
- Idle pause while watching: viewing does not refresh the E2B timer (nothing in the repo does), so a user watching/controlling for >5 min with no agent/terminal activity depends
  on E2B behaviour (UNKNOWN whether proxied traffic extends the timer). If E2B pauses, `autoResume: true` is what lets noVNC's reconnect wake it.
- `GET /api/me/computer` can be slow on cold paths (create takes a while; `agentDisplay` up to 90 s via `k4-agent`); no server-side timeout besides each SDK call's own.
- `agentDisplay` swallows `k4-agent` failures; it still returns the display number, so the stream may point at a port that is not up yet.

### 3.12 Background / async
None server-side; the panel runs a 1 s uptime ticker and a retry timer (2 s x 15).

---------------------------------------------------------------------------------------------------

## 4. FEATURE: Firewall and privilege hardening inside the VM (iptables, `k4-install`, sudoers)

### 4.1 Purpose
The sandbox is public (see 3.10), so the VM closes its own ports; agents get no general root, only package installation by name.

### 4.2 How it works
`FIREWALL` (L23-30), executed as root in `ensureStream`:
```
iptables -F INPUT &&
iptables -A INPUT -i lo -j ACCEPT &&
iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT &&
iptables -A INPUT -p tcp --dport 49983 -j ACCEPT &&   # E2B envd (has its own token)
iptables -A INPUT -p tcp --dport 6080  -j ACCEPT &&   # websockify / noVNC (JWT-gated)
iptables -A INPUT -p tcp -j DROP
```
Effect: from outside only TCP 6080 and 49983 answer. Raw VNC (5900+N), Chrome CDP (9222+N), Cua Driver sockets etc. are reachable only through loopback (websockify
forwards to `localhost`). Gaps visible in code: only the `INPUT` chain and IPv4 `iptables` (no `ip6tables`), only `-p tcp` is dropped (UDP/ICMP untouched), and the rules live in kernel
memory (they persist over pause/resume memory snapshots; lost on a cold reboot until `ensureStream` re-applies them).

Presence check (part of the `up` probe, L138): `iptables -C INPUT -p tcp -j DROP` (exit 0 only if that exact DROP rule exists).

`K4_INSTALL` (L35-41) written to `/usr/local/bin/k4-install` (mode 755):
```bash
#!/bin/bash
set -euo pipefail
[ $# -gt 0 ] || { echo "usage: sudo k4-install PKG..." >&2; exit 2; }
for p in "$@"; do [[ "$p" =~ ^[a-z0-9][a-z0-9+.-]+$ ]] || { echo "not a package name: $p" >&2; exit 2; }; done
apt-get update -qq
DEBIAN_FRONTEND=noninteractive exec apt-get install -y --no-install-recommends -- "$@"
```
`SUDOERS = "%k4 ALL=(root) NOPASSWD: /usr/local/bin/k4-install\n"` written to `/etc/k4/sudoers`, `chmod 440`, validated with `visudo -cf`, then moved to
`/etc/sudoers.d/k4-agents`; if validation fails the target is **removed** (agents lose sudo rather than keep an old rule) (L151). Agent Linux users are in group `k4`
(`useradd -G k4`, `k4-agent.sh` L53). The regex forbids a leading `-` so no apt options (`-o`) and no local `.deb` paths (comment L32-34).

Integrity probe (`LOCKED`, L45): `sha256sum -c --status` against the SHA-256 of the two files computed at import time; if either file is missing or differs, `up` is false and
`ensureStream` rewrites everything.

### 4.3 User flow
Invisible. Agents use `sudo k4-install PKG...`; the user's root Terminal tab has full root.

### 4.4 Frontend
None (agents learn about `k4-install` from the `computer_shell` tool description).

### 4.5 Backend functions
`FIREWALL`, `K4_INSTALL`, `SUDOERS`, `LOCKED`, `ensureStream` in `packages/shared/src/computer.ts`.

### 4.6 DB
None.

### 4.7 External
Ubuntu apt mirrors (via `k4-install`); E2B public-traffic model.

### 4.8 Connections
Feature 3 (6080 stays open), Feature 5 (applies it), Feature 6 (agents' sudo, group `k4`), Feature 7 (root terminal bypasses it by design).

### 4.9 Technologies
iptables (+conntrack), sudo/visudo, sha256sum, apt-get.

### 4.10 Security notes
- Window at (re)start: `iptables -F INPUT` then the appends are separate processes chained with `&&`, so INPUT briefly has no DROP. At first creation the sandbox is public from
  `Sandbox.create` until `ensureStream` finishes, but websockify/x11vnc/Chrome are not yet listening then (Xvfb uses `-nolisten tcp`).
- `x11vnc` is not started with `-localhost`; it relies on the firewall + VNC password.
- The `streamKey` file is root-only (`chmod 600`); agent homes are group-readable by `k4`; whether `~/.vnc/passwd` is mode 0600 depends on x11vnc `-storepasswd` (not verified in repo).
- Agents can read each other's homes by design (`chgrp k4`, `chmod 750`, `k4-agent.sh` L60-62).

### 4.11 Errors / limitations
The firewall command runs through `commands.run` (default 60 s timeout); a non-zero exit throws `CommandExitError` and aborts `userDesktop`. In that same shell line the pkill steps are separated
by `;` so they never abort it, and the final `{ { visudo ... && mv ...; } || rm -f ...; }` group returns success when visudo fails (sudo is just removed).
IPv6 and UDP exposure: **UNKNOWN** whether the sandbox has an IPv6 path from the public proxy.

### 4.12 Background
None.

---------------------------------------------------------------------------------------------------

## 5. FEATURE: In-VM boot services and self-healing (`ensureStream`, `ensureXfce`, `k4-keep`)

### 5.1 Purpose
Make every `userDesktop()` return a computer whose display, desktop session, VNC, websockify and firewall are all up, and keep the user's live view alive when something dies.

### 5.2 How it works

#### 5.2.1 `ensureStream(sbx, password, streamKey)` (L119-173) - idempotent, runs on every `userDesktop`
Order (every step is an SDK `commands.run`/`files.write`; default command timeout is 60 s, `defaultProcessConnectionTimeout = 6e4`, `e2b/dist/index.js` L5025):
1. **X server**: `xdpyinfo -display :0` as the default user (`user`). *Any* error (including "sandbox unreachable") is swallowed (`.catch(() => false)`). If false: start
   `Xvfb :0 -ac -screen 0 1280x800x24 -retro -dpi 96 -nolisten tcp -nolisten unix` (background, `timeoutMs: 0`, handle disconnected so it survives) and `waitAndVerify("xdpyinfo -display :0")`
   (10 s default). The SDK's `waitAndVerify` returns a boolean; **the repo ignores it** (no throw on timeout). This path exists because the SDK starts X only inside `create()`; after a cold reboot
   X is gone (comment L120-121).
2. **XFCE**: `ensureXfce(sbx, "user", ":0")` (5.2.2).
3. **Health probe** `up` (as root): all of
   - `pgrep -u user -x x11vnc`
   - `pgrep -fx 'bash /usr/local/bin/k4-keep'`
   - `pgrep -f '[t]oken-plugin JWTTokenApi'` (websockify with the JWT plugin)
   - `iptables -C INPUT -p tcp -j DROP`
   - `LOCKED` (k4-install + sudoers hashes).
   Exit 0 -> return (fast path). Any miss (or any error) -> full re-provision:
4. Write `/etc/k4/stream-key` (the base64url key, root), `/usr/local/bin/k4-install`, `/etc/k4/sudoers` (envd creates parent dirs on write, SDK doc `index.d.ts` L6024).
5. One root shell: `chmod 600 stream-key && pkill -f '[n]ovnc_proxy'; pkill -f '[w]ebsockify'; <FIREWALL> && chmod 755 k4-install && chmod 440 sudoers && { { visudo -cf ... && mv ... ; } || rm -f /etc/sudoers.d/k4-agents; }`.
   Note: this kills the running websockify (and thereby every open live-view WebSocket) before restarting it.
6. As default user: `mkdir -p ~/.vnc && x11vnc -storepasswd <password> ~/.vnc/passwd; pgrep -u user -x x11vnc || x11vnc -bg -display :0 -forever -wait 50 -shared -rfbport 5900 -usepw 2>/tmp/x11vnc_stderr.log`.
   The password file is rewritten each time (same value). The password is passed on the command line (visible in `ps` briefly).
7. Write `/usr/local/bin/k4-keep` (the `KEEP` script, below), `chmod 755`, then (default user) `pgrep -fx 'bash /usr/local/bin/k4-keep' || setsid bash /usr/local/bin/k4-keep` in background, disconnected.
   The watchdog therefore runs as user `user` (no `user:` option given; SDK `defaultUsername = "user"`).
8. Start websockify as root (background, `timeoutMs: 0`), then `waitAndVerify("netstat -tuln | grep ':6080 '", stdout non-empty)` (10 s; result again ignored).

#### 5.2.2 `ensureXfce(sbx, user, display)` (L57-108) - also used for agent desktops
1. As `user`: write `~/.config/autostart/{xfce4-screensaver,light-locker,xscreensaver}.desktop` with `Hidden=true`, `pkill -x` those screensavers, `DISPLAY=<d> xset s off -dpms`
   (errors ignored). Reason: an idle-locked desktop can't be unlocked by an agent (comment L65).
2. Probe as root: `ps -u <user> -o stat=,comm= | grep -qE '^[^Z][^ ]* +xfce4-session$'` - a *non-zombie* `xfce4-session`. A logout leaves `[xfce4-session] <defunct>` that plain `pgrep` still
   counts (comment L58-63), hence this `ps`-based check. If alive -> return.
3. Else: `pkill -u <user> -f '^(xfwm4|xfdesktop|xfce4-panel|xfsettingsd|Thunar)'` (clear the dead session's WM/desktop, otherwise the new session cannot take the screen and input stops working), then start
   `setsid startxfce4 </dev/null >/dev/null 2>&1` as `user` with `DISPLAY` (agents: `bash -c '. /home/<user>/.k4env; exec startxfce4'` to join their own D-Bus), background, disconnected.
4. `waitAndVerify("pgrep -u <user> -x xfwm4 && pgrep -u <user> -x xfdesktop", exit 0, 60)` - up to 60 s; result ignored.

#### 5.2.3 `KEEP` watchdog (`/usr/local/bin/k4-keep`, L113-117)
```bash
while sleep 2; do
  pgrep -u user -x x11vnc >/dev/null || x11vnc -bg -display :0 -forever -wait 50 -shared -rfbport 5900 -usepw 2>>/tmp/x11vnc_stderr.log
  ps -u user -o stat=,comm= | grep -qE '^[^Z][^ ]* +xfce4-session$' || { pkill -u user -f '^(xfwm4|xfdesktop|xfce4-panel|xfsettingsd|Thunar)'; sleep 1; DISPLAY=:0 setsid startxfce4 </dev/null >/dev/null 2>&1 & sleep 10; }
done
```
Scope: **only the user's own desktop (`:0`, port 5900)**. Reason (comment L110-112): logging out of the user's desktop also ends x11vnc, so an open live view would retry forever; the loop restores both
within seconds and noVNC's reconnect picks them up. It survives pause/resume as a plain process in the memory snapshot. It does **not** restart Xvfb, websockify, the firewall or itself.
(That a logout ends x11vnc is the author's comment; the mechanism is not verified here.)

#### 5.2.4 Timing facts derived from the scripts
- x11vnc dies -> back within ~2 s (next loop tick; `-bg` returns immediately).
- XFCE session gone -> next tick (<=2 s) pkills leftovers, waits 1 s, relaunches, then sleeps 10 s before looking again; effectively ~3 s plus XFCE start time.
- If `startxfce4` keeps failing (e.g. Xvfb dead), the loop retries about every 13 s forever; x11vnc retries every 2 s.

### 5.3 Complete flow (cold path)
```mermaid
sequenceDiagram
  participant API as backend/agent process
  participant E2B as E2B API
  participant VM as VM (envd)
  API->>E2B: Sandbox.connect(id, {timeoutMs:5min})  (or create)
  E2B-->>API: running sandbox handle
  API->>VM: xdpyinfo -display :0 (errors swallowed)
  alt no X
    API->>VM: Xvfb :0 (bg) + wait xdpyinfo
  end
  API->>VM: ensureXfce(user,:0): screensaver off, ps probe, startxfce4 if no live session
  API->>VM: up-probe (x11vnc, k4-keep, websockify JWT, iptables -C, sha256 LOCKED)
  alt all up
    API-->>API: return
  else something missing
    API->>VM: write stream-key, k4-install, sudoers; kill websockify; iptables rebuild; visudo
    API->>VM: x11vnc -storepasswd; start x11vnc if absent
    API->>VM: write + start k4-keep (if absent)
    API->>VM: start websockify (bg) + wait :6080
  end
```

### 5.4 Frontend
None directly. Observable only as the stream reconnecting.

### 5.5 Backend functions
`ensureStream`, `ensureXfce`, `KEEP`, `WEBSOCKIFY` in `packages/shared/src/computer.ts`; `agentDisplay` also calls `ensureXfce` for agents (Feature 6).

### 5.6 DB
Uses `streamPassword`/`streamKey` passed in from the row.

### 5.7 External
E2B envd (command/file APIs). Binaries from the image: Xvfb, xdpyinfo, startxfce4, x11vnc, python3 websockify (+jwcrypto), iptables, netstat, visudo.

### 5.8 Connections
Features 1, 3, 4, 6, 7; `userDesktop` is the only caller of `ensureStream`.

### 5.9 Technologies
Xvfb, XFCE4, x11vnc, noVNC/websockify, iptables, bash, `@e2b/desktop` helper `waitAndVerify`.

### 5.10 Security
Root-only key file; firewall; VNC password; `k4-keep` runs unprivileged (user `user`).

### 5.11 Errors / limitations
- `waitAndVerify` results are ignored in both `ensureStream` and `ensureXfce`: if X/XFCE/websockify never come up, `userDesktop` still returns success and the problem shows up later (blank live view).
- The probe is process-existence based, not port-liveness based (a hung-but-alive websockify counts as "up").
- **No locking** around `ensureStream`: concurrent callers (panel GET + agent call + terminal) can each run the re-provision branch; a second `pkill websockify` can kill the first one's freshly started
  process, after which that caller's own start/wait may or may not recover (last starter wins). Timing dependent; inferred from code structure, not reproduced.
- Probe cost on a healthy computer is several SDK round trips (xdpyinfo, ensureXfce x2-3, `up`).
- Cold boot (`onResume:"reboot"`): stale `/tmp/.X11-unix/*` or `/tmp/.X*-lock` after reboot, and whether `/tmp` is cleared at boot, are **UNKNOWN** (affects `k4-agent` display reuse after reboot).

### 5.12 Background
`k4-keep` (in-VM, 2 s loop). Everything else is on demand.

---------------------------------------------------------------------------------------------------

## 6. FEATURE: Per-agent desktops (`k4-agent`) and command execution (`runOnComputer`, warm cache)

### 6.1 Purpose
Give every chat's agent (eve session) its own Linux user, X display, XFCE, VNC port, Chrome (CDP) and Cua Driver daemon on the shared VM, and run agent commands there. (Tool-level behaviour belongs to area #2; the infrastructure is here.)

### 6.2 How it works

**Naming.** `agentName(sessionId) = "a" + sha256(sessionId).hex.slice(0,10)` (L50-51). The regex `^a[0-9a-f]{10}$` is enforced in `k4-agent.sh` L17 and `agent-users.ts` L18.

**`k4-agent NAME` (root, `k4-agent.sh`)**
- Takes a global `flock` on `/var/lib/k4/.lock` (fd 9; closed for children with `9>&-`).
- Slot registry: file `/var/lib/k4/<name>` containing display number `n` (1..`K4_MAX_AGENTS`, default 4). `--peek NAME` prints `n` if the file exists, else nothing, and exits without side effects.
- New agent: first free number in `1..max` (`grep -qsx "$i" "$state"/a*`). If all taken: evict the **least recently used idle** agent (`ls -tr`, skipping any user running a `^bash /tmp/k4-` command),
  `pkill -u old`, delete its state file and X socket/lock, reuse its `n`. If every agent is busy: stderr `All N agent desktops are busy. Try again in a moment.`, exit 75. `touch` on each use = LRU clock. Evicted users keep their Linux user and files; their desktop restarts on next use.
- First time for a user: `useradd -m -s /bin/bash -G k4`, symlink `~/Shared -> /home/shared`, copy `/home/user/.vnc/passwd` (same VNC password as the user's desktop).
- Every run: `chgrp k4 $home /home/user && chmod 750 ...` (all agents can read each other's and the user's home; write only their own), `install -d -m 2770 -g k4 /home/shared/.k4`.
- Idempotent start of each piece (`up` = `pgrep -u NAME -f <pattern>`): `Xvfb :N -screen 0 1280x800x24 -nolisten tcp` (then a fresh `dbus-launch`, writes `$home/.k4env` with `DISPLAY`, `DBUS_SESSION_BUS_ADDRESS`, `PATH`,
  `BU_CDP_URL=http://127.0.0.1:$((9222+N))`, `BU_NAME`, etc.), `startxfce4`, `x11vnc -display :N -forever -shared -wait 50 -rfbport $((5900+N)) -usepw`,
  `google-chrome --remote-debugging-port=$((9222+N)) --user-data-dir=$home/.chrome-agent --password-store=basic ... about:blank`, `cua-driver serve`. Background processes use `setsid -f runuser -u NAME -- bash -c ...` with logs `$home/.k4-<xfce|vnc|chrome|driver>.log`.
- Readiness loop: up to 120 x 0.5 s (60 s) waiting for Chrome `/json/version`, the Cua socket `$home/.cache/cua-driver/cua-driver.sock`, and a listener on `5900+N`; prints `N`; otherwise exit 4 "Agent desktop N did not come up".
- Port map: user's screen `:0`/5900; agent N: display `:N`, VNC `5900+N`, CDP `9222+N`.
- Note `up "xfce4-session"` is a plain `pgrep -f`, which (per the author's comment at computer.ts L58-63) still counts a logged-out `<defunct>` session, so `k4-agent` does not restart a logged-out agent XFCE; only `ensureXfce` (called from `agentDisplay`) does.

**`agentDisplay(sbx, sessionId)` (L281-296)** (used by `GET /api/me/computer?session=`)
1. `k4-agent --peek <name>` (root). Empty/failed/non-integer -> return `null` (no desktop yet, or its slot was given to a newer agent). Starts nothing.
2. Else `k4-agent <name>` (root, 90 s timeout, errors swallowed) to restart whatever stopped (screen, x11vnc, Chrome, Cua), then `ensureXfce(sbx, name, ":n")` (errors swallowed) to restore a logged-out desktop, then return `n`.

**`runOnComputer(db, userId, sessionId, command, opts)` (L337-383)**
```
loop attempt = 0,1:
  w = await warmDesktop(db, userId)            // OUTSIDE the try: its errors propagate immediately
  try {
    if agent not confirmed in last 60 s: sbx.commands.run("k4-agent <name>", {user:"root", timeoutMs:120_000}); mark confirmed
    sbx.files.write("/tmp/k4-<uuid>.sh", ". /home/<name>/.k4env\n{\n<command>\n} <<'K4_<uuid>'\n<stdin>\nK4_<uuid>\n", {user:<name>})
    r = sbx.commands.run("bash <path>; s=$?; rm -f <path>; exit $s", {user:<name>, cwd:/home/<name>, timeoutMs: opts.timeoutMs ?? 120_000, signal})
    return {exitCode, stdout: tail 12_000, stderr: tail 4_000}
  } catch (error) {
    if (error instanceof CommandExitError) return result(error)   // non-zero exit is a normal result, incl. k4-agent failures (exit 75 "busy", 4 "did not come up")
    warm.delete(userId); if (attempt > 0 || signal.aborted) throw error   // else: start over once
  }
```
The script file contains command + stdin (random heredoc terminator) so no shell quoting is needed; `tail()` keeps the end of long output.

**Warm cache (L301-330).** Module-level `Map<userId, {sbx, at, agents: Map<agentName, lastConfirmedMs>}>`, `FRESH_MS = 60_000`, `MAX_WARM = 50` (oldest dropped). A hit within 60 s skips the DB read, `Sandbox.connect`, `ensureStream` and (per agent) `k4-agent`.
`warmDesktop` has no in-flight de-duplication: parallel cold calls each invoke `userDesktop`. The map is per OS process (backend, ai-agent and any other importer each have their own); `pauseComputer`/Stop clears nothing in it.

### 6.3 User flow
1. A chat's agent calls a computer tool -> `onComputer` -> `runOnComputer`.
2. First call for that chat creates the agent Linux user + desktop (up to ~60 s); the UI flips `busy`, the panel opens and (if needed) turns the computer on, then polls until `desktop: "agent"`.
3. Subsequent calls within 60 s cost one file write + one run.
4. If all 4 desktops are busy the tool result is the string from `k4-agent` with exit code 75 (not an exception).
5. Deleting the chat removes the user (Feature 8).

### 6.4 Frontend
`computer-panel.tsx` (shows the agent desktop when `agentDisplay` returns a number); tool rows for steps (area #2).

### 6.5 Backend functions
`agentName`, `agentDisplay`, `warmDesktop`, `runOnComputer` (`packages/shared/src/computer.ts`); `apps/ai-agent/agent/lib/computer.ts` `onComputer` (userId from `appUserId(ctx.session.auth.current)`: only authenticator `neon-auth`, else `Error("Sign in to use your computer.")`) and `oneAtATime` (`flock -w 30 -E 75 /tmp/k4-app-$USER.lock`); `apps/backend/src/files.ts` L130 (delete a file's copy on the computer, not awaited).

### 6.6 DB
Reads `user_computer` (through `userDesktop`); `chat.eve_session_id` mapping is used by `files.ts` and the sweep.

### 6.7 External
E2B command/file APIs; Google Chrome; Cua Driver; Browser Use.

### 6.8 Connections
Features 1/5 (`userDesktop`), 3 (`agentDisplay`), 8 (cleanup shares the `flock`), agent tools (area #2).

### 6.9 Technologies
bash, util-linux (`flock`, `runuser`, `setsid`), `dbus-launch`, Xvfb, XFCE, x11vnc, Chrome with CDP, Cua Driver, uv-installed Browser Use 1.0.6.

### 6.10 Security
Separate Linux users; only sudo is `k4-install`; homes mutually readable by design; command text goes in a file written as the agent and run as the agent (no root path); `cwd=/home/<name>`.
`k4-agent` runs as root but validates the name regex; the name derives from a hash, not user text.

### 6.11 Errors / edge cases
- **Timed-out or connection-broken command is executed twice**: a command timeout is a `TimeoutError` (DeadlineExceeded -> `TimeoutError`, `index.js` L1861-1862), not a `CommandExitError`, so the `catch` clears the warm entry and runs the whole thing once more (unless the signal aborted). Whether the first process is killed on the VM is **UNKNOWN**.
- `userDesktop` failures inside `warmDesktop` are thrown to the caller immediately (no retry); failures of a warm sandbox (paused/killed/network) cause one retry through a fresh `userDesktop`.
- `k4-agent` failure (busy/not up) is returned as output with its exit code; the `agents` confirmation is not set, so the next call retries `k4-agent`.
- A 120 s/600 s command can outlive the 5 min idle timer (see 1.11).
- Within 60 s after "Stop", in the *same process*, the warm sandbox object is reused; whether that call wakes the paused sandbox via autoResume (likely) or errors/retries is E2B-dependent (**INFERRED**).
- Eviction: a fifth concurrent chat evicts the LRU idle agent's desktop (its Chrome/apps close, files stay); if none idle, exit 75.
- `K4_MAX_AGENTS` env var (default 4, read inside the VM; nothing in the repo sets it).

### 6.12 Background
Per-agent processes inside the VM (Xvfb, XFCE, x11vnc, Chrome, cua-driver) are long-lived; none is watched by a loop. They are re-checked only when `k4-agent` runs (agent call after >=60 s, or `agentDisplay`).

---------------------------------------------------------------------------------------------------

## 7. FEATURE: Terminal (root PTY over WebSocket) - `apps/backend/src/terminal.ts`

### 7.1 Purpose
Right panel > Terminal: an xterm.js shell as **root** on the user's own computer.

### 7.2 How it works
- Route `GET /api/terminal` (mounted `index.ts` L80) with WebSocket upgrade through `hono/bun` `upgradeWebSocket`; `index.ts` exports Bun's `websocket` handler (L93-97).
- Pre-upgrade middleware: `allowedOrigin(c.req.header("origin") ?? "")` else `403 {error:"Forbidden"}` (blocks cross-site WebSocket hijacking; a request without an Origin header is refused too).
  `requireUser` is **not** used (browsers cannot set headers on a WebSocket).
- First message must be JSON `{ token: string(1..8192), cols: int 10..500, rows: int 5..200 }` (zod). Token verified with `userFromBearer("Bearer <token>")`; then `overLimit(db, "terminal:<id>", 10, 60_000)`.
  Any failure -> `open` returns `null` -> `ws.close(1008, "Unauthorized")`. Nothing touches the computer before this check.
- `open()` calls `userDesktop(db, user.id)` (so opening the terminal **starts/resumes** the computer) and `sbx.pty.create({ cols, rows, user: "root", cwd: "/root", timeoutMs: 3_600_000, onData: d => ws.send(Uint8Array) })`.
- `pty.wait().catch(()=>{}).finally(() => ws.close())` closes the socket when the shell ends or the connection to the VM breaks (comment: `kill()` is SIGKILL so `wait()` rejects; an uncaught rejection would crash Bun).
- Input: later messages are decoded to text and re-encoded; `sbx.pty.sendInput(pid, bytes)`. Keep-alive: if >60 s since the last extension, `sbx.setTimeout(IDLE_MS)` (fire-and-forget), so typing keeps the 5 min timer from expiring; output alone does not extend it.
- `onClose` -> `sbx.pty.kill(pid)`.
- A shell lives at most 1 hour (`MAX_MS`); the user opens a new one.

### 7.3 User flow
Open the Terminal tab -> xterm created, WebSocket opened, first message with `getToken()` + size -> computer starts if needed -> prompt. Close tab -> socket closes -> PTY killed. On disconnect the UI prints
`[disconnected: reopen the tab to reconnect]` (`right-panel.tsx`, `ws.onclose`).

### 7.4 Frontend
`Terminal` function in `apps/web/src/components/right-panel.tsx` (L267+): dynamic imports of `@xterm/xterm` ^6.0.0, `@xterm/addon-fit` ^0.11.0, `@xterm/addon-attach` ^0.12.0; URL `API_URL` with `http`->`ws` + `/api/terminal`; size is fixed at connect (comment: no resize messages; the backend would also drop binary frames since it text-decodes every message).

### 7.5 Backend
`terminal` Hono app, `open()`, `Hello` zod schema; `userFromBearer`, `overLimit`, `userDesktop`, `IDLE_MS`.

### 7.6 DB
`rate_limit` row `terminal:<userId>`; `user_computer` via `userDesktop`.

### 7.7 External
E2B PTY API.

### 7.8 Connections
Feature 1 (resume), Feature 5 (`ensureStream` runs on open), Feature 4 (the root shell is outside the agent privilege model; it can run `shutdown`, kill `k4-keep`, edit iptables, etc.).

### 7.9 Technologies
Hono 4.13.18 `hono/bun` WebSocket, zod 4, xterm.js 6, E2B `pty`.

### 7.10 Security
Origin allow-list; token in the first message (kept out of URL/logs); 10 opens/min per user; shell runs as root on the user's own computer only (derived from the authenticated user id).

### 7.11 Errors / limitations
No resize; text-only input path; 1 h cap; if `userDesktop` throws inside `open()` the `.catch(() => null)` converts it to close code `1008 "Unauthorized"` (misleading for infra errors); when the sandbox is down the only visible effect is a closed socket. Messages after the first are chained through `pty.then(...)`, so order is preserved.

### 7.12 Background
The E2B-side PTY process and the timer extension; no job runner.

---------------------------------------------------------------------------------------------------

## 8. FEATURE: Agent Linux-user cleanup (`agent-users.ts`) and chat/file hooks

### 8.1 Purpose
Remove the Linux users (and homes) of deleted chats so a long-lived computer doesn't accumulate agents.

### 8.2 How it works
- `REMOVE` root script (agent-users.ts L23-45): takes the same `flock /var/lib/k4/.lock` as `k4-agent`, resolves target names (explicit list, or all `a[0-9a-f]{10}` users not in `/tmp/k4-keep`), skips users running `^bash /tmp/k4-` ("busy"), skips users whose state file/home changed in the last `grace` minutes ("recent"), then `pkill`, `pkill -9`, removes X socket/lock and the state file, `userdel -r`.
  Only the user's home is removed; `/home/shared` and the shared cookie jar stay.
- `sessionTree(db, userId, sessionId)`: recursive CTE over `agent_event` rows of type `child.opened` (`data->>'sessionId'`) for that user, returning the session and all helper sessions.
- `removeChatUsers(db, userId, sessionIds)`: if `computerOn` is false -> `""` (a paused computer is never woken for this); else row lookup + `Sandbox.connect(sandboxId)` (no `timeoutMs` argument; effect on the idle timer **UNKNOWN**) and run `REMOVE` with `agentName(id)` names, grace 0.
- `sweepAgentUsers(db, userId, sbx)`: CTE of every `chat.eve_session_id` of the user plus helper sessions; writes them (as agent names) to `/tmp/k4-keep`; `REMOVE` with no names and grace 30 min removes every other agent user.
- `maybeSweep`: per-process `Map` limits it to once per hour per user, fire-and-forget with error logging; triggered from `userDesktop` step 6.
- Hooks: `apps/backend/src/chats.ts` L175-206: chat DELETE -> `sessionTree` read before deleting, a transaction deletes the `agent_event` rows and the `chat` row, then `void removeChatUsers(...)` (not awaited). `apps/backend/src/files.ts` L125-132: deleting a shared file also runs `runOnComputer(REMOVE, stdin=<name>)` as the chat's agent (this one **does** wake a paused computer; not awaited).

### 8.3 User flow
Delete a chat in the UI -> API removes DB rows and R2 files; if the computer is on its agent users go immediately, otherwise at the next computer start's sweep (at most hourly per process, and only users idle for >= 30 min).

### 8.4 Frontend
Chat delete button (outside this area).

### 8.5 Backend
`packages/shared/src/agent-users.ts`; `apps/backend/src/chats.ts`; `apps/backend/src/files.ts`.

### 8.6 DB
Reads `chat` (user_id, eve_session_id), `agent_event` (user_id, type = 'child.opened', data), `user_computer`.

### 8.7 External
E2B command/file APIs.

### 8.8 Connections
Features 1, 5, 6; shares the VM-side lock with `k4-agent`.

### 8.9 Technologies
Drizzle `sql` raw CTEs, bash.

### 8.10 Security
Names validated twice (TS `NAME` regex and bash `[[ =~ ]]`); only matching users can be removed; scoped to the authenticated user's own computer.

### 8.11 Errors
Failures are logged (`console.error`) and never block chat deletion. A brand-new chat is protected by the 30 min grace (its session id is saved slightly after start). A user with a running command is never removed.

### 8.12 Background
Hourly (per process, lazily) sweep.

---------------------------------------------------------------------------------------------------

## 9. FEATURE: Data model `user_computer`

### 9.1 Purpose
Maps a user to their sandbox and holds the live-view secrets.

### 9.2 Schema (`packages/shared/src/schema.ts` L64-75)
| Column | Type | Notes |
|---|---|---|
| `user_id` | `text` PRIMARY KEY | Neon Auth user id; **no foreign key** (that schema belongs to Neon; header comment L1-3) |
| `sandbox_id` | `text` NOT NULL | E2B sandbox id |
| `stream_password` | `text` NOT NULL | VNC password; returned only by `GET /api/me/computer` |
| `stream_key` | `text` NULL | base64url 32 bytes, HS256 secret for the stream JWT; `NULL` = legacy private computer, replaced on next use; never sent to clients |
| `created_at` | `timestamp` default now NOT NULL | |

Migrations: `0005` creates (`user_id`, `sandbox_id`, `created_at`); `0006` adds `stream_password text NOT NULL` (no default); `0008` adds `stream_key text`. The earlier `user_desktop` table was dropped in `0002`.
Relationships: logical only, by `user_id`, with `chat.user_id`, `agent_event.user_id`. One row per user (PK) enforces one computer per user and acts as the creation lock (`onConflictDoNothing`).
Secrets are stored in **plaintext** (unlike `user_provider_key.sealed`, which is encrypted).
Other tables touched by this area: `rate_limit` (`api-write:<id>`, `terminal:<id>`), `chat`, `agent_event`.
No sandbox run-state (paused/running) is stored: it is always asked from E2B.

---------------------------------------------------------------------------------------------------

## 10. Scenario analysis: the user takes control, then does something "inside the VM"

Preconditions common to all cases: the user pressed "Take control" (iframe URL without `view_only`), so noVNC input reaches x11vnc on the shown screen (5900 for "Your desktop", 5900+N for an agent desktop). The same
actions are also possible from the root Terminal tab. The repo contains **no code that detects any of these events**: there is no event/webhook from E2B, no heartbeat from the backend, no polling by the panel after
the first GET. The app reacts only when the next request goes through `userDesktop()` / `computerOn()` / the warm cache, or when the in-VM `k4-keep` loop notices.

### 10.1 (a) User shuts the machine down from inside (`shutdown`, `poweroff`, `halt`, XFCE "Shut Down")

What the code does:
- Nothing at the moment it happens. `k4-keep`, x11vnc, websockify and everything else die with the guest (if it truly powers off); no component in the repo is outside the VM and watching.
- Live view: the WebSocket drops; noVNC was configured with `reconnect=true&reconnect_delay=1000`, so it retries every second against `https://6080-<id>...`; what it displays while the host is gone is E2B proxy / noVNC UI behaviour (not in repo).
- Terminal tab: the PTY stream ends/breaks -> `pty.wait()` settles -> `ws.close()` -> UI writes `[disconnected: reopen the tab to reconnect]`. (If `shutdown` was run from the PTY itself, same path.)
- Panel `GET /status` (only on mount): `computerOn` -> `Sandbox.getInfo`; `state === "running"` is the only "on". A 404 or `paused` reads as off, and the panel then says "Your computer is off. Nothing is billed; files are kept." (which would be inaccurate if the sandbox was destroyed).
- The panel does not poll, so a user staring at a dead stream sees no app-level message until they act (power button / reload / chat change / agent busy flip).

What happens next depends on what E2B does with a guest that powered itself off - **UNKNOWN from the repo**. The three possibilities and the code path each would take (all traced):
1. **E2B removes the sandbox (API 404).** Next `userDesktop`: `Sandbox.connect` throws `SandboxNotFoundError`, which `extends NotFoundError` (verified `index.js` L176-198) -> row is **deleted** -> `create()` makes a **new sandbox with a new
   `stream_password` and `stream_key` and a new row**; everything on the old disk (user files, agent homes, installed packages, browser logins) is gone (R2 files remain). `ensureStream` runs on the fresh VM. User sees "Starting your computer..." then a new, empty desktop.
   `computerOn` would have returned `false`; `pauseComputer` would throw (500).
2. **E2B keeps it as `running` but the guest/envd is dead.** `connect` succeeds (it is a control-plane call; the SDK does not probe envd, `index.js` L6687-6711). In `ensureStream` the first probe `xdpyinfo` throws an unreachable/not-running
   error which is **swallowed as "no X server"**; the next call, `Xvfb ... background`, throws `SandboxUnreachableError`/`SandboxNotRunningError` (not caught) -> `userDesktop` rejects. No row deletion, no recreate, no retry (the loop only
   `continue`s for legacy rows and creation races). `GET /api/me/computer` -> 500 `{error:"Internal Server Error"}` -> panel shows "Couldn't start your computer." + "Try again" (which repeats the same failing call). Terminal: `open()` fails -> `.catch(()=>null)` -> close
   `1008 "Unauthorized"`. Agent call: `warmDesktop` is outside the `try`, so the error goes straight to the tool as an exception (a *warm* sandbox that died is caught, retried once through `userDesktop`, then thrown). The state persists until E2B's own 5 min
   timer acts on it (see 3).
3. **E2B treats it as stopped/paused (snapshot).** `connect` would resume it. If the snapshot was taken while envd was unresponsive, the SDK raises `GuestUnresponsiveError` and the code deliberately retries with `onResume: "reboot"` (cold boot from disk): files kept, open apps and all
   processes lost; `ensureStream` re-creates Xvfb, XFCE, x11vnc, `k4-keep`, websockify and the firewall (the `up` probe fails because processes/iptables are gone); agents' Xvfb/Chrome/etc. come back on the next `k4-agent`. A plain memory-restore resume would restore a
   running guest. Which of these applies after `poweroff` is **UNKNOWN**.

Whether `shutdown`/`poweroff` actually works inside this Firecracker-based sandbox image (systemd/logind present, `sudo` available to the default user, XFCE shutdown button wired up) is **UNKNOWN**; the Terminal tab is root, so permission is not an obstacle there.

### 10.2 (b) User logs out of the desktop session from inside (XFCE "Log Out")

Code evidence this was anticipated and handled (comments at computer.ts L57-63 and L110-112):
- User's own desktop (`:0`): the logout leaves `[xfce4-session] <defunct>` and (per the author) also ends x11vnc. `k4-keep` (as user `user`, 2 s loop) restarts `x11vnc` on its next tick, and when it sees no non-zombie `xfce4-session` it kills leftover `xfwm4|xfdesktop|xfce4-panel|xfsettingsd|Thunar`, sleeps 1 s and
  runs `DISPLAY=:0 setsid startxfce4 &`, then sleeps 10 s. noVNC's own reconnect (1 s) picks the stream up again. Net effect: a few seconds of black/frozen screen, then a fresh XFCE session (the old session's windows are gone because the session ended; this is what logout does, not something the repo adds).
  The sandbox, DB row, password, key and stream URL are all unchanged; no new request is needed. Independent of that loop, every `userDesktop()` also runs `ensureXfce(sbx,"user",":0")`, so the next panel/agent/terminal call would also repair it.
- Agent desktop (`:N`, only if the user took control of an agent screen and logged out there): **`k4-keep` does not cover it**. Its XFCE comes back only through `ensureXfce(sbx, name, ":N")`, which is called from `agentDisplay` (i.e. on a `GET /api/me/computer?session=...`). `k4-agent` (run before agent calls) uses a plain
  `pgrep -f xfce4-session` which counts a defunct session (per the author's comment), so it will not restart XFCE. The panel does not re-GET while it is already showing that agent's desktop, so the repair happens on the next mount/chat switch/"Try again". The agent's Chrome (separate process, CDP port) and Cua daemon are not
  tied to the XFCE session in the repo's design, so browser tools may keep working; desktop apps launched inside the session may have been closed by the logout (**UNKNOWN**).
- DB/sandbox: reused as is.

### 10.3 (c) User kills x11vnc or the keepalive (`k4-keep`)

- Kill **x11vnc of the user's desktop**: `k4-keep` relaunches it within ~2 s; noVNC reconnects. DB/sandbox unchanged.
- Kill **x11vnc of an agent desktop**: no loop; restored by `k4-agent <name>` (`up "x11vnc -display :N "` -> restart), which runs in `agentDisplay` (panel GET with that session) and in `runOnComputer` when that agent was last confirmed more than 60 s ago. Until then the stream for that agent
  reconnect-loops.
- Kill **`k4-keep`** (`bash /usr/local/bin/k4-keep`, runs as `user`; a root terminal can kill it): nothing restarts it. The user's x11vnc/XFCE then lose their automatic healing. It is revived only by the next `userDesktop()`: the `up` probe includes `pgrep -fx 'bash /usr/local/bin/k4-keep'`, so the probe fails and
  `ensureStream` runs its full branch (rewrite key/k4-install/sudoers, `pkill websockify`, firewall rebuild, x11vnc if missing, restart `k4-keep`, restart websockify). That full branch kills websockify, so an open live view drops once and then reconnects through noVNC (same token while it is still valid).
  `userDesktop` is triggered by: panel mount/chat change/agent-busy/"Try again", an agent call with a cold warm-cache (>60 s since the last call in that process), or opening the terminal. If nobody calls, nothing heals it.
- Kill **websockify**: same, no auto-restart; live view dead until the next `userDesktop()` (probe `pgrep -f '[t]oken-plugin JWTTokenApi'` fails).
- Kill **Xvfb :0**: `k4-keep` cannot restart it (x11vnc and `startxfce4` just fail repeatedly); next `userDesktop` runs `xdpyinfo` -> false -> restarts Xvfb :0, XFCE, then the probe.
- Root users can also delete the firewall rules; `iptables -C` then fails and the next `userDesktop` re-applies them.
- DB/sandbox are reused in every case; nothing is recreated.

### 10.4 (d) User closes the browser tab / the VNC iframe / the Computer tab

- The stream is browser to VM only; the backend sees nothing. websockify closes the connection; x11vnc runs with `-forever -shared`, so it stays up for the next viewer. No DB change, no recreate.
- The panel unmounts with the tab (Base UI Tabs unmount inactive tabs), so no more requests are made; no stop/pause is sent (the only pause calls are the power button and E2B's own idle timer).
- The computer keeps running until E2B's idle timer (5 min since the last `connect`/`setTimeout`/create) expires, then E2B pauses it (`onTimeout: "pause"`, memory kept) and it is free while paused. Agents that keep calling tools keep it alive (each cold call re-`connect`s with a fresh 5 min timer; warm calls do not).
  Whether bytes still flowing through the proxy during the session extend E2B's timer is **UNKNOWN**.
- Reopening: `GET /status` -> `Sandbox.getInfo`: `running` -> panel immediately fetches a new URL (new JWT, same password); `paused` -> panel stays "Off" until the user clicks "Turn on" (or an agent starts, `busy`), then `userDesktop` resumes it by `connect` (memory restore: open windows/logins are still there).
- If the tab was closed with the noVNC page still reconnecting, no cost is incurred beyond E2B's autoResume: note that stray traffic to a paused sandbox would auto-resume it (`autoResume: true`; this is why the panel drops the stream *before* calling pause, `computer-panel.tsx` L115-121).

### 10.5 Summary table

| Event | Detected by | Auto-repair | Next request reaction | DB row / sandbox | What the user sees |
|---|---|---|---|---|---|
| Shutdown/poweroff/halt | nothing proactive | none in repo | depends on E2B state: 404 -> delete row + create new; running-but-dead -> 500, no recreate; paused/unresponsive snapshot -> `onResume:"reboot"` | recreated only in the 404 case | stream drops and noVNC retries; terminal shows disconnected; panel error or fresh empty computer |
| Logout (user desktop) | `k4-keep` 2 s loop, and `ensureXfce` on every `userDesktop` | yes, seconds | nothing needed | reused | brief black screen, new XFCE session |
| Logout (agent desktop) | only `ensureXfce` via `agentDisplay` | on next panel GET with session | `k4-agent` alone does not fix XFCE | reused | empty X screen until repair |
| Kill x11vnc (user) | `k4-keep` | yes, ~2 s | - | reused | short freeze, reconnect |
| Kill x11vnc (agent) | `k4-agent` / `agentDisplay` | on next agent call (>=60 s) or panel GET | restart | reused | reconnect loop until then |
| Kill `k4-keep` / websockify / Xvfb | next `userDesktop` probe | no loop | full `ensureStream` branch (websockify restarted) | reused | live view dead until a request arrives, then one reconnect |
| Close tab | nothing | n/a | n/a | reused | nothing; auto-pause after 5 idle min |

---------------------------------------------------------------------------------------------------

## 11. Cross-cutting reference

### 11.1 Timeouts / TTLs / limits
| Item | Value | Source |
|---|---|---|
| Sandbox idle timeout then pause | 5 min (`IDLE_MS`), `onTimeout:"pause"`, `autoResume:true` | computer.ts L14, L190-193 |
| Timer refresh points | create; `Sandbox.connect` in `userDesktop`; terminal `setTimeout` (<= 1/min, only on keystrokes); `removeChatUsers` connect (no timeout arg: unknown effect) | computer.ts L246-253, terminal.ts L49-55 |
| Warm cache | 60 s per user/agent, max 50 users | computer.ts L306-307 |
| Stream JWT | HS256, 15 min, claims `{host:"localhost", port}` | computer.ts L180-186 |
| `userDesktop` attempts | 3 | L224 |
| Pause retry | 3 attempts on `ServiceBusyError`, 1 s then 2 s backoff | L410-418 |
| Command timeouts | `runOnComputer` default 120 s; `computer_shell` input 1-600 s; `k4-agent` run 120 s; `agentDisplay`'s `k4-agent` 90 s; SDK default for other commands 60 s | computer.ts, computer_shell.ts |
| Waits | Xvfb/netstat 10 s (ignored on timeout); XFCE 60 s (ignored); `k4-agent` readiness 60 s | computer.ts, k4-agent.sh L93-98 |
| Agent desktops | 4 at once (`K4_MAX_AGENTS`), LRU eviction, exit 75 when all busy | k4-agent.sh |
| Sweep | hourly per process per user; grace 30 min | agent-users.ts |
| Terminal | 10 opens/min/user, shell max 1 h, hello <= 8192 token chars | terminal.ts |
| API rate limits | GET 240/min/user (memory), writes 60/min/user (DB) | auth.ts |
| E2B plan caps | max lifetime 24 h Pro / 1 h Hobby per SDK doc | e2b d.ts (E2B-side, not verified) |

### 11.2 Concurrency and locking inventory
- Postgres: `user_computer` PK + `ON CONFLICT DO NOTHING` (creation race; loser kills its own sandbox, reloops).
- Process memory: `warm` map (no in-flight promise sharing), `swept` map; both per process, so multi-instance backends and the ai-agent do not share them.
- In the VM: `flock /var/lib/k4/.lock` shared by `k4-agent` and the `REMOVE` script; per-agent `flock /tmp/k4-app-$USER.lock` (ai-agent `oneAtATime`, 30 s wait).
- Unlocked: `ensureStream`/`ensureXfce` (idempotent but racy), `userDesktop` for one user across processes.

### 11.3 Error taxonomy (as handled in code)
| Error | Where | Handling |
|---|---|---|
| `NotFoundError`/`SandboxNotFoundError` on `connect` | `userDesktop` | delete row, recreate |
| `GuestUnresponsiveError` on `connect` | `userDesktop` | retry `onResume:"reboot"` |
| other `connect` error | `userDesktop` | thrown (HTTP 500 / tool exception / terminal 1008) |
| `ServiceBusyError` (503) on pause | `pauseComputer` | up to 3 attempts, then thrown |
| `CommandExitError` | `runOnComputer` | returned as `{exitCode, stdout, stderr}` |
| any other error in `runOnComputer` try | | clear warm entry, retry once (command can run twice), then throw |
| errors from `ensureStream` command steps | | thrown (except the swallowed `xdpyinfo` probe and ignored `waitAndVerify` results) |
| `k4-agent` failures in `agentDisplay` | | swallowed (returns the display number anyway) |
| `computerOn` failures | | `false` |
| terminal open failures | | close 1008 "Unauthorized" |

### 11.4 Environment / configuration touched by this area (names only; `.env` contents not read)
`E2B_API_KEY` (read by the SDK), `NEON_AUTH_JWKS_URL`, `WEB_URL`, `NODE_ENV`, `DATABASE_URL` (via `@repo/shared/db`), `PORT` (default 8787), `K4_MAX_AGENTS` (inside VM, default 4). No E2B domain or region is configured in code (SDK defaults).

### 11.5 Operational procedures evidenced in code/docs
- Build/refresh image: `cd packages/shared && bun --env-file=../../apps/ai-agent/.env scripts/computer-template.ts` (computer-template.ts L2-3).
- Give a user a new image: delete their `user_computer` row (and the E2B sandbox); next `userDesktop` creates from the new template (consistent with the code).
- Replace legacy: rows with `stream_key IS NULL` are replaced automatically.

---------------------------------------------------------------------------------------------------

## 12. Verified vs unknown

### Verified in code (read in full)
- One row per user, PK `user_id`; creation race resolved by `onConflictDoNothing` + kill loser; legacy `stream_key IS NULL` rows are killed and replaced; `NotFoundError` on connect deletes the row and recreates.
- Sandbox created with `timeoutMs 5 min`, `lifecycle {onTimeout:"pause", autoResume:true}`, `allowPublicTraffic:true`, `metadata {userId}`, 1280x800.
- `connect` is used for resume and timer reset; `GuestUnresponsiveError` -> `connect(onResume:"reboot")`.
- `SandboxNotFoundError extends NotFoundError`; `Sandbox.getInfo` throws it on 404; `connect` of a missing sandbox throws it (e2b 2.64.0 source).
- The three HTTP endpoints, their auth (`requireUser`), rate limits, response shapes, and the WebSocket terminal flow (origin check, first-message token, rate limit, root PTY, 1 h cap, keystroke timer extension).
- Stream design: JWT HS256 15 min naming a VNC port, key in DB (never sent), password in the URL, websockify on 6080 with JWTTokenApi and key file `/etc/k4/stream-key`.
- Firewall rules and the `iptables -C` probe; `k4-install` + sudoers + SHA-256 integrity probe; visudo failure removes sudo.
- `k4-keep` script text and scope (user desktop only); `ensureXfce` zombie-aware probe; `ensureStream` ordering and the swallowed `xdpyinfo` error; ignored `waitAndVerify` results.
- `k4-agent` slot allocation, LRU eviction, exit codes 75/4, per-agent ports and files; `agentDisplay` behaviour (peek, restart, swallow errors).
- `runOnComputer` retry-once semantics (including double execution on timeout), warm cache parameters, per-process scope.
- Agent user cleanup logic, hooks in `chats.ts`/`files.ts`.
- No periodic/health-check job, no E2B webhook handling, no heartbeat anywhere in these files.

### INFERRED (reasoned from code; not independently executed)
- websockify's `JWTTokenApi` reads `/etc/k4/stream-key` as the HS256 secret (plugin code not in repo).
- noVNC reconnects after the 15 min token expiry fail until the panel fetches a new URL.
- Concurrent `ensureStream` runs can kill each other's websockify.
- A call on a warm sandbox shortly after Stop probably wakes it through autoResume.
- `vnc.html` static assets are reachable without a token.
- A "running but dead guest" outcome after poweroff yields HTTP 500 and no recreation (derived from the code path, depends on E2B returning `running`).

### UNKNOWN (needs E2B platform knowledge or runtime testing)
- What E2B does when the guest runs `shutdown`/`poweroff`/`halt` (sandbox removed vs `running` vs `paused`), whether those commands even work in this image, and whether `getInfo().state` reflects it.
- Whether live-view traffic through the public proxy, or a long-running command, extends the E2B idle timer; whether E2B pauses a sandbox mid-command.
- Whether a timed-out `commands.run` leaves the first process running on the VM before the retry.
- Whether `/tmp` and X lock files are cleared on a cold boot (`onResume:"reboot"`), affecting agent display reuse.
- Why exactly logout ends x11vnc (author comment only); whether desktop apps survive an XFCE logout.
- IPv6/UDP exposure of the sandbox; whether the E2B hostname for port 6080 is `6080-<id>.e2b.app` or another domain (code uses `sbx.getHost(6080)`).
- Effect of `Sandbox.connect(id)` without `timeoutMs` (agent-users.ts) on the timer.
- Cua Driver actual installed version (installer unpinned).
- Whether `x11vnc -storepasswd` produces a 0600 file; effective VNC password length (protocol uses 8 characters).
- E2B plan limits (Hobby 1 h, Pro 24 h) beyond the SDK doc comment.

