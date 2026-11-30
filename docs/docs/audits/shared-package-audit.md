# Audit: `packages/shared` (`@repo/shared`)

Branch `agent`. Scope: the 34 git-tracked files of `packages/shared` (from `git ls-files packages/shared`).
Method: every file was read in full with the Read tool, with ONE exception: `src/provider-catalog.json` (12,685 lines). Lines 1-1800 of it were read directly. Lines 1801-12685 were analysed with read-only `node -e` scripts (stdout only) that parse the whole file, because paging the full 294 KB was not feasible in my context budget. See "Coverage" for the exact statement. `.env` files were not read. Nothing was modified, installed or run except read-only `git`, `grep`, `wc` and `node -e` commands.

Caveat for usage claims: "consumed by" lists come from `grep -w` over `apps/**/*.ts(x)` (excluding node_modules). Word matching is noisy for generic names (`Field`, `Saved`, `Config`, `Kind`, `catalog`); those are flagged where it matters. Consumers were confirmed by reading the `@repo/shared/...` import lines (full import list in section A).

---

## A. Folder Overview

**Package**: `@repo/shared`, private workspace package, `"type": "module"`, TypeScript source consumed directly (no build step: every `exports` entry points at a `.ts` file).

**Responsibility**: the single place for code and data that more than one app needs:
- the Drizzle/Postgres schema (`schema.ts`, `routines.ts`) and the `Db` type;
- request/credential policy and validation (auth token check, file policy, MCP URL policy, provider credential validation and encryption, skill upload validation);
- the model allowlist and the 57-provider model catalog;
- infrastructure clients (Cloudflare R2 via S3 API, the per-user E2B cloud computer, rate limiting);
- small agent utilities (time, math, memory note).

**Consuming apps** (verified by `@repo/shared` entries in each `apps/*/package.json` and by import lines):

| App | Imports | Used for |
|---|---|---|
| `apps/ai-agent` (eve agent) | `models`, `providers`, `schema`, `auth`, `mcp`, `rate-limit`, `time`, `routines`, `skills`, `computer`, `db` (type), `files`, `r2`, `memory`, `math`, `tools` (type) | agent model selection and BYOK provider building, bearer-token auth in the eve channel, event persistence, routines/schedules, skills tools, computer tool, file tools, calculate/time tools, memory provider |
| `apps/backend` | `auth`, `rate-limit`, `agent-users`, `files`, `r2`, `schema`, `computer`, `mcp`, `memory`, `providers`, `routines`, `skills` | HTTP API (auth middleware, chats, files, computer/terminal, MCP connectors, settings/memory, provider credentials, routines, skills) and `scripts/reseal-provider-keys.ts`; also the drizzle-kit schema source (`apps/backend/drizzle.config.ts` lists `packages/shared/src/schema.ts` and `routines.ts`) |
| `apps/web` | `models` (`ModelOption`, `Effort`, `findModel`, `defaultModelId`, `visionModels`), `files` (`typeOf`), `tools` (`SearchOutput` type) | model picker, file type icons, web-search result rendering |

`apps/web` does NOT import `@repo/shared/providers` (comment in `providers.ts`: "the catalog is too big for the browser"). Confirmed: no `@repo/shared/providers` import appears in `apps/web`.

Complete import list from `apps/` (non-test): `models` (agent, eve channel, web chat/pickers/lib), `providers` (agent.ts, eve.ts, lib/providers.ts, tools read_skill_file/view_file, backend providers.ts and reseal script), `auth` (eve.ts, backend auth.ts, terminal.ts), `rate-limit` (eve.ts, media.ts, backend auth/files/mcp/me/providers/routines/skills/terminal/transcribe), `schema`, `routines`, `skills`, `r2`, `files`, `memory`, `mcp`, `computer`, `agent-users` (backend chats.ts only), `math` (calculate tool), `time`, `tools` (web_search tool, web messages.tsx), `db` (agent lib/db.ts).

Tests of other apps that touch the package: `apps/ai-agent/test/providers.test.ts` (imports `CUSTOM`, `catalog`), `apps/backend/test/routes.test.ts` (dynamic imports of `rate-limit`, `schema`).

**Package-level facts** (`package.json`): scripts `test` = `bun test`, `providers:sync` = `bun scripts/sync-providers.ts`. 16 subpath exports. No `typecheck`, `lint`, or `build` script. No `main`/`types`/`files` fields.

---

## B. Complete File-by-File Documentation

### B1. `packages/shared/package.json`
- **Contains**: package manifest (41 lines).
- **Does**: names the workspace package `@repo/shared`, `private`, ESM; defines two scripts and 16 `exports` subpaths: `./models ./auth ./schema ./db ./rate-limit ./memory ./tools ./computer ./agent-users ./files ./r2 ./skills ./mcp ./providers ./routines ./time ./math`, each mapped to `./src/<name>.ts`.
- **Dependencies** (runtime): `@aws-sdk/client-s3 ^3.1171.0`, `@aws-sdk/s3-request-presigner 3.1171.0` (exact), `@e2b/desktop ^2.5.0`, `drizzle-orm ^0.45.4`, `e2b ^2.64.0`, `fflate 0.8.3` (exact), `jose ^6.2.17`, `mathjs 15.3.0` (exact). Dev: `@types/bun ^1.3.1`.
- **Notes**: `provider-catalog.json` has no subpath export (reached only through `providers.ts`). `scripts/` files are not exported. No `typescript` or `bun` dependency here (root has `typescript 7.0.2`; root `devEngines` pins bun `1.4.4`). Pinning is inconsistent: `client-s3` is caret but `s3-request-presigner` is exact (see F).

### B2. `packages/shared/tsconfig.json`
- **Contains**: `compilerOptions` `types:["bun"]`, `skipLibCheck:true`, `strict:true`, `noEmit:true`; `exclude:["node_modules"]`.
- **Does**: type-check configuration only (no emit). No `extends`, `module`, `moduleResolution`, `target`, `lib`, `include`, `resolveJsonModule`. Whether `import catalogJson from "./provider-catalog.json"` type-checks under these defaults on TypeScript 7.0.2 is **unknown** (not run). There is no `typecheck` script in this package (`apps/ai-agent` has `"typecheck": "tsc"`; whether that pulls in shared files via imports is unknown).

### B3. `scripts/computer-template.ts`
- **Contains**: an E2B template build script (70 lines).
- **Does**: builds template `COMPUTER_TEMPLATE` (`k4-desktop`, imported from `../src/computer`) with the `e2b` SDK (`Template`, `defaultBuildLogger`). Run manually: `cd packages/shared && bun --env-file=../../apps/ai-agent/.env scripts/computer-template.ts`.
- **Build steps** (as written): `fromTemplate("desktop")` (Ubuntu 22.04 + XFCE); as root installs Google Chrome from Google's `.deb` (downloaded via `wget` over https, no checksum), plus `gimp ristretto file-roller fonts-noto-core fonts-noto-color-emoji ffmpeg poppler-utils`; as `user` installs Cua Driver via `curl -fsSL https://cua.ai/driver/install.sh | bash`, installs `uv` via `curl ... astral.sh/uv/install.sh | sh`, then `uv tool install 'browser-use==1.0.6'`; copies `k4-agent.sh` to `/usr/local/bin/k4-agent` (mode 755); copies cua-driver to `/usr/local/bin`, installs `browser-use==1.0.6` and unpinned `yt-dlp` into `/opt/uv`; creates group `k4`, `/home/shared` (setgid 2775), symlink `~/Shared`; installs `iptables python3-jwcrypto`. Resources: 4 CPU, 8192 MB.
- **Relationships**: depends on `src/computer.ts` (template name) and `scripts/k4-agent.sh` (copied). Not consumed by any app.
- **Details**: browser-use is pinned; Cua Driver (installer from a URL, version unspecified) and `yt-dlp` are not pinned. `curl | bash`/`curl | sh` of remote scripts at build time (supply-chain note, F).

### B4. `scripts/k4-agent.sh`
- **Contains**: Bash script run as root inside the E2B computer (installed as `/usr/local/bin/k4-agent`), 100 lines.
- **Does**: `k4-agent NAME` creates (once) and starts (if stopped) a per-agent desktop: Linux user `NAME`, X display `:N` (Xvfb 1280x800x24), a fresh D-Bus session, XFCE, x11vnc on port `5900+N`, Chrome with `--remote-debugging-port=9222+N` and its own profile, and `cua-driver serve`. Prints `N`. `k4-agent --peek NAME` prints `N` only if the agent already has a slot.
- **Key mechanics**: name must match `^a[0-9a-f]{10}$` (exit 2 otherwise); state dir `/var/lib/k4`, serialized with `flock` on `.lock`; slot allocation up to `K4_MAX_AGENTS` (default 4) by scanning `$state/a*`; when full, evicts the least recently used agent that has no running `^bash /tmp/k4-` process (exit 75 "All N agent desktops are busy" if all busy); slot file mtime is touched on every use (LRU). Writes `~/.k4env` (DISPLAY, DBUS address, PATH, `BU_CDP_URL`, `BU_NAME`, telemetry-off env). Home dirs get `chgrp k4` + `chmod 750` so all agents can read each other's homes ("like one shared computer"). Waits up to 60 s for Chrome CDP, the cua-driver socket and the VNC port, else exit 4.
- **Relationships**: invoked by `src/computer.ts` (`runOnComputer`, `agentDisplay`) and consumed names/locks by `src/agent-users.ts` (`REMOVE` script takes the same lock and uses the same `/var/lib/k4` layout).
- **Details**: `bg()` starts processes detached with fd 9 (the lock) closed. `up()` uses `pgrep -f` pattern matching (patterns like `"Xvfb :$n "` depend on exact command text). The VNC password file is copied from `/home/user/.vnc/passwd` (same password as the user's desktop).

### B5. `scripts/sync-providers.ts`
- **Contains**: Bun script (190 lines) that regenerates `src/provider-catalog.json`.
- **Does**: fetches `https://models.dev/api.json`; for each id in the hard-coded `ALLOW` list (57 ids) builds a catalog entry. Run: `cd packages/shared && bun scripts/sync-providers.ts` (also `bun run providers:sync`).
- **Validation it performs**: provider must exist in models.dev; provider `npm` must be in `ADAPTED_NPM` (imported from `../src/providers`); `kind` = `bedrock|vertex|azure` by npm package, else `template` if the `api` URL has `${VAR}` placeholders, else `key`; non-Google key/template providers must need exactly one credential env var besides the URL vars; `api` must be https; non-azure providers must keep at least one model.
- **Model filter**: `tool_call` true, not `deprecated`, text output, `limit.context > 0`, and no foreign package/shape (a per-model https `provider.api` without `$` is kept and stored as `api`). Context window = `min(context, input)`. `vision:false` / `pdf:false` set when modalities lack image/pdf (missing modalities counts as lacking). `efforts` = `reasoning_options` of type `effort`, filtered to `EFFORTS`. Models sorted by name (`localeCompare`).
- **Writes**: JSON with tab indent, trailing newline; prints "N providers, M models" (the committed file currently has 57 providers, 1826 models).
- **Details**: network response is cast `as Source` with no runtime schema check, no fetch timeout, no retry. Output depends on the live models.dev state (not reproducible). Azure always gets `models: []`. Comment header names `apps/ai-agent/agent/lib/providers.ts` as the adapter location (that file exists and imports `ADAPTED_NPM`).

### B6. `src/agent-users.ts`
- **Contains**: cleanup of per-agent Linux users on the user's E2B computer (123 lines).
- **Exports**: `sessionTree(db, userId, sessionId)`, `removeChatUsers(db, userId, sessionIds)`, `sweepAgentUsers(db, userId, sbx)`, `maybeSweep(db, userId, sbx)`.
- **Does**:
  - `REMOVE` is a root Bash script (written to `/tmp/k4-remove.sh` in the sandbox); takes the same flock as `k4-agent.sh`, skips busy users (`pgrep ... '^bash /tmp/k4-'`) and, if `grace>0`, users whose state file or home was modified within the grace minutes; kills processes, deletes X sockets, `userdel -r`.
  - `sessionTree`: recursive CTE over `agent_event` rows of type `child.opened` (`data->>'sessionId'`) to collect a session plus all helper sessions.
  - `removeChatUsers`: if the computer is on (`computerOn`), connects and removes the Linux users for the given sessions (names via `agentName`). Never wakes a paused computer.
  - `sweepAgentUsers`: removes agent users whose session belongs to none of the user's chats (tree from `chat.eve_session_id`), keeping those within `GRACE_MIN = 30`.
  - `maybeSweep`: at most once per hour per user per process (module-level `Map`), fire-and-forget with `console.error` on failure.
- **Dependencies**: `drizzle-orm` `sql`, `./computer` (`agentName`, `computerOn`), `./db`, `./schema` (`userComputer`), dynamic `@e2b/desktop`.
- **Consumers**: `removeChatUsers` and `sessionTree` in `apps/backend/src/chats.ts`. `sweepAgentUsers` and `maybeSweep`: no import from apps (verified: NONE); `maybeSweep` is used internally by `computer.ts` (dynamic import), `sweepAgentUsers` internally by `maybeSweep`.
- **Details**: raw SQL hard-codes table names (`agent_event`, `chat`) and column names. `idsOf` handles both `{rows}` (neon-serverless) and plain array (neon-http) results. Names are re-validated against `NAME` before being put in a shell command. Circular import with `computer.ts` (computer dynamically imports this file; this file statically imports computer).

### B7. `src/auth.ts` (and test, B8)
- **Contains**: `AppUser` interface and `userFromBearer(header, options?)` (47 lines).
- **Does**: parses `Authorization: Bearer <token>` (regex `/^Bearer (.+)$/i`), verifies the JWT with `jose` `jwtVerify` against a cached remote JWKS (`createRemoteJWKSet`, URL from `NEON_AUTH_JWKS_URL`), requiring algorithm `EdDSA`, `issuer` and `audience` equal to the origin of the JWKS URL, and claims `exp` and `sub`. Returns `{ id: sub, email: String(payload.email ?? "") }` or `null` on any failure (all errors swallowed).
- **Options**: `{ key?, issuer? }` for tests.
- **Details**: the JWKS set is created lazily and cached in a module variable. Missing `NEON_AUTH_JWKS_URL` throws inside the `try` and therefore yields `null` for every request (silent misconfiguration, F). `email` falls back to `""`. No clock tolerance configured (default 0).
- **Consumers**: `apps/ai-agent/agent/channels/eve.ts`, `apps/backend/src/auth.ts` (also imports `AppUser`), `apps/backend/src/terminal.ts`.

### B8. `src/auth.test.ts`
- Bun tests with generated EdDSA keys. Test 1: valid token returns `{id:"user-1", email:"a@b.c"}` (and exercises `exportJWK`). Test 2: undefined header, `Basic abc`, wrong signer, expired token (`-1m`), wrong issuer, and a token without `exp` all give `null`. Covers the happy path and the main negative paths. Does not cover: wrong audience, wrong algorithm, missing `sub`, the production `neonKeys()` path, missing env var.

### B9. `src/computer.ts`
- **Contains**: management of each user's one E2B desktop "computer" (419 lines). Largest TypeScript file.
- **Exports**: `COMPUTER_TEMPLATE` (`"k4-desktop"`), `IDLE_MS` (5 min), `agentName(sessionId)`, `streamToken(streamKey, vncPort)`, `userDesktop(db, userId)`, `agentDisplay(sbx, sessionId)`, `runOnComputer(db, userId, sessionId, command, opts)`, `computerOn(db, userId)`, `pauseComputer(db, userId)`.
- **Does**:
  - `agentName`: `a` + first 10 hex chars of SHA-256 of the session id (matches the `^a[0-9a-f]{10}$` rule in the shell scripts).
  - `userDesktop`: reads `user_computer`; resumes (`Sandbox.connect`, with fallback `onResume:"reboot"` for `GuestUnresponsiveError`) or creates (`Sandbox.create` with `lifecycle:{onTimeout:"pause", autoResume:true}`, `allowPublicTraffic:true`, metadata userId); the row insert uses `onConflictDoNothing` so a concurrent creator wins and the loser kills its sandbox; deletes a row for a sandbox E2B no longer knows (`NotFoundError`) and a legacy row without `streamKey`; up to 3 attempts; then `ensureStream`; schedules `maybeSweep` in the background.
  - `ensureStream`: ensures Xvfb `:0`, XFCE (`ensureXfce`), x11vnc (VNC password via `x11vnc -storepasswd`), a `k4-keep` watchdog loop (restarts x11vnc/XFCE every 2 s), websockify on port 6080 with `JWTTokenApi` plugin reading `/etc/k4/stream-key`, an iptables firewall (`FIREWALL`), and the `k4-install` sudo helper + sudoers rule (validated with `visudo -cf`, removed if invalid). A sha256 check (`LOCKED`) detects drift of the helper and sudoers files.
  - `streamToken`: HS256 JWT `{host:"localhost", port}` expiring in 15 min, signed with the base64url-decoded stream key.
  - `runOnComputer`: per-process warm cache (`warm` map, up to 50 users, entries fresh for 60 s) to avoid a DB read + connect per call; writes `/tmp/k4-<uuid>.sh` as the agent user containing `. ~/.k4env`, the command, and an optional stdin heredoc with a random terminator; runs it with `cwd /home/<name>`, default timeout 120 s, optional `AbortSignal`; returns `{exitCode, stdout, stderr}` with stdout tail-trimmed to 12,000 and stderr to 4,000 chars; non-zero exit comes back as data. On a non-exit error it drops the cache and retries once.
  - `agentDisplay`: asks `k4-agent --peek`, then restarts anything stopped (`k4-agent <name>`, `ensureXfce`) and returns the display number or `null`.
  - `computerOn`: `Sandbox.getInfo(...).state === "running"` without resuming. `pauseComputer`: `Sandbox.pause` with 3 retries on `ServiceBusyError`.
- **Dependencies**: `node:crypto`, `drizzle-orm` `eq`, `./db`, `./schema` (`userComputer`), dynamic `@e2b/desktop`, `e2b`, `jose`, `./agent-users`.
- **Consumers**: `apps/backend/src/computer.ts` (`streamToken`, `userDesktop`, `agentDisplay`, `computerOn`, `pauseComputer`), `apps/backend/src/terminal.ts` (`IDLE_MS`, `userDesktop`), `apps/backend/src/files.ts` and `apps/ai-agent/agent/lib/computer.ts` (`runOnComputer`). `COMPUTER_TEMPLATE` is used only by `scripts/computer-template.ts` (and internally). `agentName` is used by `agent-users.ts`.
- **Details**: E2B SDK is loaded lazily inside functions so ordinary chat turns never load it. Comments document security reasoning (public port + token + firewall, `k4-install` instead of `apt-get install *` in sudoers).

### B10. `src/db.ts`
- 6 lines. Exports `type Db = PgDatabase<PgQueryResultHKT, typeof schema>`, so both the backend's neon-serverless pool and the agent's neon-http drizzle instance satisfy it. Imported as a type by almost every query module here and by `apps/ai-agent/agent/lib/db.ts`. No runtime code.

### B11. `src/files.ts`
- **Contains**: the shared file policy (113 lines).
- **Exports**: `MAX_FILE_BYTES` (100 MiB), `FILE_URL_TTL_SECONDS` (300), `ALLOWED_FILE_TYPES` (`Set` of 38 MIME types), `typeOf(name)`, `FileMetadata` type, `cleanFileName(value)`, `chatPrefix(userId, chatId)`, `fileKey(userId, chatId, name)`, `ownsKey(userId, key)`.
- **Does**: key layout `u/<enc(user)>/c/<enc(chat)>/<uuid>/<enc(name)>`; "the key prefix is the owner check, so there is no file table". `ownsKey` = starts with `u/<enc(user)>/c/` and contains neither `..` nor `//`. `cleanFileName` keeps only the last path segment (splits on `/` and `\`), strips control chars, trims, rejects non-strings and names over 255 chars (returns `null`). `typeOf` maps extension to MIME (37 extensions) with `application/octet-stream` fallback.
- **Consumers**: `MAX_FILE_BYTES`, `ALLOWED_FILE_TYPES`, `fileKey` in `apps/backend/src/files.ts` and `apps/ai-agent/agent/lib/files.ts`; `ownsKey` in agent tools `delete_file`, `download_file` and both libs; `cleanFileName` in agent and backend; `chatPrefix` in backend `chats.ts`, `files.ts`, `routines.ts`; `typeOf` in agent lib and web (`messages.tsx`, `right-panel.tsx`). `FILE_URL_TTL_SECONDS` and `FileMetadata` have no app import (used by `r2.ts`).

### B12. `src/files.test.ts`
- Four tests: `cleanFileName` (strips dirs, backslash path, control chars, 256-char name, empty), key scoping (`fileKey` starts with `chatPrefix`, ends with `%20`-encoded name, `ownsKey` true), cross-user/traversal rejection (other user, `../`, `//`, `u10` vs `u1` prefix), `typeOf` (webp, uppercase extensions, svg, no extension). Does not test `ALLOWED_FILE_TYPES` vs `TYPES` consistency.

### B13. `src/math.ts`
- **Contains**: sandboxed expression evaluation using mathjs (47 lines).
- **Exports**: `MAX_EXPRESSION = 2000`, `evaluateMath(expression)`.
- **Does**: lazily `import("mathjs")` once (cached promise), `create(all, {number:"number", precision:64})`, captures `evaluate`, then overrides `import`, `createUnit`, `reviver`, `evaluate` in the instance with functions that throw `"<name> is not available"`. `evaluateMath` rejects expressions over 2000 chars, evaluates, unwraps a `ResultSet` to its last entry (calculator-style), rejects function results ("That defines a function; call it too."), formats with `precision: 14`.
- **Consumers**: `apps/ai-agent/agent/tools/calculate.ts` (`evaluateMath`, `MAX_EXPRESSION`).
- **Details**: parse/compile/simplify/derivative remain available by design. No execution timeout or output-size limit (F).

### B14. `src/math.test.ts`
- Two tests: arithmetic/unit/matrix/complex/stat/derivative/multi-line/factorial results with exact expected strings; "locked down" tests for `import`, `evaluate`, `createUnit`, `parse(...).evaluate()` (all expect "not available"), `x.constructor` rejects, syntax error rejects, 3000-char expression rejects with "too long". No tests for CPU/memory-heavy expressions.

### B15. `src/mcp.ts`
- **Contains**: custom MCP connector support through Composio (222 lines).
- **Exports**: `MCP_NAME` (`/^[a-z][a-z0-9-]{1,29}$/`), `MAX_MCP_PER_USER = 20`, `McpAuth` (`"none"|"key"|"oauth"`), `pickedMcp(raw)`, `mcpUrlError(raw)`, `listMcp(db,userId)`, `hiddenCustom(db,userId)`, `slugInUse(db,slug)`, `ComposioError`, `ensureToolkit({name,url,auth,header?})`, `deleteToolkit(slug)`, `toolkitTools(slug)`.
- **Does**:
  - `pickedMcp`: filters an untrusted array to unique names matching `MCP_NAME`, capped at 20.
  - `mcpUrlError`: https only; rejects embedded credentials and any `key|token|secret` in the query string; rejects `localhost`, all-digit/dot hosts and bracketed IPv6.
  - DB helpers over `user_mcp`: list, "hidden custom toolkits" (slugs other users added that this user did not; because the Composio free plan shares one toolkit per URL across the project), and `slugInUse`.
  - Composio v3.1 REST (`https://backend.composio.dev/api/v3.1`) via `fetch` with 30 s timeout and `x-api-key: process.env.COMPOSIO_API_KEY`: `ensureToolkit` POSTs `/custom/toolkits` with `user_id:"all"` and an auth scheme (`NO_AUTH`, `API_KEY` with `{{generic_api_key}}` placeholder header, or `DCR_OAUTH` with a `/.well-known/oauth-authorization-server` discovery URL). 409 means reuse the existing toolkit (found by listing up to 1000 custom toolkits and matching `meta.app_url`). On 400 it deletes an orphan toolkit Composio may have kept, and throws `ComposioError`. `deleteToolkit` accepts 200/404. `toolkitTools` lists up to 100 tools, formatting `name*: type` input summaries (first description line cut to 200 chars, inputs to 400 chars).
- **Consumers**: backend `mcp.ts` (`MCP_NAME`, `MAX_MCP_PER_USER`, `mcpUrlError`, `slugInUse`, `ComposioError`, `ensureToolkit`, `deleteToolkit`), backend `me.ts` (`listMcp`), agent `connections/apps.ts` (`hiddenCustom`), agent `instructions/mcp.ts` and `tools/use_connector.ts` (`listMcp`, `toolkitTools`), `pickedMcp` in agent `channels/eve.ts` and agent `instructions/mcp.ts` (imports verified). The word `pickedMcp` also appears in web `chat.tsx` and `prompt-menu.tsx`, but no `@repo/shared/mcp` import exists in `apps/web`, so those are separate identifiers. `McpAuth` has no app import.
- **Note**: the optional `header` argument is not validated here; the backend route validates it (`/^[A-Za-z][A-Za-z-]{0,39}$/` in `apps/backend/src/mcp.ts`, seen via grep).

### B16. `src/mcp.test.ts`
- Tests: `pickedMcp` (dedup, invalid names, non-array input, cap 20); `mcpUrlError` cases (ok, http, non-URL, userinfo, `api_key=` query, localhost, `10.0.0.1`); `ensureToolkit` with a mocked `fetch`: API_KEY and DCR_OAUTH payload shapes, 409 reuse path with uppercase slug and mapped auth, 400 orphan deletion (checks the DELETE URL). Not covered: `toolkitTools`, `deleteToolkit` error branch, DB helpers, non-JSON responses.

### B17. `src/memory.ts`
- 35 lines. `MAX_MEMORY_CHARS = 8_000`; `memoryFacts(content)` (trim, split by line, drop blanks); `readMemory(db,userId)`; `replaceMemory(db,userId,content)` normalizes then upserts (`onConflictDoUpdate` on `agent_memory.userId`, sets only `content`) and returns the stored text.
- Consumers: agent `memory/profile.ts` (`MAX_MEMORY_CHARS`, `memoryFacts`, `readMemory`, `replaceMemory`) and backend `me.ts` (`MAX_MEMORY_CHARS`, `readMemory`, `replaceMemory`). Both callers enforce the 8,000 cap with zod `.max(MAX_MEMORY_CHARS)`; `replaceMemory` itself does not enforce it.

### B18. `src/memory.test.ts`
- One test for `memoryFacts` (trim/blank removal, empty input). DB functions untested.

### B19. `src/models.ts`
- **Contains**: built-in (OpenRouter-routed, paid by K4) model allowlist and media model lists (177 lines).
- **Exports**: types `Effort` (`none|minimal|low|medium|high|xhigh`), `ModelOption`; `models` (8 entries: `openrouter/free`, `anthropic/claude-sonnet-5.5` (flagship), `anthropic/claude-haiku-5.5`, `openai/gpt-6.1-sol`, `openai/gpt-6-luna`, `google/gemini-3.8-flash`, `z-ai/glm-5.3-prime` (vision:false), `deepseek/deepseek-v4.1-flash`); `defaultModelId` (= `models[0].id` = `openrouter/free`); `visionModels` (4 entries) and `findVisionModel(id)`; `findModel(id)` (falls back to `models[0]`); `pickEffort(model, effort)` (requested effort if the model supports it, else its default); `mediaModels` (image 2, speech 1 with voice, transcribe 1, video 4, music 2); `pickMediaModel(kind, id?)` (allowlist then first/default).
- **Details**: header comment says "ponytail: static list". `openrouter/free` is declared with `contextWindow: 128_000` and a comment ("Routes to many models, some smaller than the listed 200k"), while the catalog's OpenRouter entry `openrouter/free` has `contextWindow: 200000` (observed).
- **Consumers**: web `chat.tsx`, `pickers.tsx`, `lib/providers.ts` (`ModelOption`, `Effort`, `findModel`, `defaultModelId`, `visionModels`); agent `agent.ts` (`findModel`, `pickEffort`), `channels/eve.ts` (`findVisionModel`, `pickEffort`), `tools/media.ts` and `tools/video.ts` (`pickMediaModel`), `tools/view_file.ts` (`findVisionModel`), `mediaModels` in `tools/media.ts`. Also imported by `providers.ts` here.

### B20. `src/models.test.ts`
- Four tests: unknown/undefined id falls back to `defaultModelId`; context windows (default 128,000 and Sonnet 1,000,000); `pickEffort` (supported, unsupported `max`, `none` on a model without it, no effort control gives `undefined`); media picks (first image model ends with `:free`, unknown id falls to default, allowlisted paid id accepted). Not tested: `findVisionModel`, `mediaModels` for other kinds, uniqueness of ids.

### B21. `src/provider-catalog.json` (structural documentation)
- **What it is**: a generated snapshot of models.dev (`scripts/sync-providers.ts`), 294,095 bytes, 12,685 lines, tab-indented, a top-level JSON array typed in code as `Catalog` (`CatalogProvider[]`).
- **Counts (script-verified)**: 57 providers, 1,826 models. Provider kinds: `key` 51, `template` 3, `bedrock` 1, `vertex` 1, `azure` 1. Provider `npm` packages: `@ai-sdk/openai-compatible` 41; `@ai-sdk/openai` 2 (openai, perplexity-agent); `@ai-sdk/anthropic` 2; one each: google, xai, mistral, `@openrouter/ai-sdk-provider`, groq, cerebras, togetherai, deepinfra, cohere, amazon-bedrock, google-vertex, azure.
- **Provider schema** (keys seen): `id`, `name`, `npm`, `kind`, `doc` (all 57 have it), `models`, optional `api` (44 have it; the 13 without are the first-party SDK ones: openai, anthropic, google, xai, mistral, groq, cerebras, togetherai, deepinfra, cohere, bedrock, vertex, azure), optional `vars` (only the 3 template providers: `cloudflare-workers-ai` `CLOUDFLARE_ACCOUNT_ID`, `snowflake-cortex` `SNOWFLAKE_ACCOUNT`, `infomaniak` `INFOMANIAK_PRODUCT_ID`).
- **Model schema** (keys seen): `id`, `name`, `contextWindow` (min 4,095, max 10,000,000, all positive integers), optional `vision:false` (572 models), optional `pdf:false` (1,334), optional `efforts` (1,083 models; value counts: none 472, low 991, medium 805, high 1,049, xhigh 357, minimal 98), optional `api` (5 models, all fireworks-ai routers at `https://us.api.fireworks.ai/inference/v1`).
- **Largest providers**: openrouter 309 models, requesty 175, amazon-bedrock 150, aimlapi 134, huggingface 108, novita-ai 78, helicone 73, deepinfra 72, digitalocean 70, siliconflow 51. `azure` has 0 models by design (user's deployment names).
- **Checks run**: no duplicate provider ids; no duplicate model ids within a provider; all provider ids satisfy `PROVIDER_ID`; all `api` values are https; no two providers share an API host; models are sorted by name within each provider; the 8 built-in OpenRouter ids from `models.ts` and the 4 `visionModels` ids all exist in the catalog's `openrouter` entry.
- **Anomalies actually observed**:
  1. 19 model ids (all in `openrouter`, e.g. `~anthropic/claude-sonnet-latest`) begin with `~` and would fail the `MODEL_NAME` regex used for user-named models. Catalog models are not checked against that regex (`parseRef` only requires membership), so this is harmless today.
  2. 12 providers contain models that share a display name with another model of the same provider, e.g. `aimlapi` "GPT-4o" for 3 ids, `aimlapi` "Gemini 3.8 Flash" for `google/gemini-3.8-flash` and `google/gemini-3-8-flash`, `deepinfra` "Gemma 4 31B IT" for 3 ids, `helicone` "OpenAI GPT-4.1 Mini" for 2 ids. A picker would show indistinguishable entries.
  3. One name has a double space: `openrouter` `google/gemma-4-26b-a4b-it:free` named "Gemma 4 26B A4B  (free)".
  4. 63 models have `name == id`.
  5. 7 models have very small windows: `openai/gpt-3.5-turbo-0613` 4,095, `openai/gpt-4` 8,191, and five cohere models at 8,000.
  6. Data inconsistency with `models.ts`: `openrouter/free` is 200,000 here and 128,000 in `models.ts`.
  7. `pdf`/`vision` flags are only ever `false` (absent means true), so absence conflates "supported" and "unknown".
  8. Same underlying model has different `efforts` across providers (e.g. `anthropic/claude-opus-4.6`: `low,medium,high` direct vs includes `none` via OpenRouter); a function of source data, not a defect in the file itself.
  9. Direct `anthropic` lists both a dated id and a "(latest)" alias for Claude Haiku 4.5 (same display family).
- **Consumers**: only through `providers.ts` (`catalog`, `findProvider`, `parseRef`, `resolveModel`, `providerModels`). `apps/ai-agent/agent/agent.ts`, `agent/lib/providers.ts`, `apps/backend/src/me.ts` and `providers.ts` use those. The test `apps/ai-agent/test/providers.test.ts` imports `catalog` directly.
- **Edit policy**: generated; it should be changed by editing `ALLOW` in the script and re-running, not by hand.

### B22. `src/providers.ts`
- **Contains**: bring-your-own-key (BYOK) provider logic (470 lines). Second-largest TS file.
- **Exports**: `ADAPTED_NPM` (15 npm packages), `EFFORTS`, types `Kind`, `CatalogModel`, `CatalogProvider`, `Catalog`, `Field`, `Config`, `Saved`; `catalog`, `CUSTOM`, `findProvider`, `PROVIDER_ID`, `modelRef`, `parseRef`, `asOption`, `resolveModel`, `providerModels`, `fieldsOf`, `baseUrlError`, `checkCredentials`, `fillUrl`, `encryptKey`, `decryptKey`.
- **Model refs**: a chosen model is `byok:<provider>/<model id>`. `findProvider` accepts catalog ids and `custom-<name>` (regex `^custom-[a-z][a-z0-9-]{1,29}$`) which resolve to the `CUSTOM` provider with that id. `parseRef` returns `{provider, model}` for catalog models only if present in the catalog; for `custom`/`azure` providers it accepts any id matching `MODEL_NAME` (`/^[\w.:@/-]{1,200}$/`) and builds a text-only, PDF-less model with `contextWindow: 0`. `asOption` converts to the picker/agent `ModelOption` (window falls back to 128,000). `resolveModel(id)` = `parseRef` → `asOption`, else `findModel` (built-in fallback). `providerModels` returns the catalog list or the user's own list from saved `config.models` with `config.contextWindow`.
- **Forms**: `fieldsOf(provider)` returns the form fields per `Kind` (key: apiKey; template: URL vars + apiKey; bedrock: region, accessKeyId, secretAccessKey; vertex: service account JSON, location, optional project; azure: resourceName, apiKey, deployment list, context window; custom: name, baseURL, optional apiKey, model list, context window).
- **Validation** (`checkCredentials`): secrets must match `^\S{8,4000}$`; list fields up to 50 unique names each matching `MODEL_NAME`; number field integer 4,000 to 10,000,000; text fields via `RULES` (AWS region, GCP location, GCP project, Azure resource name, custom name, `baseURL` via `baseUrlError`) else the `VAR` pattern. The Google service account JSON is parsed and only `client_email` (must end `.iam.gserviceaccount.com`) and `private_key` (must start `-----BEGIN PRIVATE KEY-----`) are kept; `type` must be `service_account` (explicit comment: `external_account` files would make Google's library read files/call URLs). Returns `{secret, config, hint}` where `hint` is `…` + last 4 chars of the main secret (or project/name/"saved").
- **`baseUrlError`**: https only; no credentials, query or fragment; rejects IP literals (via `isIP` on the URL-normalised host), `localhost` and `.localhost/.local/.internal/.lan/.home/.corp` suffixes, and dot-less hosts.
- **`fillUrl`**: substitutes `${NAME}` with the user's value, throwing `Missing <k>` if the value is absent or fails `VAR`.
- **Encryption at rest**: AES-256-GCM via `node:crypto`, 12-byte random IV, auth tag, output `v1:` + base64(iv|tag|ciphertext); AAD = `userId\nprovider` so a copied row fails to decrypt for another user/provider. Master key from `PROVIDER_KEY_SECRET` (32 bytes base64); rotation support: `decryptKey` falls back to `PROVIDER_KEY_SECRET_PREVIOUS` if the first key fails; header comment documents the rotation procedure and `bun run providers:reseal` (script exists at `apps/backend/scripts/reseal-provider-keys.ts`, with `providers:reseal` in `apps/backend/package.json`).
- **Consumers**: agent `agent.ts` (`catalog`, `parseRef`, `providerModels`, `decryptKey`, `resolveModel`, `findModel` path), `agent/lib/providers.ts` (`ADAPTED_NPM`, `CatalogModel`, `CatalogProvider`, `Config`, `catalog`, `baseUrlError`, `fillUrl`), `channels/eve.ts` and tools (`resolveModel`); backend `providers.ts` (`findProvider`, `PROVIDER_ID`, `asOption`, `providerModels`, `fieldsOf`, `checkCredentials`, `encryptKey`, `CUSTOM`, `catalog`), `me.ts` (`catalog`, `CUSTOM`), `scripts/reseal-provider-keys.ts` (`decryptKey`, `encryptKey`). No app import: `modelRef`, `EFFORTS`, `Kind`, `Catalog` (used in tests or internally).

### B23. `src/providers.test.ts`
- Eight tests, setting `process.env.PROVIDER_KEY_SECRET` at module load: encrypt/decrypt binding to user and provider (and IV randomness); `parseRef`/`resolveModel` behaviour; catalog invariants (`npm` in `ADAPTED_NPM`, openai-compatible has https `api`, positive windows, efforts in `EFFORTS`); key form (trims, hint of 4 chars, rejects spaces/missing); Vertex (keeps only email and key, project from JSON, rejects `external_account`); custom endpoint URL rules (http, IP, localhost, `.internal`, userinfo, query) and Cloudflare account id injection (`evil.com/x?`) and `fillUrl`; user-named model text-only/pdf-less; key rotation with `PROVIDER_KEY_SECRET_PREVIOUS`. Not tested: bedrock/azure forms, `providerModels`, template-kind validation for the other two template providers, `parseRef` with a missing slash, tampered ciphertext length.
- Side effect: assigns env vars globally in the process; only the last test restores (and deletes `_PREVIOUS`).

### B24. `src/r2.ts`
- **Contains**: Cloudflare R2 helpers over the S3 API (190 lines).
- **Exports**: type `Head`, `headFile`, `deleteFile`, type `DeleteFilesResult`, `deleteFiles`, `listFiles`, `deletePrefix`, `presignUpload`, `presignDownload`, `putFile`, `getText`.
- **Does**: reads `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and throws `"R2 storage is not configured"` when missing. Lazily imports the AWS SDK and keeps one cached `S3Client` (region `auto`, endpoint `https://<account>.r2.cloudflarestorage.com`). `deleteFiles` batches 1,000 keys per `DeleteObjectsCommand` with `Quiet:true` and reports `{deleted, failed}` (a thrown batch marks all its keys failed and logs). `listFiles` pages `ListObjectsV2` and sorts by `LastModified` string. `deletePrefix` = list then delete. `presignUpload`: 60 s URL with `ContentLength`/`ContentType` bound into the signature (`signableHeaders`). `presignDownload`: sets `ResponseContentDisposition` (attachment or inline; quotes, backslash, CR/LF in the name replaced by `_`) and `ResponseCacheControl private, max-age`; signs at the start of the current time window and sets `expiresIn = 2 × ttl`, so the URL stays identical within a window (browser cache) yet is valid at least `ttl`. `putFile` server-side upload; `getText` reads an object as UTF-8.
- **Consumers**: agent `lib/files.ts` (`headFile`, `presignUpload`, `presignDownload`, `deleteFile`), `lib/skills.ts` (`getText`), tools `delete_file`, `media`, `read_skill_file`; backend `files.ts`, `chats.ts`, `routines.ts`, `skills.ts` (`deleteFiles`, `deletePrefix`, `listFiles`, `putFile`). Web `components/chat/file-card.tsx` matched `presignDownload` by word only (likely an unrelated identifier; not verified as an import). `DeleteFilesResult` has no app import.
- **Details**: lines 84-85 are two stacked doc comments (the first, "Every file under a prefix (a chat's files...)", is a leftover). No tests.

### B25. `src/rate-limit.ts`
- **Contains**: two limiters (57 lines).
- **Exports**: `overLimit(db,key,max,windowMs,by=1)`, `overLimitInMemory(key,max,windowMs)`, `DAY_MS`.
- **Does**: `overLimit` is a fixed-window counter stored in the `rate_limit` table via a single `INSERT ... ON CONFLICT DO UPDATE` with `CASE` expressions (resets the count when `last_request < now - windowMs`; `lastRequest` only advances on reset, so it is effectively the window start); returns true when the count exceeds `max`. `by` allows weighted increments (seconds of audio) and `by:0` reads. `overLimitInMemory` is a per-process fixed window in a `Map` capped at 10,000 keys (oldest-inserted entry dropped when full); real limit = max × instances.
- **Consumers**: `overLimit` in agent `channels/eve.ts`, `lib/media.ts` and backend `auth`, `mcp`, `me`, `providers`, `routines`, `skills`, `terminal`, `transcribe`; `overLimitInMemory` in backend `auth`, `files`, `me`, `transcribe`; `DAY_MS` in agent `lib/media.ts` and backend `transcribe.ts`.

### B26. `src/rate-limit.test.ts`
- One test for `overLimitInMemory` (counts, per-key isolation, reset after window using `Bun.sleep(60)`). `overLimit` (DB) is not tested in this package (the backend `routes.test.ts` touches the table).

### B27. `src/routines.ts`
- **Contains**: scheduled-agent "routines" tables, policy and time maths (265 lines). Described in-file as a plug-in module: its tables live here, apart from `schema.ts`.
- **Tables** (Drizzle `pgTable`): `user_routine` (`routine`: id, userId, name, instructions, startAt text `YYYY-MM-DDTHH:mm`, repeat, timezone, nextRunAt, enabled, steps, autoOk, createdAt; indexes on userId and nextRunAt), `user_routine_run` (`routineRun`: id, routineId, userId, chatId unique, sessionId unique, trigger `schedule|test|agent`, status `running|ok|failed|needs_you`, error, startedAt, endedAt; index on routineId+startedAt), `user_routine_approval` (`routineApproval`: id, userId, routineId, runId, chatId, title, summary, preview, action jsonb `{tool, arguments}`, status `pending|approved|cancelled|done|failed`, result, createdAt, decidedAt; index userId+status).
- **Constants/types**: `REPEATS` (`once, daily, weekdays, weekly, monthly`), `Repeat`, `MAX_ROUTINES = 10`, `MAX_NOTES = 2000`, `RunStatus`, `ApprovalAction`, `ApprovalStatus`, `APPROVAL_TTL_MS` (7 days).
- **Policy**: `needsUser(slug)` tests an upper-cased Composio slug against a regex of whole-word verbs (SEND, REPLY, FORWARD, POST, PUBLISH, SHARE, INVITE, MERGE, DELETE, REMOVE, TRASH, TRANSFER, PAY, CHARGE, REFUND, TWEET, RETWEET, COMMENT, REVIEW, APPROVE, CLOSE, ARCHIVE, BAN, KICK): such actions may not run unattended; the agent saves an approval draft instead. `slugsIn(input)` extracts slugs from a tool call input (`tool`, or `tools[].tool_slug`).
- **Time maths** (no date library): `zonedTime(y,m,d,h,min,tz)` computes the UTC instant of a wall-clock time via `Intl.DateTimeFormat` offsets (second pass for DST); `validTimezone(tz)`; `validStart(s)` (regex only); `nextRun({startAt,repeat,timezone}, after)` returns the first run strictly after `after` (once: start if future else null; others: walks local days, up to 400 iterations; `monthly` matches the start day-of-month so day 31 skips short months).
- **Queries**: `runOfSession(db, sessionId)`, `runById(db, runId, userId)`, `createRun(db, routine, trigger)` (one SQL statement with a CTE inserting the `chat` row and the `user_routine_run` row, so neither exists alone; returns `{runId, chatId, prompt}`; chat title `"<name> · YYYY-MM-DD HH:mm"` in UTC).
- **Consumers**: agent `channels/routines.ts`, `hooks/routine-runs.ts`, `lib/routine.ts` (`needsUser`, `slugsIn`, `runOfSession`, `runById`), `lib/routine-notes.ts` (`MAX_NOTES`, `routine`), `lib/start-run.ts` (`createRun`), `schedules/routines.ts` (`nextRun`, `routine`), `tools/routine.ts` (`REPEATS`, `MAX_ROUTINES`, `validTimezone`, `validStart`, `nextRun`), `tools/request_approval.ts` (`routineApproval`, `routineRun`); backend `routines.ts` (`REPEATS`, `MAX_ROUTINES`, `APPROVAL_TTL_MS`, `validTimezone`, `validStart`, `nextRun`, `createRun`, `routineApproval`); web `features/routines/*` (`REPEATS`, `Repeat`). Imported by `time.ts` here.
- **Registration**: `apps/backend/drizzle.config.ts` lists this file as a schema source and its three table names in `tablesFilter`.

### B28. `src/routines.test.ts`
- Three tests: `zonedTime` (Asia/Dhaka fixed, New York winter vs summer), `nextRun` (once before/after start, daily, weekly, weekdays over a weekend, monthly on the 31st skipping to March), `needsUser`/`slugsIn` samples. Not tested: `validStart`/`validTimezone`, DST gap/overlap times, `createRun`, DB queries, invalid calendar dates.

### B29. `src/schema.ts`
- **Contains**: shared Drizzle tables (153 lines). Comment: "Every row is owned by one user (userId)... no foreign key, because [the auth] schema belongs to Neon."
- **Tables**: `chat` (id, userId, title, `eveSessionId` unique, createdAt, `updatedAt` with `$onUpdate`; index `chat_userId_idx`); `agent_event` (sessionId, line, index, userId nullable, type, scope jsonb, data jsonb, createdAt; PK `(sessionId,line,index)`); `agent_memory` (userId PK, content, updatedAt); `user_computer` (userId PK, sandboxId, `streamPassword`, nullable `streamKey`, createdAt); `app_cache` (key PK, data jsonb, updatedAt); `rate_limit` (key PK, count int, lastRequest bigint number); `user_skill` (PK `(userId,name)`, description, prefix, files jsonb typed `{path,size,type}[]`, createdAt); `user_mcp` (PK `(userId,name)`, url, slug, auth typed `none|key|oauth`, index on slug); `user_provider_key` (PK `(userId,provider)`, sealed text, hint, config jsonb default `{}`).
- **Consumers**: exported names in apps: `chat`, `agentEvent`, `appCache`, `userSkill`, `userMcp`, `userProviderKey`, `rateLimit` (tests), `agentMemory` (backend test); `import * as schema` in backend `db/index.ts` and agent `lib/db.ts`. `userComputer` and `agentMemory` are used only inside the shared package (`computer.ts`, `agent-users.ts`, `memory.ts`).

### B30. `src/skills.ts`
- **Contains**: user skill upload validation, zip extraction and queries (292 lines).
- **Exports (constants)**: `MAX_SKILL_FILES = 50`, `MAX_SKILL_BYTES` (10 MiB), `MAX_TEXT_BYTES` (1 MiB), `MAX_IMAGE_BYTES` (5 MiB), `MAX_SKILLS_PER_USER = 200`, `SKILL_NAME` (`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`).
- **Exports (functions/types)**: `skillPrefix(userId,name)` (`u/<enc(user)>/s/<name>/`, deliberately outside the chat file prefix `u/<user>/c/`), `trimDescription(d,max=160)`, `frontmatter(text)` (reads `name:`/`description:` single-line values, strips matching quotes), `checkSkill(upload)`, `unzipSkill(zip)`, `listSkills(db,userId,limit)`, `findSkills(db,userId,query)`, `getSkill(db,userId,name)`, types `SkillFile`, `SkillFileInfo`, `CheckedFile`, `SkillProblem`, `CheckedSkill`.
- **`checkSkill`**: drops OS junk (`__MACOSX/`, `.DS_Store`, `Thumbs.db`); limits file count and total bytes; strips a common top folder when no root `SKILL.md` and every path shares a first segment; each path part must match `PART` (letters/digits/space/`._-`, starts alphanumeric, max 100, not ending in `.`), max depth 5, no backslash, no duplicates; allowed extensions are `md txt json yaml yml csv py js ts sh` (UTF-8 strict decode, no NUL, 1 MiB) and images `png jpg jpeg gif webp` (magic-byte check, 5 MiB); requires `SKILL.md` with frontmatter `name` matching `SKILL_NAME` and `description` of at most 1,024 chars. One bad file rejects the whole upload and every problem is listed.
- **`unzipSkill`**: streaming `fflate` `Unzip` with `UnzipInflate`; counts unpacked bytes as chunks arrive and stops past 10 MiB (`terminate()`), stops past 100 files, directory entries skipped; returns the files, or a `SkillProblem` for invalid/empty/damaged/oversized zips.
- **Queries**: all filter by `userId`. `findSkills` extracts up to 8 alphanumeric words (so no `%`/`_` wildcard injection) and ANDs `ilike` matches on name or description, ordered by name, limit 10.
- **Consumers**: backend `skills.ts` (`MAX_SKILL_FILES`, `MAX_SKILLS_PER_USER`, `SKILL_NAME`, `skillPrefix`, `trimDescription`, `checkSkill`, `unzipSkill`); agent `instructions/skills.ts` (`listSkills`), `tools/find_skill.ts` (`findSkills`), `lib/skills.ts` (`getSkill`), `tools/load_skill.ts`, `read_skill_file.ts`, `search_skill.ts` (`SKILL_NAME`). No app import: `MAX_SKILL_BYTES`, `MAX_TEXT_BYTES`, `MAX_IMAGE_BYTES`, `frontmatter`, and the five types (used internally/tests).

### B31. `src/skills.test.ts`
- Five tests: a picked folder (nested prefix stripped, paths preserved, text/code/png accepted); a bad bundle rejected with the exact list of offending files (`.env`, `../etc/passwd`, `tool.exe`, `fake.png`, binary `.txt`); frontmatter name/description requirements and missing `SKILL.md`; `skillPrefix` value; zip handling (macOS junk skipped, 11 MiB bomb stops at the 10 MB limit, non-zip yields a problem). Not tested: file-count/size limits, depth limit, quoted frontmatter, DB queries.

### B32. `src/time.ts`
- **Contains**: time helpers for the agent (63 lines).
- **Exports**: re-export `validTimezone` (from `routines.ts`), `localTime(at,tz)` (e.g. "Friday 2026-11-28 14:05 (Asia/Dhaka, GMT+06:00)"), `parseTime(s,tz)` (accepts `YYYY-MM-DD` or `YYYY-MM-DD[T ]HH:mm` as wall-clock in the zone, else any `Date`-parsable ISO string, else `null`), `addDays(at,days,tz)` (wall-clock days, DST-safe), `daysBetween(a,b,tz)` (calendar days as seen in the zone).
- **Dependencies**: `./routines` (`validTimezone`, `zonedTime`) (note: this pulls the routines table definitions into any importer of `time.ts`).
- **Consumers**: agent `channels/eve.ts` (`localTime`, `validTimezone`), `lib/start-run.ts` (`localTime`), `tools/time.ts` (`localTime`, `parseTime`, `addDays`, `daysBetween`, `validTimezone`).

### B33. `src/time.test.ts`
- One test covering `localTime`, `parseTime` (valid and "nope"), `addDays` across the New York DST change, `daysBetween` Dhaka. Leftover comment "Late evening in New York..." that does not match the assertion.

### B34. `src/tools.ts`
- 7 lines of code: `type SearchOutput = { query; results: {url,title,snippet,markdown?}[] }`. Shared contract between the agent's `web_search` tool (`apps/ai-agent/agent/tools/web_search.ts`) and the web chat renderer (`apps/web/src/components/chat/messages.tsx`) so a shape change is a compile error on both sides. Type only, no runtime.

---

## C. Technical Architecture

**Module layout** (all under `src/`, one file per subpath export, no barrel file). Internal dependency edges (from reading imports):
- `db.ts` ← type-only dependency on `schema.ts`.
- `schema.ts` — leaf (drizzle pg-core).
- `routines.ts` → `db.ts` (type), drizzle; defines its own tables; defines the time maths.
- `time.ts` → `routines.ts` (`zonedTime`, `validTimezone`).
- `computer.ts` → `db.ts`, `schema.ts`; dynamic → `agent-users.ts`, `@e2b/desktop`, `e2b`, `jose`.
- `agent-users.ts` → `computer.ts` (`agentName`, `computerOn`), `db.ts`, `schema.ts`. (Circular with `computer.ts` but resolved through the dynamic import.)
- `memory.ts`, `mcp.ts`, `rate-limit.ts`, `skills.ts` → `db.ts`, `schema.ts`.
- `providers.ts` → `models.ts`, `provider-catalog.json`; `scripts/sync-providers.ts` → `providers.ts` (types and `ADAPTED_NPM`/`EFFORTS`).
- `r2.ts` → `files.ts`. `files.ts`, `models.ts`, `auth.ts`, `math.ts`, `tools.ts` — leaves.
- `scripts/computer-template.ts` → `computer.ts` (template name) and copies `scripts/k4-agent.sh`.

**External packages** (from `package.json`): `drizzle-orm` (schema, queries), `jose` (JWT verify in `auth.ts`; JWT signing in `computer.ts`), `@aws-sdk/*` (R2), `e2b` and `@e2b/desktop` (computer), `fflate` (zip), `mathjs` (calculator), `node:crypto`/`node:net` built-ins. Runtime: Bun (tests via `bun test`, scripts via `bun`).

**Data flow (as implemented)**:
1. Browser sends a Neon-Auth JWT → `auth.userFromBearer` (backend and agent) → `AppUser`.
2. Backend and agent write/read the same Postgres tables through `Db` (backend neon-serverless, agent neon-http); every shared query takes a `userId`.
3. Provider credentials: backend `checkCredentials` → `encryptKey` → `user_provider_key.sealed` (+ plain `config`); agent `decryptKey` → builds AI SDK provider using `ADAPTED_NPM` adapters; model refs `byok:<provider>/<model>` flow through `resolveModel`.
4. Files: backend/agent create keys with `fileKey`, presign via `r2.presignUpload/Download`; browser/computer talk to R2 directly; `ownsKey`/`chatPrefix` provide ownership by key prefix.
5. Computer: backend/agent call `userDesktop`/`runOnComputer`; shell scripts inside the sandbox (`k4-agent.sh`) create per-agent users; `agent-users.ts` removes them when chats are deleted or via an hourly sweep.
6. Routines: schedule dispatcher computes `nextRun`; `createRun` creates chat + run row atomically; agent run finishes, `needsUser` forces approval drafts for risky actions.

**Patterns**:
- Source-level monorepo package, "exports map of TypeScript files", no compile step.
- Lazy loading of heavy SDKs (E2B, AWS SDK, mathjs, jose signing) via dynamic `import()`.
- Tenant isolation by convention: every query/key includes `userId` and the code comments state the rule; there are no foreign keys or row-level security in this package.
- Defence in depth through allowlists (`models`, `ALLOWED_FILE_TYPES`, `ADAPTED_NPM`, skill extensions) and "validate everything from the browser" functions.
- Sync-from-source generation (`sync-providers.ts` produces `provider-catalog.json`).
- Per-process caches (`warm`, `windows`, `swept`) with simple caps.

---

## D. Features and Functionality

| Feature | Files | How | Status / limits |
|---|---|---|---|
| Auth token verification | `auth.ts` | JWKS EdDSA JWT check | Implemented, used by backend and agent. Test misses some negative cases. |
| Rate limiting (DB + memory) | `rate-limit.ts`, `schema.ts` | fixed window | Implemented, widely used. No row cleanup found in `apps/` (grep for deletes of `rate_limit` found only a test). |
| Model allowlist and pickers | `models.ts` | static list + fallbacks | Implemented. Static; `openrouter/free` window differs from catalog. |
| BYOK provider catalog | `provider-catalog.json`, `providers.ts`, `sync-providers.ts` | models.dev snapshot, credential forms, encryption | Implemented. Catalog is server-only. 57 providers / 1,826 models. |
| Encrypted provider keys | `providers.ts` | AES-256-GCM with AAD, rotation fallback | Implemented and tested; rotation script lives in backend. |
| File policy and R2 | `files.ts`, `r2.ts` | prefix-owned keys, presigned URLs | Implemented. `r2.ts` untested. |
| Skills (upload, search, load) | `skills.ts` | validation, zip, DB queries | Implemented; DB queries untested. |
| Custom MCP via Composio | `mcp.ts` | REST to Composio | Implemented. Free-plan sharing workaround (`hiddenCustom`). |
| Agent memory note | `memory.ts` | one text row per user | Implemented (minimal). |
| Cloud computer | `computer.ts`, `agent-users.ts`, `scripts/*` | E2B desktop, per-agent Linux users | Implemented; untested; complex shell inside TS strings. |
| Routines (scheduled runs, approvals) | `routines.ts`, `time.ts` | tables, `nextRun`, `needsUser` | Implemented. Denylist-based approval policy. |
| Calculator | `math.ts` | locked-down mathjs | Implemented. No time limit. |
| Time helpers | `time.ts` | Intl-based | Implemented. |
| Web search result type | `tools.ts` | shared type | Implemented (type only). |

**Exports with no app consumer found (grep)**: `FileMetadata`, `DeleteFilesResult`, `McpAuth`, `EFFORTS`, `Kind`, `Catalog`, `modelRef` (tests only), `MAX_SKILL_BYTES`, `MAX_TEXT_BYTES`, `MAX_IMAGE_BYTES`, `frontmatter`, `SkillFile`, `SkillFileInfo`, `CheckedFile`, `SkillProblem`, `CheckedSkill`, `ApprovalAction`, `ApprovalStatus`, `RunStatus`, `zonedTime` (used by `time.ts`), `COMPUTER_TEMPLATE` (template script only), `agentName` (agent-users only), `sweepAgentUsers`, `maybeSweep` (internal only), `FILE_URL_TTL_SECONDS` (r2 only), `userComputer`, `agentMemory` (schema; only shared internals / backend test). Most are types or constants used inside the package; they are not necessarily dead. `DeleteFilesResult` and `FileMetadata` are plain exported types used as return/param types inside the package.

---

## E. Technical Stack

- **Language**: TypeScript (source `.ts` consumed directly), Bash (`k4-agent.sh`, embedded scripts in `computer.ts`/`agent-users.ts`), JSON.
- **Runtime/test**: Bun (root `devEngines.packageManager` bun 1.4.4; `bun --version` printed 1.4.4 locally); tests with `bun:test`; `@types/bun ^1.3.1` (shared). Root: `typescript 7.0.2` (verified in `node_modules/typescript/package.json`), `@biomejs/biome 2.6.7`, `turbo ^2.11.11`, engines node `26.x`.
- **Runtime libs** (versions as declared in `packages/shared/package.json`): drizzle-orm ^0.45.4, jose ^6.2.17, mathjs 15.3.0, fflate 0.8.3, e2b ^2.64.0, @e2b/desktop ^2.5.0, @aws-sdk/client-s3 ^3.1171.0, @aws-sdk/s3-request-presigner 3.1171.0. Installed versions: unknown (these packages are hoisted into per-package `node_modules`, not at root; not inspected).
- **Database**: PostgreSQL via Drizzle (`pg-core`); migrations generated by drizzle-kit in `apps/backend` (`drizzle-kit ^0.31.11`).
- **External services referenced**: Neon Auth JWKS, Cloudflare R2, E2B, Composio API (v3.1), models.dev (sync only), Google Chrome download, Cua Driver, uv, browser-use 1.0.6, yt-dlp.
- **Formatting/lint**: Biome (root `biome.json`, tab indentation). **Build**: none for this package. **Type-check**: no script in this package; tsconfig has `strict`.

---

## F. Code Quality Review

Severity legend: Critical / High / Medium / Low. "Potential risk" = no observed failure; evidence given.

### F1. `src/computer.ts` FIREWALL constant (lines 23-30), used in `ensureStream` — Medium (potential risk)
- Problem: rules `iptables -F INPUT`, accept loopback/established/49983/6080, then `iptables -A INPUT -p tcp -j DROP`. Only IPv4 `iptables` is configured; only TCP is dropped; the chain's default policy is not set to DROP; no `ip6tables` rules appear anywhere in the package.
- Why it matters: the computer's ports are public (`allowPublicTraffic: true`); the code's own comment says the firewall is one of the two locks (with the stream token) protecting raw VNC (5900+N) and Chrome CDP (9222+N). UDP and IPv6 exposure is not addressed in code.
- Recommendation: set `iptables -P INPUT DROP`, add `ip6tables` equivalents (or disable IPv6), and add a test/check that probes closed ports. Verify whether E2B exposes IPv6 (unknown).

### F2. `src/computer.ts` `user_computer` secrets stored in plaintext (schema.ts lines 66-75, computer.ts `create`) — Medium
- Problem: `stream_password` (VNC password) and `stream_key` (JWT signing key for the live view) are stored unencrypted in Postgres, unlike provider keys which are AES-GCM sealed. `streamPassword` is also passed on a command line (`x11vnc -storepasswd ${password}` in `ensureStream`).
- Why it matters: a DB read leak lets an attacker mint valid stream tokens for any user's computer (public ports) — the stream key is the credential. Process arguments are visible to other local users while the command runs (agents are separate Linux users on the same machine).
- Recommendation: encrypt both at rest with the existing `encryptKey` pattern (or derive the stream key from a master secret + user id); pass the password via stdin/file.

### F3. `src/computer.ts` `K4_INSTALL` / `SUDOERS` (lines 35-42) — Medium (design risk)
- Problem: agents may run `sudo k4-install <pkg>`, which executes `apt-get install` as root for any package name matching the regex. Maintainer scripts of installed packages run as root; the image also contains Google's apt source (the Chrome `.deb` adds a repo).
- Why it matters: it is a deliberate narrowing (the comment explains `apt-get install *` was worse), but remains broad root-equivalent capability for the agent (a model with prompt-injection exposure).
- Recommendation: restrict to an explicit allowlist of packages or run installs in a user-space prefix; document the residual risk.

### F4. `src/computer.ts` `runOnComputer` retry (lines 351-382) — Medium (potential risk)
- Problem: on any non-`CommandExitError` failure (connection break) it re-runs the whole command once. If the command had already started in the sandbox, it can execute twice (the `/tmp/k4-<id>.sh` file is deleted by `rm -f` only at the end of the first run).
- Why it matters: agent commands are arbitrary (may send mail, upload, charge). Duplicate execution is possible.
- Recommendation: only retry before the script file is written/started; or make it idempotent via a marker file.

### F5. `src/computer.ts` ↔ `src/agent-users.ts` circular import — Low
- Problem: `agent-users.ts` imports `computer.ts` statically; `computer.ts` imports `agent-users.ts` dynamically (`void import("./agent-users")` in `userDesktop`).
- Why it matters: works today because of the dynamic import; a future static import would break. Also the `maybeSweep` call result is discarded with no `.catch` on the `import()` promise itself (an import failure would be an unhandled rejection).
- Recommendation: move `agentName`/`computerOn` to a small module both import; add `.catch`.

### F6. `src/computer.ts` large file mixing concerns (shell scripts as TS strings, E2B lifecycle, caching) — Low
- No unit tests for `computer.ts`, `agent-users.ts`, `k4-agent.sh` or the template script. Behavioural regressions (e.g. LRU eviction, sweep rules, DB races) are untested. Recommendation: extract shell to `.sh` files with shellcheck and add integration tests against a fake `Desktop`.

### F7. `src/agent-users.ts` raw SQL with hard-coded names (lines 73-80, 103-110) and `src/routines.ts createRun` (lines 255-262) — Low/Medium
- Problem: SQL strings reference `agent_event`, `chat`, `user_routine_run` and column names directly, bypassing Drizzle table objects.
- Why it matters: a schema rename will not be caught by TypeScript. `agent_event` has no index on `(user_id, type)`; the recursive CTE filters by `user_id` and `type` and joins on `session_id` (PK prefix covers the join).
- Recommendation: use `${agentEvent.sessionId}` style references or a shared constant; add a test that runs these queries.

### F8. `src/providers.ts` `parseRef` (lines 118-129) missing-slash edge case — Low
- Problem: when the ref has no `/`, `indexOf` returns -1, so `rest.slice(0,-1)` is used as the provider id and the whole `rest` as the model id. Example: `byok:custom-mine` resolves provider `custom-min` (matches `CUSTOM_ID`) with model `custom-mine`, and is accepted for user-named kinds.
- Why it matters: yields a well-formed-looking ref that was never intended; the agent re-checks user-named models against the saved list (per the comment), so impact is limited.
- Recommendation: return `null` when `slash === -1`; add a test.

### F9. `src/providers.ts` `baseUrlError` / `src/mcp.ts` `mcpUrlError` — Medium (potential risk: SSRF)
- Problem: both rely on hostname text only. Public-looking hostnames that resolve to private/loopback addresses (wildcard DNS such as `*.nip.io`, DNS rebinding) and HTTP redirects to internal hosts are not handled by these checks. `mcpUrlError` additionally does not block `.internal`, `.local` or `.lan` suffixes (only `localhost`, digit-dot hosts and bracketed IPv6), unlike `baseUrlError`.
- Why it matters: `baseUrlError` guards URLs the agent server calls with the user's key (SSRF to cloud metadata/internal services). The code does not resolve DNS or pin IPs; whether the agent's adapters follow redirects is unknown (not in this package). `mcpUrlError` URLs go to Composio, not this server, so exposure is lower.
- Recommendation: resolve and check IPs at call time in the agent, disable redirects, apply the same suffix list in `mcpUrlError`.

### F10. `src/routines.ts` `needsUser` denylist (lines 111-113) — Medium (potential risk)
- Problem: unattended runs are blocked only for slugs containing one of ~24 verbs. Slugs like `GOOGLECALENDAR_CREATE_EVENT` (can send invitations), `*_UPLOAD_*`, `*_SUBMIT_*`, `*_UNSUBSCRIBE`, `*_CANCEL_*`, `*_REVOKE_*`, `*_WRITE_*`, `*_UPDATE_*`, `*_ADD_*` do not match. The unit test only includes obvious positives and negatives.
- Why it matters: this is the guardrail that stops autonomous routine runs from taking outward-facing actions; a denylist fails open for unknown verbs.
- Recommendation: invert to an allowlist of read-only verbs (FETCH, GET, LIST, SEARCH, READ, FIND, CREATE_..._DRAFT), or require approval for all non-read slugs.

### F11. `src/routines.ts` `validStart` and `src/time.ts` `parseTime` accept impossible dates (lines 181-182; time.ts 30-40) — Medium
- Problem: `validStart` is a regex only (`2026-13-45T25:61` passes) and `zonedTime` uses `Date.UTC`, which rolls over silently (month 13 becomes January next year). `parseTime` has the same behaviour for `YYYY-MM-DD`.
- Why it matters: a user/agent typo schedules a run on a different date without any error; `nextRun` for `monthly` with an impossible start day behaves oddly.
- Recommendation: validate ranges, round-trip the parsed date, add tests. Also DST gaps (non-existent local times) are only approximated by the two-pass offset; untested.

### F12. `src/routines.ts` schema: no DB constraints and some missing indexes (lines 26-101) — Low
- `repeat`, `status`, `trigger` are free-text columns typed in TS only (no CHECK constraints); `user_routine_approval` has no index on `run_id`/`routine_id`; no foreign keys between routine, run and approval (consistent with "no FK" policy but permits orphans). Recommendation: add CHECK constraints or enums and indexes if queries by run/routine exist (the queries live in apps, not audited).

### F13. `src/math.ts` no CPU/memory bound (lines 35-48) — Medium (potential risk)
- Problem: only the expression length (2,000 chars) is limited. Expressions such as huge ranges, large matrix constructors or big factorial/power calls are short but can consume large CPU/memory synchronously, blocking the event loop of the agent process.
- Evidence: no timeout/worker isolation exists in the file; mathjs runs in-process.
- Recommendation: run in a Worker with a timeout and memory limit, or reject known dangerous functions (`range`, `zeros`, `ones`, `random*`, etc.) and cap result size.

### F14. `src/auth.ts` swallows all errors, misconfiguration looks like "unauthenticated" (lines 28-46) — Low/Medium
- Problem: a missing `NEON_AUTH_JWKS_URL` or a JWKS network failure throws inside the `try` and returns `null`, indistinguishable from a bad token; no logging.
- Why it matters: an outage or typo in env makes every request 401 with no diagnostic trail. Also `email` defaults to `""` silently.
- Recommendation: log (rate-limited) non-`JOSE` errors; validate the env at startup.

### F15. `src/rate-limit.ts` unbounded table growth and boundary bursts (lines 11-32) — Low
- No cleanup of old `rate_limit` rows was found in `apps/` (only a test deletes rows), so one row per distinct key accumulates; fixed windows allow up to 2×max across a window boundary; the in-memory eviction drops the oldest-inserted key (an actively counted key can be evicted). Recommendation: periodic `delete where last_request < now - maxWindow`; document burst behaviour; use sliding window if abuse matters.

### F16. `src/files.ts` details — Low
- `typeOf` uses `name.split(".").pop()`: a name without a dot (e.g. `pdf`) maps to `application/pdf`, because the whole name is looked up as an extension. `ownsKey` rejects any key containing `..`, including legitimate file names like `a..b.txt`. `ownsKey` checks only the user prefix, not the chat id. `TYPES` and `ALLOWED_FILE_TYPES` are maintained separately (e.g. `audio/mp4` allowed but no extension maps to it). `ALLOWED_FILE_TYPES` includes `image/svg+xml`; with `presignDownload(..., inline=true)` an SVG would be served inline from the R2 origin (potential risk: script in SVG executes on that origin; it is not the app origin, so impact depends on the R2 domain setup, unknown).
- Recommendation: use `lastIndexOf('.')` and require a dot; add consistency test; force `attachment` for SVG.

### F17. `src/r2.ts` — Low
- Duplicate stacked doc comment (lines 84-85). `listFiles` loads every key under a prefix into memory and `deletePrefix` has no cap. `config()` is called on every operation (cheap). `headFile` propagates raw SDK errors. No tests for presign/deleteFiles. `deleteFiles` does not de-duplicate keys. Recommendation: tidy comments, add a fake-S3 test.

### F18. `src/memory.ts` upsert may not refresh `updated_at` — Low (potential risk)
- `replaceMemory` uses `onConflictDoUpdate({ set: { content } })`; `schema.ts` relies on `$onUpdate(() => new Date())` for `updatedAt`. Drizzle's `$onUpdate` is documented for `update` builders; whether it applies to `onConflictDoUpdate.set` was not verified here, so `updated_at` may stay stale. The cap `MAX_MEMORY_CHARS` is not enforced inside `replaceMemory` (callers do via zod).
- Recommendation: set `updatedAt: new Date()` explicitly in `set`; enforce the cap in the function.

### F19. `src/mcp.ts` — Low/Medium
- `call()` sends an empty `x-api-key` when `COMPOSIO_API_KEY` is unset (no early error). `toolkitTools` returns an empty array on any non-200 or non-JSON response with no error (silent failure, the agent then sees no tools). `findToolkit` fetches up to 1,000 custom toolkits unpaginated. `hiddenCustom` runs a `selectDistinct` over all other users' rows on each session (scales with total users). `ensureToolkit` creates toolkits with `user_id: "all"` (shared across all users of the Composio project); the comment documents this as a free-plan workaround. Recommendation: validate the env, surface errors, cache `hiddenCustom`, paginate.

### F20. `src/skills.ts` — Low
- `frontmatter` only supports single-line `name:`/`description:`; a YAML block scalar (`description: >`) yields the literal `>` which passes the "non-empty" check. `TEXT` lists `.ts` as `text/plain` and no `.html`; accepted `.js/.py/.sh` files are stored but never executed here (execution is up to the agent; unknown). Errors for oversized zips depend on counting only completed files for `MAX_SKILL_FILES * 2`. No tests for count/size/depth limits or DB queries. Recommendation: parse frontmatter with a small YAML subset or reject `>`/`|`; add limit tests.

### F21. `src/providers.ts` misc — Low
- `label()` throws `TypeError` for a variable name with an empty segment (`w[0]` undefined, e.g. `A__B`); current catalog vars are fine. `checkCredentials`: when `serviceAccount` JSON includes a project and the user's `project` input is only whitespace, `!input.project` is false so the JSON project is not used and a later "Project ID is required" error appears (edge). `hint` exposes the last 4 characters of the key by design. `userModel(id, 0)` places `contextWindow: 0` in `parseRef` results (callers use `asOption`'s fallback; tests do not cover). `CONTEXT` const is declared after `fieldsOf` (works only because `fieldsOf` runs after module init). `ADAPTED_NPM` must be kept in sync manually with the agent's adapters (only the sync script enforces it).

### F22. `scripts/sync-providers.ts` — Low/Medium
- Network response cast with `as Source`, no schema validation, no timeout/retry, output not reproducible and not pinned to a models.dev commit. A transient bad upstream payload could silently drop or alter models in a commit (the only guard is "no tool-calling models" and base checks). The generated JSON is committed (294 KB) and loaded fully into server bundles of the agent and backend through `providers.ts` (every importer pays the parse cost; the agent bundle size is a stated concern in `r2.ts` comments). Recommendation: validate with zod, add a diff-size sanity check, or lazy-load the catalog.

### F23. `scripts/computer-template.ts` supply chain — Medium (potential risk)
- Build runs `curl -fsSL https://cua.ai/driver/install.sh | bash` and `curl ... | sh` for uv, downloads Chrome `.deb` without checksum, and installs `yt-dlp` unpinned, as part of an image that agents (LLM-controlled) use. Only `browser-use==1.0.6` is pinned. Recommendation: pin versions/checksums, vendor installer scripts.

### F24. `provider-catalog.json` data quality — Low
- See B21 anomalies: duplicate display names within a provider (12 providers), a double-space name, 63 `name == id` models, `~`-prefixed ids that would fail `MODEL_NAME`, tiny context windows (4,095 and 8,191 for gpt-3.5/gpt-4), and `openrouter/free` window mismatch with `models.ts`. A test that checks only `npm`, windows and efforts will not catch these.

### F25. Tests and tooling — Medium
- Coverage exists for `auth`, `files`, `math`, `mcp`, `memory` (pure function only), `models`, `providers`, `rate-limit` (memory limiter only), `routines` (time and policy), `skills` (validation), `time`. **No tests** for: `computer.ts`, `agent-users.ts`, `r2.ts`, `schema.ts`, `db.ts`, `tools.ts`, both shell scripts, `computer-template.ts`, `sync-providers.ts`; none for DB-backed functions (`overLimit`, `readMemory`, `replaceMemory`, `listSkills`, `findSkills`, `getSkill`, `runOfSession`, `runById`, `createRun`, `listMcp`, `hiddenCustom`, `slugInUse`). `providers.test.ts` mutates global `process.env` (restored only at the end). No `typecheck`/`lint` script in this package, `tsconfig` omits `include`/`module`/`moduleResolution`/`resolveJsonModule`; whether CI type-checks shared is unknown.

### F26. Dependency declaration consistency — Low
- `@aws-sdk/client-s3 ^3.1171.0` vs `@aws-sdk/s3-request-presigner 3.1171.0` (exact) can drift out of lockstep (the AWS SDK expects matching versions); `fflate` and `mathjs` exact while `jose`, `e2b`, `drizzle-orm` caret. `drizzle-orm ^0.45.4` is also declared in both apps (duplicate declaration of a shared dependency).

### F27. Cross-package config drift (observed in `apps/backend/drizzle.config.ts`, outside scope) — Low (potential risk)
- `tablesFilter` lists 11 tables but not `user_computer`, which `schema.ts` defines and migrations `0005`/`0006`/`0008` create. Because `tablesFilter` applies to `drizzle-kit push`, a push may ignore this table (not verified by running).

### F28. Organization / naming consistency — Low
- Routines tables live in `routines.ts` while the rest is in `schema.ts` (documented as intentional). `time.ts` imports from `routines.ts` (so a generic helper depends on a domain module and its table definitions). `providers.ts` mixes the catalog, form schema, URL policy, credential parsing and cryptography (470 lines). Comments contain a stale remark in `time.test.ts` and `models.ts` ("ponytail:" note). Otherwise the code is consistently commented with rationale.

---

## G. Overall Assessment

**Done well**
- Clear, reasoned security design in places that matter: AAD-bound AES-GCM with key rotation fallback, strict JWT verification (alg, iss, aud, exp, sub), service-account-only credentials (explicitly blocking `external_account`), prefix-based file ownership with traversal tests, zip-bomb counting, whole-upload skill validation, header-injection-safe content disposition, signed-header presign for uploads.
- Tests for most pure logic, written around real attack/edge cases (cross-user decrypt, path climbing, bomb, DST).
- Lazy loading of heavy SDKs and clear module boundaries per export; shared contract types (`SearchOutput`, `Db`) keep apps in sync.
- Comments explain why, including operational runbooks (key rotation, template build).

**Needs improvement**
- Untested infrastructure code (computer, agent-users, r2, DB queries) and no typecheck script for the package.
- Network exposure of the per-user computer relies on a partial firewall (IPv4/TCP only) plus plaintext stream secrets in the DB.
- Policy guardrails written as denylists (`needsUser`, partially `baseUrlError`) and URL checks without DNS/redirect handling.
- Input validation gaps for dates (`validStart`, `parseTime`) and unbounded compute (`math`).

**Technical debt**
- Big shell scripts embedded in TypeScript strings; circular import `computer` ↔ `agent-users`; raw SQL with hard-coded names; a generated 294 KB catalog imported eagerly; manual `ADAPTED_NPM` sync; rate-limit table without cleanup.

**Weaknesses**: single-process caches (`warm`, `swept`, `windows`) mean multi-instance behaviour differs (documented for the memory limiter); `hiddenCustom` and `findToolkit` scale with total users/toolkits; Composio free-plan workaround is architecturally awkward.

**Scalability**: Postgres-backed limiter and chat/event tables scale with the DB; computer management is one sandbox per user with up to 4 agent desktops per sandbox (resource ceiling 4 CPU/8 GB in the template). Catalog lookups are linear but small.

**Prioritized action items**
1. (Medium) Harden the computer's network lock: default-DROP policy, UDP and IPv6, and encrypt `stream_key`/`stream_password` at rest (F1, F2).
2. (Medium) Turn `needsUser` into an allowlist or default-deny for non-read actions (F10).
3. (Medium) Add DNS/redirect protections for BYOK `baseURL` calls (agent side) and align `mcpUrlError` with `baseUrlError` (F9).
4. (Medium) Add date range validation to `validStart`/`parseTime` with tests (F11); add a time/memory bound to `evaluateMath` (F13).
5. (Medium) Make `runOnComputer` retry safe against double execution (F4).
6. (Medium) Add tests for `computer.ts`/`agent-users.ts` logic, DB-backed queries and `r2.ts`; add a `typecheck` script and complete `tsconfig` (F25).
7. (Low) Fix small logic edge cases: `parseRef` missing slash, `typeOf` no-dot names, `updated_at` on upsert, `label()` empty segment, `frontmatter` block scalars (F8, F16, F18, F20, F21).
8. (Low) Add cleanup for `rate_limit`, validate sync script input and consider lazy-loading the catalog (F15, F22).
9. (Low) Pin template installers, align AWS SDK versions, add `user_computer` to `tablesFilter` (F23, F26, F27).

---

## Coverage

**Read completely (Read tool, start to end, no offset/limit):**
- `packages/shared/package.json`
- `packages/shared/tsconfig.json`
- `packages/shared/scripts/computer-template.ts`
- `packages/shared/scripts/k4-agent.sh`
- `packages/shared/scripts/sync-providers.ts`
- `packages/shared/src/agent-users.ts`
- `packages/shared/src/auth.ts`
- `packages/shared/src/auth.test.ts`
- `packages/shared/src/computer.ts`
- `packages/shared/src/db.ts`
- `packages/shared/src/files.ts`
- `packages/shared/src/files.test.ts`
- `packages/shared/src/math.ts`
- `packages/shared/src/math.test.ts`
- `packages/shared/src/mcp.ts`
- `packages/shared/src/mcp.test.ts`
- `packages/shared/src/memory.ts`
- `packages/shared/src/memory.test.ts`
- `packages/shared/src/models.ts`
- `packages/shared/src/models.test.ts`
- `packages/shared/src/providers.ts`
- `packages/shared/src/providers.test.ts`
- `packages/shared/src/r2.ts`
- `packages/shared/src/rate-limit.ts`
- `packages/shared/src/rate-limit.test.ts`
- `packages/shared/src/routines.ts`
- `packages/shared/src/routines.test.ts`
- `packages/shared/src/schema.ts`
- `packages/shared/src/skills.ts`
- `packages/shared/src/skills.test.ts`
- `packages/shared/src/time.ts`
- `packages/shared/src/time.test.ts`
- `packages/shared/src/tools.ts`

**Partially read by eye, remainder analysed by script:**
- `packages/shared/src/provider-catalog.json`: lines 1-1800 read directly (providers openai, anthropic, google, xai, mistral, deepseek, and the first ~1,240 lines of the openrouter list). Lines 1801-12685 were NOT read line by line; they were parsed and analysed by read-only `node -e` scripts (counts, key sets, duplicates, regex checks, cross-references to `models.ts`). Any anomaly not detectable by those scripts in lines 1801+ is therefore unknown.

**Outside the package but read for usage verification (read-only):** `apps/backend/drizzle.config.ts`, root `package.json`, `biome.json`, `turbo.json`, `apps/backend/package.json`/`apps/ai-agent/package.json` (grep lines), list of `apps/backend/drizzle/*.sql` files, and `grep` over `apps/`.

**Unread tracked files:** none other than the partial read of `provider-catalog.json` described above. `.env` files were deliberately not opened.
