# Backend Audit: `apps/backend/`

Branch `agent`. Scope: the 55 git-tracked files under `apps/backend/` (verified with `git ls-files apps/backend | wc -l` = 55). Every tracked file was read completely. Pieces of `packages/shared` that the backend calls were also read, to understand behavior (not audited): `auth.ts`, `rate-limit.ts`, `schema.ts`, `routines.ts`, `mcp.ts`, `files.ts`, `memory.ts`, `r2.ts`, `providers.ts`, `computer.ts`, `skills.ts`, `agent-users.ts`, `db.ts`.

Method notes and limits:
- Nothing was executed, built, installed or migrated. Statements about runtime behavior come from reading source. Where I also read installed library source under `node_modules`, that is stated.
- `apps/backend/.env` exists on disk. It is untracked and git-ignored (`.gitignore` lines `.env`, `.env.production`; root `.gitignore` also ignores `.env`, `.env.local`, ...). Its contents were NOT read.
- `apps/backend/.turbo/turbo-test.log` and `node_modules/` exist on disk and are not tracked; ignored.
- The agent app (`apps/ai-agent`) and web app (`apps/web`) were not audited. Anything about their behavior is marked "unknown" unless a backend file states it in a comment.

---

## A. Folder Overview

**What it is.** `apps/backend` is the HTTP/WebSocket API server of the K4 bot monorepo. It is a single Hono (4.13.18) application, written in TypeScript, that runs on Bun (`hono/bun`, `Bun.serve`-style default export, `bun:test`). Its module entry is `src/index.ts`, which exports the Hono app type `AppType` (via `package.json` `exports["./app"]`) and a default `{ port, fetch, websocket }` object.

**Responsibilities.**
1. Authenticate every API call by verifying the Neon Auth (Managed Better Auth) EdDSA JWT sent as `Authorization: Bearer ...` (verification code lives in `@repo/shared/auth`; sign-in itself is not done here).
2. Per-user CRUD for chats (one chat = one eve agent session), agent event replay, memory notes, uploaded skills, custom MCP servers (hosted by Composio), model-provider credentials (encrypted), routines (scheduled agent runs) and routine approvals.
3. Brokering to third parties without carrying bytes itself: R2 presigned URLs for files, E2B cloud-desktop "computer" live view and terminal, Composio (connected apps, custom MCP toolkits, tool execution on approval), OpenRouter (speech-to-text).
4. Cross-cutting HTTP concerns: request id, logging, secure headers, gzip, CORS, body-size limits, validation-error shaping, JSON-only error responses, per-user rate limiting.
5. Owns the Drizzle migration history (`drizzle/`) for the whole shared schema.

**Connections to the rest of the project.**
- `packages/shared` (`@repo/shared`, workspace dependency): provides the DB schema (`schema.ts`, `routines.ts`), auth, rate limiting, R2, E2B computer control, provider catalog and encryption, skill validation, MCP/Composio helpers. The backend is largely a thin HTTP layer over it. `drizzle.config.ts` points at `../../packages/shared/src/schema.ts` and `routines.ts` as the schema source.
- `apps/web`: imports `type { AppType } from "backend/app"` in `apps/web/src/lib/api.ts` (Hono RPC typed client). CORS and terminal Origin checks allow `WEB_URL` (default `http://localhost:3000`), plus any localhost origin when `NODE_ENV !== "production"`.
- `apps/ai-agent` (the eve agent; not read): shares the same Postgres database and `@repo/shared`. Backend comments state: the agent persists `agent_event` rows, reads/writes `agent_memory`, decrypts `user_provider_key` rows, writes routine steps/approvals, runs the routine dispatcher schedule. The backend calls the agent's `/eve/v1/session/:id/end` endpoint (through `EVE_URL`, default `WEB_URL`, i.e. via the web app's proxy) when deleting chats or routines.
- External services: Neon Postgres (pooled `DATABASE_URL`, unpooled `DATABASE_URL_UNPOOLED` for migrations), Neon Auth JWKS (`NEON_AUTH_JWKS_URL`), Cloudflare R2 (S3 API), E2B (desktop sandboxes), Composio (REST + SDK), OpenRouter.

**Layout (tracked files).**

| Path | Count | Purpose |
|---|---|---|
| `src/` | 13 | Route modules, auth middleware, DB client, app entry |
| `test/` | 2 | Bun tests (one DB-free, one real-Postgres-gated) |
| `scripts/` | 1 | Provider key re-encryption script |
| `drizzle/*.sql` | 17 | Migrations 0000-0016 |
| `drizzle/meta/*_snapshot.json` | 17 | Drizzle Kit schema snapshots |
| `drizzle/meta/_journal.json` | 1 | Migration journal |
| config | 4 | `package.json`, `tsconfig.json`, `drizzle.config.ts`, `.gitignore` |

---

## B. Complete File-by-File Documentation

### B.1 Configuration files

#### `apps/backend/package.json`
- **Contains:** package manifest for workspace package `backend` (`"type": "module"`).
- **Scripts:** `dev` = `bun run --hot src/index.ts`; `db:push` = `drizzle-kit push`; `db:generate` = `drizzle-kit generate`; `db:migrate` = `drizzle-kit migrate`; `test` = `bun test`; `providers:reseal` = `bun scripts/reseal-provider-keys.ts`. There is NO `start`, `build`, `typecheck` or `lint` script.
- **Dependencies:** `@composio/core ^0.31.0`, `@hono/zod-validator ^0.9.1`, `@neondatabase/serverless ^1.2.1`, `@repo/shared workspace:*`, `drizzle-orm ^0.45.4`, `hono 4.13.18` (exact pin), `zod ^4.6.7`.
- **devDependencies:** `@types/bun ^1.3.1`, `drizzle-kit ^0.31.11`, `jose ^6.2.17` (used only by `test/routes.test.ts`), `typescript 7.0.2`.
- **exports:** `"./app": "./src/index.ts"` (consumed by the web app as `backend/app` for the `AppType` type).
- **Relationships:** consumed by the monorepo's Turbo pipeline (root `package.json` runs `turbo run test/dev/build`); root `engines` says `node 26.x` and `devEngines.packageManager` bun 1.4.4, but the backend code only works on Bun (uses `hono/bun`, `bun:test`, `Bun.serve`).
- **Notes:** `drizzle-orm` and `jose` are also direct dependencies of `@repo/shared`. Backend source never imports `jose` (only the test does).

#### `apps/backend/tsconfig.json`
- **Contains:** `compilerOptions: { types: ["bun"], skipLibCheck: true, strict: true }`, `exclude: ["node_modules"]`.
- **Does:** type-checking configuration for editors/`tsc`. No `include`, `target`, `module`, `moduleResolution`, `noEmit`, or extra strictness flags (`noUncheckedIndexedAccess`, etc.) are set; they rely on compiler defaults (TypeScript 7.0.2). No script in `package.json` runs it.

#### `apps/backend/.gitignore`
- **Contains:** Hono template ignore list: `.yarn/`, `.vscode/*` (except `launch.json`, `*.code-snippets`), `.idea/*` entries, `node_modules/`, `.env`, `.env.production`, `logs/`, `*.log`, npm/yarn/pnpm/lerna debug logs, `.DS_Store`, `.vercel`.
- **Notes:** ignores `.env` and `.env.production` only; `.env.local` etc. here are not covered but the root `.gitignore` covers `.env.local`, `.env.development.local`, `.env.test.local`, `.env.production.local`. Contains Yarn/Vercel leftovers although the project uses Bun.

#### `apps/backend/drizzle.config.ts`
- **Contains:** Drizzle Kit config via `defineConfig`.
- **Does:** throws at load if `process.env.DATABASE_URL_UNPOOLED` is unset (even for `generate`, which needs no DB). `schema` = `["../../packages/shared/src/schema.ts", "../../packages/shared/src/routines.ts"]` (relative to cwd, so commands must run from `apps/backend`). `out: "./drizzle"`, `dialect: "postgresql"`, `dbCredentials.url` = unpooled URL (comment: Neon migrations use the direct connection).
- **`tablesFilter`:** `rate_limit, chat, agent_event, agent_memory, app_cache, user_skill, user_mcp, user_provider_key, user_routine, user_routine_run, user_routine_approval`. Comment: push only touches these tables so it never drops other tables in the DB (the Neon Auth schema coexists). **`user_computer` is NOT in the list** although it is defined in `schema.ts` and created by migration 0005 (see F-12).

### B.2 Application source (`src/`)

#### `apps/backend/src/index.ts`
- **Contains:** the Hono app composition, exported type `AppType`, and the Bun server default export.
- **Does:** builds a chained app (so Hono RPC infers all routes) with middleware in this order:
  1. `requestId()`, 2. `logger()`, 3. `secureHeaders()`, 4. `compress()` (comment: gzip for JSON/text over 1 KB),
  5. a custom post-processing middleware: after `next()`, if the response is 400 and its JSON body looks like zValidator's default failure (`success === false`, `error.name === "ZodError"`), it replaces the body with `{ error: "Invalid request.", fields: [...] }` listing only offending field paths (parses zod 4's JSON-string `message` field; falls back to empty `fields` if parsing fails),
  6. a body-size middleware: `/api/transcribe` skips it (own 1 MB limit); `POST /api/me/skills` uses `bodyLimit(11 MB)`; everything else `bodyLimit(64 KB)`,
  7. `cors({ origin: (o) => allowedOrigin(o) ? o : null, maxAge: 7200 })`.
- **Routes mounted:** `/api/chats` (chats), `/api/me/computer` (myComputer), `/api/files` (files), `/api/me/skills` (skills), `/api/me/mcp` (mcp), `/api/me/providers` (providers), `/api/routines` (routines), `/api/me` (me), `/api/terminal` (terminal), `/api/transcribe` (transcribe), `GET /` returns text `ok`. Specific `/api/me/*` sub-apps are mounted before the generic `/api/me` router.
- **Errors:** `.notFound` returns `{ error: "Not found" }` 404; `.onError` returns the `HTTPException`'s own response, else logs `requestId` + error with `console.error` and returns `{ error: "Internal Server Error" }` 500 (no stack trace to clients).
- **Exports:** `AppType`; default `{ port: Number(process.env.PORT ?? 8787), fetch: app.fetch, websocket }` (`websocket` from `hono/bun`, needed by `terminal.ts`).
- **Dependencies:** `hono` + middleware modules, `./auth` (`allowedOrigin`), all route modules.
- **Implementation details:** the auth middleware is applied inside each sub-router (`.use(requireUser)`), not globally; `/` and `/api/terminal` are not behind it (terminal authenticates in-band). `GET /` does not touch the DB (no real health check).

#### `apps/backend/src/auth.ts`
- **Contains:** env-derived constants, CORS origin predicate, `Env` type, `requireUser` middleware.
- **Exports:** `webUrl` (`WEB_URL` or `http://localhost:3000`), `isDev` (`NODE_ENV !== "production"`), `allowedOrigin(o)` (true if `o === webUrl`, or in dev if it matches `^http://(localhost|127\.0\.0\.1)(:\d+)?$`), `type Env = { Variables: { user: AppUser } }`, `requireUser`.
- **`requireUser`:** calls `userFromBearer(c.req.header("authorization"))` (shared; verifies EdDSA JWT with issuer/audience = origin of `NEON_AUTH_JWKS_URL`, requires `exp` and `sub`); 401 `{error:"Unauthorized"}` if null. Rate limit per user: GET/HEAD use `overLimitInMemory("api:<id>", 240, 60_000)` (per instance, no DB write); all other methods use `await overLimit(db, "api-write:<id>", 60, 60_000)` (shared Neon counter). Over limit gives 429 `{error:"Too many requests"}`. Sets `c.var.user` then `next()`.
- **Dependencies:** `@repo/shared/auth`, `@repo/shared/rate-limit`, `hono/factory`, `./db`.
- **Details:** unauthenticated requests are not rate limited. Every authenticated write costs one Neon write for the counter before the handler runs.

#### `apps/backend/src/db/index.ts`
- **Contains:** Neon serverless WebSocket pool and Drizzle instance.
- **Does:** throws at import if `DATABASE_URL` is unset. `new Pool({ connectionString, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 5_000 })`; `pool.on("error")` logs the message instead of crashing; `export const db = drizzle(pool, { schema })` with `import * as schema from "@repo/shared/schema"` (routine tables from `routines.ts` are not in this `schema` object, but they are used through direct table references, which does not need it).
- **Exports:** `pool`, `db`. `pool` is used by `scripts/reseal-provider-keys.ts` and `test/routes.test.ts` (`pool.end()`).
- **Details:** comment says Bun has a global WebSocket so `neonConfig.webSocketConstructor` is not needed. No explicit `max`, no shutdown hook.

#### `apps/backend/src/chats.ts`
- **Contains:** the `chats` router (`/api/chats`), all behind `requireUser`.
- **Endpoints:**
  - `GET /`: lists the user's chats (`id,title,updatedAt`) ordered by `updatedAt desc`, excluding chats that have a row in `user_routine_run` (raw `not exists` SQL). No pagination.
  - `POST /`: body `{title: trimmed 1..200}`; inserts with `crypto.randomUUID()` id; 201 `{id}`.
  - `GET /:id?after=N`: param must be `z.uuid()` else 404 JSON; loads the user's chat (404 if not theirs); if the chat has an `eveSessionId`, selects `agent_event` rows for that session AND `userId = caller` AND `line > after`, ordered by `(line,index)`. If every row has non-null `scope` it maps them into eve `initialEvents` shape (`type, scope, data, meta.position, meta.at`, and `endOfLine:false` on all but a line's last event); otherwise `events = []` (legacy rows without scope). Returns `{chat: <full row>, events}`.
  - `PATCH /:id`: body `{eveSessionId: string 1..200}`; updates only the caller's chat; 404 if none.
  - `DELETE /:id`: (1) reads the chat (ownership); (2) if it has a session, POSTs `${EVE_URL}/eve/v1/session/<id>/end` with the caller's own `Authorization` header and a 10 s timeout, logging non-ok statuses other than 404/409/410; (3) `deletePrefix(chatPrefix(userId, chatId))` from R2 (failures logged, never block); (4) `sessionTree(db, userId, eveSessionId)` (recursive CTE over `child.opened` events) to find helper sessions; (5) a transaction deleting `agent_event` rows for those sessions (user-filtered) and the chat row; (6) fire-and-forget `removeChatUsers` to delete Linux users on the user's computer if it is on. Returns `{ok:true}`.
- **Dependencies:** `@repo/shared/{agent-users,files,r2,schema}`, drizzle, `./auth`, `./db`.
- **Details:** `eveUrl = process.env.EVE_URL ?? webUrl`. The module-level validator named `chatId` is shadowed by a local `const chatId` inside the DELETE handler. The `PATCH` comment acknowledges a user may set any `eveSessionId` on their chat, hence the `userId` filter on event reads.

#### `apps/backend/src/computer.ts`
- **Contains:** the `myComputer` router (`/api/me/computer`) for the Computer panel (E2B desktop).
- **Endpoints:**
  - `GET /?session=ID`: `userDesktop(db, userId)` (finds/resumes/creates the user's E2B desktop, ensures live-view stack and firewall); if `session` is given, `agentDisplay(sbx, session)` finds that agent's VNC display number; mints a 15-minute HS256 stream token (`streamToken(streamKey, 5900 + display)`); builds a noVNC URL `https://<sbx.getHost(6080)>/vnc.html?autoconnect=true&resize=scale&path=websockify?token=...&password=<streamPassword>&reconnect=true&reconnect_delay=1000`; returns `{url, desktop: "yours"|"agent", startedAt}`.
  - `GET /status`: `{on: boolean}` via `computerOn` (asks E2B only; never resumes).
  - `POST /pause`: `{paused: boolean}` via `pauseComputer`.
- **Dependencies:** `@repo/shared/computer`, `./auth`, `./db`.
- **Details:** the stream never passes through the backend. The VNC password is placed in the URL query. `GET /` has side effects (starts a computer); `GET /status` was added so that merely opening the panel does not.

#### `apps/backend/src/files.ts`
- **Contains:** the `files` router (`/api/files`) for R2 file links. No bytes pass through the server.
- **Endpoints:**
  - `POST /upload`: body `{chatId: uuid, name: 1..255, type: must be in ALLOWED_FILE_TYPES, size: int 1..100 MB}`. Verifies the chat belongs to the caller; cleans the name (`cleanFileName`), builds key `u/<user>/c/<chat>/<uuid>/<encoded name>` (`fileKey`), then `Promise.all([presignUpload(key,{name,type,size}), presignDownload(key,name,SESSION_SECONDS)])` where `SESSION_SECONDS` = 7 days. Returns `{key,name,put,read}`.
  - `GET /?key=&inline=1`: `ownsKey(userId,key)` else 404; returns a presigned download URL (5 min default; `inline` flag switches Content-Disposition).
  - `GET /list?chatId=`: in-memory limit 20/min/user; lists R2 objects under `chatPrefix(userId, chatId)` and adds a display `name`.
  - `DELETE /?key=`: `ownsKey` check; `deleteFile(key)` from R2; then derives `chatId` from the key's 4th segment, looks up the caller's chat session, and (not awaited) runs a shell `rm -f` on the user's computer as the chat's agent user via `runOnComputer` with the file's decoded last path segment passed on stdin.
- **Dependencies:** `@repo/shared/{computer,files,r2,rate-limit,schema}`.
- **Details:** the `REMOVE` script is `read -r p; case "$p" in /*) ;; *) p="$HOME/Uploads/$p";; esac; rm -f -- "$p"`. Redundant regex `^[\w-]{36}$` re-checks chat ids already validated by `z.uuid()` (upload) and parsed from the key (delete).

#### `apps/backend/src/me.ts`
- **Contains:** the `me` router (`/api/me`): memory and Composio "Connected apps" catalog. Also the shared Composio client helpers used by `mcp.ts` and `routines.ts`.
- **Exports:** `composio()` (lazy singleton `new Composio()` so the app loads without `COMPOSIO_API_KEY`), `appSession(userId)` (`composio().create(userId,{sandbox:{enable:false}})`), `connectedSlugs(userId, fresh=false)`, `forget(userId)` (deletes the cache row `connected:<userId>`), `me` (router).
- **Internals:** `app_cache` helpers `cached`/`store`; `allToolkits(userId, isConnected?)` pages through all Composio toolkits (50 per page); `catalogFor(userId)` (serves the `catalog` cache row; refreshes inline if missing, in background if older than 1 day; a single in-flight `refreshing` promise server-wide); `refreshCatalog` excludes slug `composio` and `custom_*` toolkits; `CUSTOM = /^custom_/i`; `othersCustom(userId, slug)` hides custom MCP toolkits not added by the caller (uses `listMcp`). `CONNECTED_MS` = 10 min backstop for connection cache.
- **Endpoints:** `GET /memory` -> `{content, max}` (`readMemory`); `PUT /memory` body `{content: string max 8000}` -> `{content}` (`replaceMemory` cleans to one fact per line); `GET /apps/all?q&cursor&refresh=1&status=all|connected` (in-memory 60/min; refresh limited to 5/min then falls back to cache; returns `{connected, apps(page of 20), cursor}`); `GET /apps/:slug` (in-memory 30/min; from catalog, else a Composio session restricted to that toolkit); `POST /apps/:slug/connect` body `{returnTo: ^/dashboard(/[\w-]*)*$}` (DB limit 10/min under `apps-change:<user>`; returns Composio `redirectUrl`, callback = `webUrl + returnTo`); `DELETE /apps/:slug` (same limit; finds the connected account id in the caller's own connected toolkits then deletes it).
- **Dependencies:** `@composio/core`, `@repo/shared/{mcp,memory,rate-limit,schema}`.

#### `apps/backend/src/mcp.ts`
- **Contains:** the `mcp` router (`/api/me/mcp`) for the user's custom MCP servers, hosted by Composio as Custom MCP toolkits (K4 stores no keys).
- **Endpoints:**
  - `GET /`: lists the user's `user_mcp` rows as `{name, host, auth, connected}`; `connected` is true for `auth==="none"` or if the slug is in the user's Composio connections (`connectedSlugs`, errors swallowed to an empty set).
  - `POST /`: body `{name: MCP_NAME regex, url <=500, auth: none|key|oauth, header? [A-Za-z0-9-]{1,64}, returnTo}`. Limit 10/hour (`mcp-add:<user>`); extra check that `header` is a plausible header name (`^[A-Za-z][A-Za-z-]{0,39}$`) so users do not paste keys; `mcpUrlError(url)`; checks duplicates by name, count (max 20 per user) and exact url; `ensureToolkit` (Composio REST); insert row `onConflictDoNothing`; if auth != none returns a Composio connect link (`connectLink`). Returns `{server, connectUrl, reused}` (`reused` true if Composio's existing toolkit has a different auth than asked).
  - `POST /:name/connect`: new connect link (limit shared key `apps-change:<user>` 10/min).
  - `DELETE /:name`: deletes the row; if other users still use the slug (`slugInUse`) removes only this user's Composio connected accounts for the toolkit; else `deleteToolkit(slug)` (errors swallowed); `forget(userId)`.
- **Details:** `returnTo` regex duplicates the one in `me.ts`. `view()` casts `r.auth` with `as`.

#### `apps/backend/src/providers.ts`
- **Contains:** the `providers` router (`/api/me/providers`): bring-your-own model-provider credentials. Secrets in, never out.
- **Endpoints:** `GET /` (rows `provider,hint,config` for the caller; returns the static `catalog`, the caller's own `custom-<name>` providers and the "custom" form entry, each with `fields` from `fieldsOf`, `saved: {hint, config}|null`; plus `models` = picker rows for providers the user has saved); `PUT /:id` body `{values: record(string(<=40) -> string(<=20000)), <=12 keys}`; `DELETE /:id`.
- **`PUT` logic:** provider must exist and not be the bare `custom` template (404); limit 20/hour (`provider-save:<user>`); `checkCredentials` validates fields and splits into `secret`/`config`/`hint`; custom endpoints require `custom-${config.name} === id`; cap of 60 providers per user (replacing an existing one is always allowed; count via `count()` + `bool_or`); `encryptKey(userId, id, JSON.stringify(secret))` (AES-256-GCM, shared); upsert with `createdAt` reset on update. Returns `{ok, hint, config}`.
- **Details:** a middleware sets `Cache-Control: no-store` on all responses of this router. `MAX_PER_USER = 60`.

#### `apps/backend/src/routines.ts`
- **Contains:** the `routines` router (`/api/routines`): "plug-in module" for scheduled agent runs. Tables/logic come from `@repo/shared/routines`.
- **Validation schemas:** `timing {startAt (YYYY-MM-DDTHH:mm via regex only), repeat enum(once|daily|weekdays|weekly|monthly), timezone (<=64, valid Intl zone)}`; `fields {name 1..60 trimmed, instructions 1..4000 trimmed, ...timing}`.
- **Endpoints:**
  - `GET /`: sidebar list `{id,name,enabled,needs}` where `needs` = count of pending approvals via a correlated raw subquery.
  - `POST /`: max `MAX_ROUTINES` (10) per user (count then insert, non-atomic); computes `nextRunAt` with `nextRun`.
  - `GET /:id`: routine (userId stripped), run stats (grouped counts), last 50 runs, pending non-expired approvals (7-day TTL) with `kind` = `app` if `action` exists else `chat`.
  - `PATCH /:id`: partial of `fields` + `enabled`; reads, merges, recomputes `nextRunAt` (null when disabled). Steps / no-approval list are written only by the agent.
  - `DELETE /:id`: pauses the routine first, loads its runs, ends each run's eve session (POST `/eve/v1/session/<id>/end` with the caller's Authorization header, 10 s timeout) and deletes each run chat's R2 prefix, five at a time; then a transaction deletes `agent_event` rows for the run sessions, the run chats, approvals, runs and the routine. Returns `{ok, chatIds}`.
  - `POST /:id/runs` ("Run test"): limit 10/hour (`routine-test:<user>`); `createRun(db, routine, "test")` (creates chat + run rows in one SQL statement) returns `{runId, chatId, prompt}` with 201.
  - `PATCH /runs/:id` body `{sessionId}`: sets the run's session id only if still null, and copies it to the chat's `eveSessionId`.
  - `POST /approvals/:id` body `{decision: approve|cancel}`: atomically claims a pending, unexpired, user-owned draft with one UPDATE (status approved/cancelled); then flips the run from `needs_you` to `ok` if no pending approvals remain; for `cancel` or drafts without an `action` returns `{status, chatId}`; for app drafts executes `composio().tools.execute(action.tool, {userId, arguments, dangerouslySkipVersionCheck:true})`, stores status `done`/`failed` and a result truncated to 2000 chars, returns 200 or 502.
- **Dependencies:** `@repo/shared/{files,r2,rate-limit,routines,schema}`, `./me` (`composio`), `./auth`, `./db`.
- **Details:** scheduled runs are created by the agent's dispatcher (not in this folder); the backend only handles tests, edits and approvals. `eveUrl` is redefined here (duplicate of `chats.ts`).

#### `apps/backend/src/skills.ts`
- **Contains:** the `skills` router (`/api/me/skills`) for user-uploaded Agent Skills.
- **Endpoints:** `GET /` (name + description trimmed to 160 chars); `POST /` (multipart `files` + matching `paths`, or a single `.zip`); `DELETE /:name` (name regex `SKILL_NAME`).
- **`POST` flow:** limit 20/hour (`skills-upload:<user>`); parse form; require 1..50 files, equal counts of files and string paths; read all bytes; single `.zip` goes through `unzipSkill` (fflate streaming, size/entry counting), else files directly; `checkSkill` (names, depth, extensions, magic bytes, UTF-8, `SKILL.md` frontmatter `name`/`description`) returning 422 `{problems}`; enforce 200 skills/user for new names; upload every file to R2 under `u/<user>/s/<name>/` in parallel (`putFile`); on failure deletes the prefix if the skill is new and returns 502; deletes stale files no longer in the upload; upserts the `user_skill` row; if an old row had a different prefix, deletes the old prefix. Returns `{name, description(trimmed)}`.
- **Details:** an in-code "shortcut" comment admits a failed re-upload can leave a half-new folder.

#### `apps/backend/src/terminal.ts`
- **Contains:** the `terminal` router: WebSocket at `GET /api/terminal` giving a **root** shell on the user's own E2B computer (xterm.js in the browser).
- **Flow:** Origin must pass `allowedOrigin(origin ?? "")` else 403. `upgradeWebSocket` handler: the first message must be JSON `{token (1..8192), cols 10..500, rows 5..200}`; `open()` verifies the bearer token via `userFromBearer`, applies `overLimit(db,"terminal:<id>",10,60_000)`, calls `userDesktop`, and `sbx.pty.create({user:"root", cwd:"/root", timeoutMs: 1 hour, onData -> ws.send})`. Subsequent messages are keystrokes: text or `TextDecoder`-decoded binary re-encoded and sent via `sbx.pty.sendInput`; at most once per minute it refreshes the sandbox's idle timeout (`sbx.setTimeout(IDLE_MS)`). `onClose` kills the PTY; PTY exit closes the socket. Auth/limit failure closes with 1008 "Unauthorized".
- **Details:** the token travels in the first message, not in the URL (to keep it out of logs). `pty.wait()` rejection is swallowed because `kill()` is SIGKILL.

#### `apps/backend/src/transcribe.ts`
- **Contains:** the `transcribe` router (`POST /api/transcribe`) for the prompt-bar microphone.
- **Flow:** `requireUser`; `bodyLimit(1 MB)` with 413 JSON error; in-memory limits `stt:<user>` 1 per 2 s and a global `stt:all` 60 per minute (429); content type must be `audio/webm|ogg|mp4` (415); empty body returns `{text:""}`; estimates seconds as `ceil(bytes/4000)`; daily quota `overLimit(db,"stt-day:<user>",30*60,DAY_MS,seconds)` (30 min/day, shared via Neon); `fetch https://openrouter.ai/api/v1/audio/transcriptions` with model `openai/whisper-large-v3-turbo`, base64 audio, 60 s timeout; non-OK upstream becomes 502 (upstream body logged); returns `{text}` trimmed.
- **Exports:** `transcribe`, `MAX_AUDIO_BYTES` (1 MiB; only used inside the file).
- **Details:** `OPENROUTER_API_KEY` is read per request without a presence check.

### B.3 Script

#### `apps/backend/scripts/reseal-provider-keys.ts`
- **Contains:** one-off maintenance script (`bun run providers:reseal`).
- **Does:** reads every `user_provider_key` row, `decryptKey(userId, provider, sealed)` (tries `PROVIDER_KEY_SECRET`, then `PROVIDER_KEY_SECRET_PREVIOUS`), re-encrypts with the current secret and updates that row by `(userId, provider)`; rows opened by neither key are counted and logged (`can't open <provider> for user <id>`) and left untouched; prints `<n> resealed, <m> failed`, closes the pool, exits 1 when any failed. Documented as safe to run twice.
- **Dependencies:** `@repo/shared/providers`, `@repo/shared/schema`, `../src/db`.
- **Details:** each row is updated independently with an unconditional `UPDATE` (no compare-and-set on `sealed`); no dry-run.

### B.4 Tests

#### `apps/backend/test/app.test.ts`
- **Contains:** 7 DB-free tests via `bun:test`. Sets `DATABASE_URL` (from `TEST_DATABASE_URL` or a dummy `postgres://u:p@localhost/db`) before dynamically importing `../src/index`; calls `server.fetch(new Request(...))`.
- **Covers:** unknown path JSON 404; unauthenticated `/api/chats` 401 JSON; memory GET/PUT 401; an oversized body (65 KB) refused with 413 before auth; request-id and `x-content-type-options: nosniff` headers; CORS allows `http://localhost:3000` and denies `https://evil.example`; computer routes 401 and old `/api/computer/anything/vnc.html` is 404; file link/upload 401; provider routes 401 (the PUT in this test sends `{apiKey}` rather than the real `{values:{apiKey}}` shape; harmless since auth fails first).
- **Does not cover:** any authorized behavior, rate limits, validation shaping middleware, terminal, transcribe, routines, skills, mcp, apps.

#### `apps/backend/test/routes.test.ts`
- **Contains:** integration tests against real Postgres; whole suite `describe.skipIf(!TEST_DATABASE_URL)`. Top level (always runs on import): generates an EdDSA key pair, starts `Bun.serve({port:0})` serving a JWKS, defines `tokenFor(sub)` with `jose.SignJWT` (issuer = audience = local origin). Inside the suite: sets `DATABASE_URL`, `NEON_AUTH_JWKS_URL`, dynamically imports the app, db, `overLimit`, schema tables; `PROVIDER_KEY_SECRET ??=` a fixed base64 of 32 bytes of `0x01`.
- **Tests:** (1) chat lifecycle: create (title trimmed), list, PATCH eveSessionId, GET, insert `agent_event` rows and check `?after=` filtering and 400 on bad `after`, DELETE then 404; (2) cross-user isolation (404 on another user's chat, non-uuid id 404, empty title 400); (3) provider key stored sealed (`sealed` does not contain the key; response body never contains it; `hint` `…1234`; models appear for the owner only; delete 404 for other user); (4) memory cleaned and capped (`max+1` gives 400); (5) `overLimit` counting per key, and the `by` amount / `by:0` read semantics.
- **Cleanup:** `afterAll` deletes rows for the random test users (chat, memory, provider keys, rate-limit keys containing the user id), ends the pool, stops the JWKS server.
- **Notes:** the `keys` server is created at module top level even when the suite is skipped; `keys.stop()` is only in the `afterAll` inside the skipped `describe` (potential minor leak in a skipped run). Agent events/files/skills/mcp/routines are not tested.

### B.5 Migrations (SQL)

All migrations are Drizzle Kit format with `--> statement-breakpoint` separators. Names `0000`-`0016`; some are auto-named (`next_supernaut`), some hand-named.

- **`drizzle/0000_next_supernaut.sql`:** creates `agent_event` (PK `session_id,line,index`; columns `user_id`, `type`, `data jsonb`, `created_at`), `agent_memory` (`key` PK, `content`, `version`, `updated_at`), `chat` (id PK, user_id, title, `eve_session_id` unique, timestamps), `rate_limit` (id PK, key unique, count int, last_request bigint), `user_desktop` (user_id PK, sandbox_id, created_at); indexes `agent_event_userId_idx`, `chat_userId_idx`.
- **`drizzle/0001_memory_by_user.sql`:** hand-written; `DELETE FROM agent_memory` (comment: old rows cannot be mapped to users; "dev test data only"), drops `key` and `version`, sets `content` default `''`, adds `user_id text PRIMARY KEY NOT NULL`. Destructive.
- **`drizzle/0002_drop_user_desktop.sql`:** `DROP TABLE "user_desktop" CASCADE;`.
- **`drizzle/0003_agent_event_scope.sql`:** adds `agent_event.scope jsonb` (nullable).
- **`drizzle/0004_same_wildside.sql`:** `CREATE TABLE IF NOT EXISTS "file"` (id, user_id, key, name, type, created_at); `DROP INDEX IF EXISTS "file_userId_idx"`; drops `rate_limit_key_unique`, drops index `agent_event_userId_idx`, drops `rate_limit.id`, makes `rate_limit.key` the PK. Mixed concerns (looks hand-edited).
- **`drizzle/0005_massive_supernaut.sql`:** creates `user_computer` (user_id PK, sandbox_id, created_at).
- **`drizzle/0006_wandering_moira_mactaggert.sql`:** `ALTER TABLE user_computer ADD COLUMN stream_password text NOT NULL` (no default; works only on an empty table).
- **`drizzle/0007_lying_giant_girl.sql`:** `DROP TABLE "file" CASCADE;`.
- **`drizzle/0008_tense_shinobi_shaw.sql`:** adds nullable `user_computer.stream_key text`.
- **`drizzle/0009_gigantic_silvermane.sql`:** creates `app_cache` (key PK, data jsonb, updated_at).
- **`drizzle/0010_user_skill.sql`:** creates `user_skill` (PK `user_id,name`; description, prefix, files jsonb, created_at).
- **`drizzle/0011_user_mcp.sql`:** creates the first `user_mcp` (PK `user_id,name`; url, description, logo, header, key, created_at) (the `key` column held secrets in this first design).
- **`drizzle/0012_user_mcp_composio.sql`:** hand-written; `DELETE FROM user_mcp` ("servers added before Composio hosted them can't be moved"), drops `description, logo, header, key, oauth` (IF EXISTS), `DROP TABLE IF EXISTS mcp_oauth_client`. Destructive.
- **`drizzle/0013_user_mcp_slug.sql`:** adds `slug text NOT NULL` and `auth text NOT NULL` (no defaults; safe only because 0012 emptied the table) and index `user_mcp_slug_idx`.
- **`drizzle/0014_user_provider_key.sql`:** creates `user_provider_key` (PK `user_id,provider`; sealed, hint, created_at).
- **`drizzle/0015_user_provider_key_config.sql`:** adds `config jsonb DEFAULT '{}'::jsonb NOT NULL`.
- **`drizzle/0016_user_routines.sql`:** creates `user_routine`, `user_routine_approval`, `user_routine_run` (unique `chat_id`, unique `session_id`) and indexes `user_routine_user_idx`, `user_routine_due_idx(next_run_at)`, `user_routine_approval_user_idx(user_id,status)`, `user_routine_run_routine_idx(routine_id,started_at)`. No foreign keys anywhere in the whole migration history.

### B.6 Drizzle meta

#### `drizzle/meta/_journal.json`
- 17 entries `idx 0..16`, `version "7"`, `breakpoints: true`, tags equal to the SQL file names. `when` timestamps are strictly increasing (1794751641367 to 1795800561021). Dialect postgresql.

#### Snapshots (`drizzle/meta/NNNN_snapshot.json`)
Each is a Drizzle Kit v7 snapshot (`id`, `prevId`, `tables`, empty `enums/schemas/sequences/roles/policies/views`). The chain `prevId -> id` is consistent across all 17 (read and compared). Per snapshot:
- **`0000_snapshot.json`** (id `55d933f3...`, prev all zeros): tables agent_event, agent_memory(key,content,version,updated_at), chat, rate_limit(id,key unique), user_desktop; indexes `agent_event_userId_idx`, `chat_userId_idx`.
- **`0001_snapshot.json`** (id `972f1ca9...`): agent_memory becomes `user_id` PK, `content` default `''`.
- **`0002_snapshot.json`** (id `ef4ad4d3...`): `user_desktop` removed.
- **`0003_snapshot.json`** (id `2e800285...`): `agent_event.scope jsonb` added.
- **`0004_snapshot.json`** (id `97d0a162...`): adds `file` table; removes `agent_event_userId_idx`; `rate_limit` now has `key` PK only.
- **`0005_snapshot.json`** (id `6a022226...`): adds `user_computer(user_id, sandbox_id, created_at)`; `file` still present.
- **`0006_snapshot.json`** (id `6469663a...`): `user_computer.stream_password` added.
- **`0007_snapshot.json`** (id `8f6c9459...`): `file` removed.
- **`0008_snapshot.json`** (id `454b0fd9...`): `user_computer.stream_key` nullable added.
- **`0009_snapshot.json`** (id `66f9d56e...`): `app_cache` added.
- **`0010_snapshot.json`** (id `e22c4ad4...`): `user_skill` added.
- **`0011_snapshot.json`** (id `bd321dae...`): first `user_mcp` (with description, logo, header, key).
- **`0012_snapshot.json`** (id `a994fbcb...`): `user_mcp` reduced to user_id, name, url, created_at.
- **`0013_snapshot.json`** (id `8d6eb10a...`): `user_mcp` gains `slug`, `auth` and `user_mcp_slug_idx`.
- **`0014_snapshot.json`** (id `91351f90...`): `user_provider_key` added.
- **`0015_snapshot.json`** (id `09ec6075...`): `user_provider_key.config` added.
- **`0016_snapshot.json`** (id `acf8ad0e...`, prev `09ec6075...`): adds `user_routine`, `user_routine_approval`, `user_routine_run` with the indexes and unique constraints from the SQL. This file uses 2-space indentation while snapshots 0000-0015 use tabs (the others appear reformatted by the repo formatter; this one is not).
- Final modelled schema (0016): agent_event, agent_memory, app_cache, chat, rate_limit, user_computer, user_mcp, user_provider_key, user_skill, user_routine, user_routine_approval, user_routine_run. This matches `packages/shared/src/schema.ts` + `routines.ts` as read. Zero foreign keys, zero enums, no RLS.

---

## C. Technical Architecture

**Modules and internal dependencies.**
```
index.ts -> auth.ts (allowedOrigin) + {chats, computer, files, mcp, me, providers, routines, skills, terminal, transcribe}
each router -> auth.ts (requireUser, Env, webUrl) + db/index.ts (db)
mcp.ts, routines.ts -> me.ts (composio, connectedSlugs, forget)
terminal.ts -> auth.ts (allowedOrigin) + db; authenticates itself
scripts/reseal-provider-keys.ts -> db/index.ts
all -> @repo/shared/*   (schema, auth, rate-limit, r2, files, computer, agent-users, mcp, providers, routines, skills, memory)
```
**External packages (backend deps):** hono (+ `hono/*` middleware, `hono/bun`), `@hono/zod-validator`, zod 4, drizzle-orm (neon-serverless driver), `@neondatabase/serverless`, `@composio/core`. Via `@repo/shared`: `@aws-sdk/client-s3` + presigner (R2), `e2b` and `@e2b/desktop`, `fflate`, `jose`, `mathjs` (unused by backend), `node:crypto`.

**Request/data flow.** Browser -> (CORS/headers/limits) -> `requireUser` (JWT verify against cached JWKS, then rate-limit counter) -> route handler -> Drizzle query on Neon (WebSocket Pool, interactive transactions) and/or a third party -> JSON. Large payloads bypass the server: R2 uploads/downloads use presigned URLs; the E2B desktop stream is a direct browser-to-sandbox websockify connection authorized by a short HS256 token signed here; the terminal is a WebSocket relay between browser and E2B PTY.

**API communication.** REST/JSON under `/api/*`, one WebSocket (`/api/terminal`). Typed client contract is Hono RPC (`AppType` exported; routers are built with method chaining). Outbound calls: eve agent `POST /eve/v1/session/:id/end` (user's bearer forwarded), Composio SDK and Composio REST v3.1 (`x-api-key`), OpenRouter audio transcription, R2 (S3), E2B SDK.

**State management.** Stateless HTTP; durable state in Postgres. In-process state: `windows` Map (in-memory rate limits, cap 10,000 keys), Composio client singleton, `refreshing` catalog promise, `warm` desktop map (shared code, max 50), `swept` map, JWKS cache. These are per instance (limits become `max x instances`).

**DB interactions.** Drizzle ORM (`select/insert/update/delete`, `onConflictDoUpdate/DoNothing`, `returning`, raw `sql` fragments for `not exists`, correlated count, recursive CTE, `bool_or`, an UPDATE with `not exists`), `db.transaction` for multi-row deletes (chat delete, routine delete). Tables are keyed by `user_id` text (the Neon Auth id), no foreign keys; every query filters by the caller's id. Rate limiting writes to `rate_limit`. `app_cache` caches Composio catalog and per-user connections.

**Auth/authz.** Authentication: Neon Auth EdDSA JWT, verified locally with `jose` against `NEON_AUTH_JWKS_URL` (issuer = audience = JWKS origin, requires `exp` and `sub`). Authorization: ownership by `userId` filters in all queries; R2 keys by owner prefix (`ownsKey`); the computer is per user; routine approvals claim by `(id, userId, status=pending, not expired)`. CSRF is not applicable (bearer header, no cookies). CORS limited to `WEB_URL` (plus localhost in non-production). Secrets: provider credentials encrypted AES-256-GCM with user+provider as AAD (shared module), rotation script included.

**Design patterns.** Chained Hono routers for RPC type inference; plug-in module style for routines; ownership helper `mine(userId, x)` per table; lazy dynamic imports for heavy SDKs; cache-aside in `app_cache`; claim-by-single-UPDATE for idempotent approval; best-effort side-effects (R2/eve cleanup failures logged, never block user data deletion); fixed-window rate limiting in both Postgres and memory.

---

## D. Features and Functionality

| Feature | What/how | Files | Status / limitations |
|---|---|---|---|
| Auth + per-user rate limiting | JWT verify, 240 reads/min in-memory, 60 writes/min in Neon | `auth.ts` (+shared) | Implemented. Fixed windows; read limit is per instance; unauthenticated traffic unlimited |
| Chats + event replay | CRUD, `after` cursor replay of saved agent events as eve `initialEvents`, cascade delete incl. helper sessions, R2 files, Linux users | `chats.ts` | Implemented. No pagination; chats unlimited per user; run chats can be deleted here (F-6) |
| Memory | Read/replace one 8,000-char note | `me.ts` | Implemented. Last write wins vs agent writes (agent unknown) |
| Connected apps (Composio) | Cached catalog (~1,900 apps per a code comment), connect/disconnect, status | `me.ts` | Implemented. Single-page disconnect lookup (F-14); full catalog read from DB per request |
| Custom MCP servers | Add/list/connect/delete via Composio custom toolkits | `mcp.ts` (+shared `mcp.ts`) | Implemented. URL validation weaker than provider URL validation (F-5); shared toolkits on free plan |
| Model providers (BYOK) | Catalog + custom endpoints, validation, encryption at rest, picker rows | `providers.ts` (+shared) | Implemented. Decryption only in agent (unknown) |
| Files (R2) | Presigned upload/download/list/delete, plus delete on computer | `files.ts` | Implemented; upload path likely broken by presign TTL (F-1) |
| Skills | Multipart/zip upload with validation, R2 storage, list/delete | `skills.ts` | Implemented. Non-atomic re-upload (acknowledged) |
| Computer panel | Start/resume E2B desktop, live-view URL, status, pause | `computer.ts` | Implemented. Heavy GET; password in URL |
| Terminal | Root PTY over WebSocket | `terminal.ts` | Implemented. No resize, no concurrent-session cap |
| Voice transcription | OpenRouter Whisper, 4 stacked limits | `transcribe.ts` | Implemented. Shared global bucket (F-16) |
| Routines + approvals | CRUD, run tests, drafts approve/cancel, Composio action execution | `routines.ts` | Implemented in backend; scheduled dispatch is in the agent (unknown, not read). Preview/action binding risk (F-4) |
| Provider key reseal | Rotation script | `scripts/reseal-provider-keys.ts` | Implemented; manual |
| DB migrations | 17 Drizzle migrations | `drizzle/` | Implemented; two destructive hand-edited migrations; `tablesFilter` gap (F-12) |
| Tests | 2 files | `test/` | Partial: DB-free smoke + DB-gated core routes only |

Unused-in-backend (but exported by shared, presumably for the agent; unknown): `pickedMcp`, `hiddenCustom`, `toolkitTools`, `getText`, `headFile`, `findSkills`, `listSkills`, `getSkill`, `runOfSession`, `runById`, `needsUser`, `slugsIn`, `parseRef`, `resolveModel`, `fillUrl`. Backend-local unused exports: `isDev` (only used in `auth.ts`), `MAX_AUDIO_BYTES` (only used in `transcribe.ts`).

---

## E. Technical Stack

| Item | Value (source) |
|---|---|
| Language | TypeScript 7.0.2 (`apps/backend/package.json`, root `package.json`); ES modules |
| Runtime | Bun (code uses `hono/bun`, `bun:test`, `Bun.serve`); root `devEngines.packageManager` bun 1.4.4; root `engines.node` 26.x (conflicting signal; production runtime/start command unknown) |
| Web framework | Hono 4.13.18 (exact pin), `@hono/zod-validator ^0.9.1`, zod ^4.6.7 |
| Database | Neon Postgres via `@neondatabase/serverless ^1.2.1` (WebSocket Pool), `drizzle-orm ^0.45.4`, `drizzle-kit ^0.31.11` |
| Integrations | `@composio/core ^0.31.0`; via shared: `@aws-sdk/client-s3 ^3.1171.0` + `@aws-sdk/s3-request-presigner 3.1171.0` (R2), `e2b ^2.64.0`, `@e2b/desktop ^2.5.0`, `fflate 0.8.3`, `jose ^6.2.17`, `mathjs 15.3.0` |
| Test | `bun test`, `jose` for test tokens |
| Format/lint | Biome 2.6.7 at the repo root (`biome check .`); no backend-local lint/typecheck script |
| Monorepo | Bun workspaces + Turborepo ^2.11.11 |
| Types | `@types/bun ^1.3.1` |
| Config/env (names only, from code) | `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_JWKS_URL`, `WEB_URL`, `EVE_URL`, `NODE_ENV`, `PORT`, `PROVIDER_KEY_SECRET`, `PROVIDER_KEY_SECRET_PREVIOUS`, `R2_ACCOUNT_ID/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY/R2_BUCKET`, `OPENROUTER_API_KEY`, `COMPOSIO_API_KEY`, `TEST_DATABASE_URL`; E2B key is read implicitly by the E2B SDK (name unknown) |
| Installed-version check | I did not read lockfiles/installed package versions except that `@smithy/signature-v4` 5.7.5 is installed (used for F-1); versions above are the declared ranges |

---

## F. Code Quality Review

Severity legend: Critical = exploitable now with serious impact; High = likely functional break or significant security gap; Medium = real weakness with limited blast radius or needing a condition; Low = hygiene. "Potential risk" = inferred from code, not demonstrated.

### Strengths worth keeping (context)
Ownership checks on every route; zod validation on all JSON/query/params; JSON-only errors without stack traces; body limits before auth; presigned uploads bound to exact size and type (`signableHeaders`); the providers API never returns secrets (a test proves it); approvals claimed atomically; cleanup failures never block user data deletion.

### F-1 (High; from source reading, not executed): download presign TTL exceeds SigV4's 7-day maximum, probably breaking `POST /api/files/upload`
- **File/location:** `apps/backend/src/files.ts` `POST /upload` (`presignDownload(key, name, SESSION_SECONDS)`, `SESSION_SECONDS = 7*24*60*60`) combined with `packages/shared/src/r2.ts` `presignDownload`, which passes `expiresIn: expiresIn * 2` to `getSignedUrl` (= 1,209,600 s).
- **Problem:** the installed `@smithy/signature-v4` 5.7.5 (`node_modules/.bun/@smithy+signature-v4@5.7.5/node_modules/@smithy/signature-v4/dist-cjs/index.js`, lines 176 and 442-443) defines `MAX_PRESIGNED_TTL = 60*60*24*7` and rejects larger `expiresIn` ("presigned URLs must have an expiration date less than one week in the future"). The `Promise.all` in the upload handler would then reject; there is no catch, so the global `onError` returns 500. The 5-minute default (x2 = 10 min) used by `GET /api/files` is fine. I did not run it and did not trace whether the presigner forwards `expiresIn` unchanged to the signer, so treat as "very likely" rather than proven.
- **Why it matters:** if confirmed, every chat file upload fails.
- **Recommendation:** sign with `min(expiresIn * 2, 604800)`; add a test of `POST /api/files/upload` with a fake or test R2 config.

### F-2 (Medium, potential risk): `GET /api/me/computer` is expensive but only covered by the generic 240 reads/min limit
- **File/location:** `computer.ts` `GET /`; limit in `auth.ts` `requireUser`.
- **Problem:** each call runs `userDesktop` (connect/resume plus several `commands.run` checks in `ensureStream`/`ensureXfce`), optionally `agentDisplay` (more commands, up to 90 s) and `sbx.getInfo`. A GET with side effects (starts and bills a computer) is treated as a cheap per-instance in-memory read.
- **Why:** an authenticated user or a buggy polling client can create sustained E2B load and cost. `files /list` and the apps routes have tighter explicit limits; this one does not.
- **Recommendation:** dedicated limit (for example 10/min via `overLimit`); consider making "start" a POST; keep `/status` for polling.

### F-3 (Medium, potential risk): terminal has no cap on concurrent root shells and no handshake timeout
- **File/location:** `terminal.ts` `open` / `upgradeWebSocket`.
- **Problem:** limit is 10 opens/min/user and each shell may live 1 h (`MAX_MS`), so one user can accumulate hundreds of PTYs; a socket that never sends the hello message stays open indefinitely (no timer). Rate-limit and auth failures both close with `1008 "Unauthorized"`. Binary frames go through `TextDecoder` (lossy for non-UTF-8 bytes). No resize message exists after the hello (all later messages are keystrokes). `onData: ws.send` may throw if the socket closed (how the E2B SDK handles a throwing callback: unknown).
- **Why:** resource exhaustion/cost and UX bugs.
- **Recommendation:** per-user live-PTY cap, 10 s hello timeout, a control-message protocol for resize, separate close codes for limit versus unauthorized, guard `ws.send`.
- **Accepted by design (per comments):** a root shell in the user's own sandbox.

### F-4 (Medium, potential risk): approval "preview" shown to the user is not bound to the action that executes
- **File/location:** `routines.ts` `POST /approvals/:id`; table `user_routine_approval` (`packages/shared/src/routines.ts`).
- **Problem:** `title/summary/preview` (what the user reads) and `action {tool, arguments}` (what Approve runs through `composio().tools.execute`, with `dangerouslySkipVersionCheck: true`) are separate columns written by the agent. The backend does not check that the tool matches the preview, nor re-check it against `needsUser` or an allow-list. A prompt-injected agent could show a benign preview with a different action; the user's click is the only control. Also, if the process dies after the claim UPDATE (status `approved`) and before the Composio call, the row stays `approved` forever (neither executed nor `failed`).
- **Why:** the approval inbox is the safety net for irreversible actions (send, delete, merge).
- **Recommendation:** render the preview server-side from `action` (or show the structured arguments), validate `action.tool` against the user's connected toolkits, pin a toolkit version instead of skipping the check, and add recovery for stuck `approved` rows.

### F-5 (Medium, potential risk): URL validation for MCP servers and custom provider endpoints is incomplete and inconsistent
- **File/location:** `packages/shared/src/mcp.ts` `mcpUrlError` (used in `mcp.ts` POST); `packages/shared/src/providers.ts` `baseUrlError` (used via `checkCredentials` in `providers.ts` PUT).
- **Problem (by reading the regexes; not executed):** `mcpUrlError` blocks only hostnames equal to `localhost`, all-digits-and-dots names and bracketed IPv6; it allows `foo.internal`, `*.local`, dotless names and a trailing-dot `localhost.`. `baseUrlError` blocks IP literals, `localhost`, `*.localhost/.local/.internal/.lan/.home/.corp` and dotless hosts, but `localhost.` also seems to pass (it contains a dot and does not end in a blocked suffix). Neither validates DNS results or guards rebinding, so a public name pointing to a private IP passes. The two validators are separate implementations.
- **Why:** MCP URLs are fetched by Composio (third-party infrastructure). Provider `baseURL`s are called by the agent (code not read; unknown whether it adds egress controls), so SSRF toward internal services or cloud metadata is plausible.
- **Recommendation:** one shared validator; strip a trailing dot; deny private/link-local/loopback after DNS resolution at call time and pin the resolved IP; restrict ports.

### F-6 (Medium): deleting a routine-run chat through `DELETE /api/chats/:id` leaves dangling routine rows
- **File/location:** `chats.ts` DELETE; routine tables have no foreign keys.
- **Problem:** `GET /api/chats` hides run chats, but `GET/PATCH/DELETE /api/chats/:id` work on them. The delete transaction removes only `agent_event` rows and the `chat` row, not `user_routine_run` (`chat_id` unique, no FK) or `user_routine_approval.chat_id`. The routine page then lists a run and approvals pointing at a missing chat.
- **Recommendation:** return 409 when a run row exists, or delete run/approval rows in the same transaction; add FKs with cascade where practical.

### F-7 (Low/Medium): routine delete does not clean helper (child) sessions or agent Linux users
- **File/location:** `routines.ts` DELETE versus `chats.ts` DELETE.
- **Problem:** chats use `sessionTree` and `removeChatUsers`; routines delete only the `agent_event` rows of each run's own `sessionId`. Child-session events stay orphaned (agent Linux users are removed later by the hourly sweep once chats are gone).
- **Recommendation:** factor "delete a chat and everything it made" into one function used by both routes.

### F-8 (Low/Medium): configuration is validated lazily, not at startup
- **File/location:** `db/index.ts` validates only `DATABASE_URL`; everything else reads `process.env` on first use: `transcribe.ts` (`Bearer ${process.env.OPENROUTER_API_KEY}` can become `Bearer undefined`), shared `mcp.ts` (`x-api-key: ""`), shared `r2.ts`, shared `providers.ts`, shared `auth.ts` (a missing `NEON_AUTH_JWKS_URL` makes every request 401, because `userFromBearer` swallows the throw).
- **Why:** misconfiguration shows up as confusing 401/502/500 at runtime instead of a boot failure.
- **Recommendation:** validate required env once at startup (`@neon/env` is a root dependency; its use here: unknown).

### F-9 (Low/Medium): VNC password and stream key are plaintext in the DB; password is in the live-view URL
- **File/location:** `packages/shared/src/schema.ts` `userComputer.streamPassword/streamKey`; `computer.ts` GET (URL `password` param).
- **Problem:** unlike provider keys (AES-GCM), these are stored in plaintext; the password is a long-lived per-computer secret placed in a URL (browser history, referrers, screenshots). The 15-minute token helps but the password is not rotated.
- **Recommendation:** encrypt at rest with the existing helper; rotate per session or avoid putting the password in the query string.

### F-10 (Low, potential risk): `DELETE /api/files` passes a decoded, user-chosen key segment to `rm` on the computer
- **File/location:** `files.ts` `REMOVE` script and `last(key)`.
- **Problem:** `ownsKey` only checks a raw string prefix and rejects literal `..` and `//`. A caller can send any key under their own prefix without uploading (for example a last segment containing encoded `..` or an encoded absolute path). `last()` decodes it and `rm -f -- "$p"` runs as the chat's agent user, relative paths joined to `$HOME/Uploads/`. Impact is limited to the caller's own sandbox and the agent user's permissions (the script comment accepts that), but it lets a user delete files the agent created.
- **Recommendation:** validate the decoded name (reject `..`, separators) and only delete keys the backend issued.

### F-11 (Low): unbounded growth of counter and cache tables
- **File/location:** shared `rate-limit.ts` (one `rate_limit` row per key, never purged), `me.ts` (`connected:<userId>` rows), `agent_event` (kept until the chat is deleted).
- **Recommendation:** periodic purge of expired counters, TTL or cleanup for per-user cache rows, an events retention policy.

### F-12 (Medium/Low): schema-management gaps
- **File/location:** `drizzle.config.ts`; migrations `0001`, `0004`, `0006`, `0012`, `0013`.
- **Problem:** (a) `tablesFilter` lacks `user_computer`, so `drizzle-kit push` (whose scope that list documents) ignores the table, although snapshots and migrations include it. A DB provisioned only with `push` would lack it. (b) `0001` and `0012` run unconditional `DELETE FROM` ("dev data only" in comments); `0006` and `0013` add `NOT NULL` columns without defaults, which only works on empty tables. (c) `drizzle.config.ts` requires `DATABASE_URL_UNPOOLED` even for `generate`. (d) No foreign keys anywhere (see F-6). (e) `0016_snapshot.json` formatting differs from earlier snapshots.
- **Recommendation:** add `user_computer` to `tablesFilter`, standardize on `migrate` (drop `db:push`), guard against replaying destructive migrations on production, make the env check lazy for `generate`.

### F-13 (Medium): thin test coverage
- **File/location:** `test/`.
- **Problem:** only unauthenticated smoke tests plus DB-gated tests for chats, providers, memory and `overLimit`. No tests for files (would have caught F-1), skills endpoint, mcp, routines (approval claim, delete cascade), me/apps, transcribe, terminal, authorized computer paths, or the 400-shaping middleware. `routes.test.ts` skips silently without `TEST_DATABASE_URL`, so a CI run may execute only the 7 smoke tests (CI configuration: unknown).
- **Recommendation:** router tests with fakes for R2/Composio/E2B; run the DB-gated suite against a throwaway Neon branch in CI.

### F-14 (Low/Medium, potential risk): disconnecting an app inspects only one page of connected toolkits
- **File/location:** `me.ts` `DELETE /apps/:slug` (`session.toolkits({ isConnected: true })` with no `limit`/`cursor`).
- **Problem:** `allToolkits` in the same file documents a 50-per-page cap and loops on `cursor`; the delete path does not. If the default page is smaller than the user's connected count, the target may not be found (404). Default page size: unknown.
- **Recommendation:** reuse `allToolkits(userId, true)`.

### F-15 (Low): the whole app catalog is read from Postgres on every apps request
- **File/location:** `me.ts` `catalogFor` / `cached("catalog")`.
- **Problem:** one JSONB row with every app (about 1,900 per a code comment) is fetched and filtered per request, in a codebase that elsewhere minimizes Neon egress.
- **Recommendation:** keep the parsed catalog in process memory with the same 1-day TTL.

### F-16 (Low/Medium): global transcription bucket can be exhausted by few users; junk counts too
- **File/location:** `transcribe.ts`.
- **Problem:** `overLimitInMemory("stt:all", 60, 60_000)` runs before the content-type check; two users at their per-user rate (30/min each) fill it, and malformed requests consume it. The daily quota is charged before the upstream call and not refunded on failure. Seconds are estimated at 4 KB/s (acknowledged "shortcut").
- **Recommendation:** check format first, refund quota on upstream failure, treat the global bucket as a soft budget.

### F-17 (Low): `startAt` is validated by regex only
- **File/location:** `routines.ts` (`validStart` from shared `routines.ts`, `START = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/`).
- **Problem:** `2026-99-99T99:99` passes; `Date.UTC` rolls the values over, silently scheduling another time. `nextRun` scans at most 400 days.
- **Recommendation:** validate ranges and that the wall time exists in the zone.

### F-18 (Low): schema comment contradicts implementation
- **File/location:** shared `schema.ts` comment on `userSkill` ("a fresh folder per upload, so a failed re-upload keeps the old one") versus `skills.ts` (same `skillPrefix(userId, name)` on every upload, overwrite in place; its own "shortcut" comment admits half-new folders).
- **Recommendation:** fix the comment or implement the staging folder.

### F-19 (Low): duplication
- `returnTo` regex duplicated in `mcp.ts` and `me.ts`; `eveUrl` and the "end session" fetch duplicated in `chats.ts` and `routines.ts`; `mine()` helper redefined per router; `^[\w-]{36}$` re-check after `z.uuid()` in `files.ts`; two header-name regexes in `mcp.ts`; two URL validators (F-5).
- **Recommendation:** small shared helpers (`endSession`, `RETURN_TO`).

### F-20 (Low): type safety and tooling
- `tsconfig.json` has only `strict`; no `include`, `noEmit`, `noUncheckedIndexedAccess`; no typecheck or lint script in `package.json`. Casts: `me.ts` `cached()`, `mcp.ts` `view()` (`r.auth as ...`), `transcribe.ts` (`res.json() as {text?}`), `terminal.ts` (`e.data as ArrayBuffer`); raw SQL typed with unchecked `sql<number>` / `sql<"app"|"chat">`. The 400-shaping middleware in `index.ts` relies on zod 4's JSON-string `message` (falls back to empty `fields`).
- **Recommendation:** add `tsc --noEmit` to the Turbo pipeline; parse upstream JSON with zod.

### F-21 (Low/Medium): missing pagination and quotas on some collections
- `GET /api/chats` returns every chat; `GET /api/chats/:id` returns all events after the cursor with no limit; `files /list` lists all objects under a prefix; chats per user and total stored bytes per user are unbounded (routines 10, skills 200, MCP 20, providers 60 are capped). Per-file cap is 100 MB but there is no per-user storage quota.
- **Recommendation:** page chat lists, cap events per response, add storage accounting.

### F-22 (Low): `PATCH /api/chats/:id` can overwrite or collide on `eveSessionId`
- Not set-once (routine runs require `session_id IS NULL`): changing it orphans the previous session's events/users. `eve_session_id` is UNIQUE, so a value already used by another chat raises an unhandled DB error (500, not 409); a squatter who knows another session id could block its owner from saving it (id entropy: unknown).
- **Recommendation:** conditional update, map unique violations to 409.

### F-23 (Low): development origins are allowed unless `NODE_ENV=production`
- `auth.ts` `isDev = NODE_ENV !== "production"`: if production forgets `NODE_ENV`, `http://localhost:*` origins pass CORS and the terminal Origin check. Tokens are still required (potential risk only).
- **Recommendation:** `isDev = NODE_ENV === "development"`.

### F-24 (Low): reseal script lost-update window
- `reseal-provider-keys.ts` uses an unconditional `UPDATE`; a user saving a new key between its `select` and `update` would be overwritten. Rare, manual script.
- **Recommendation:** compare-and-set on the old `sealed` value.

### F-25 (Low): count-then-insert limits are not atomic
- `routines.ts` POST (10), `skills.ts` (200), `providers.ts` (60), `mcp.ts` (20) read the count and then insert; concurrent requests can exceed the cap slightly.
- **Recommendation:** accept, or enforce with a transaction or advisory lock.

### F-26 (Low): operations and observability
- No graceful shutdown (`pool.end()`) or DB-backed readiness route (`GET /` returns `ok`); logging is `console.*` only; Hono `logger()` prints request URLs, so query strings such as `?key=<R2 key>` and `?session=` appear in logs.
- **Recommendation:** structured logging with redaction, readiness endpoint, SIGTERM handler.

### F-27 (Low): minor behavior notes
- `providers.ts` upsert resets `createdAt` on replacement. `routines.ts` stores up to 2,000 chars of a Composio tool result in plaintext (`result`). `files.ts` allows `image/svg+xml` and, with `inline=1`, serves it inline from the R2 host (not the app origin). `.gitignore` carries Yarn/Vercel leftovers. A second `requireUser` pass could occur for unmatched sub-paths under `/api/me/*` because routers are mounted sequentially (potential, low).

---

## G. Overall Assessment

**Done well.** Clear module-per-feature structure with intent-explaining comments; consistent zod validation and ownership pattern; careful secret handling (AES-GCM bound to user and provider, rotation procedure and script, `no-store`, no secret echo, tested); deliberate cost controls (cursor-based event replay, presigned direct-to-R2 traffic, stacked limits on transcription, cached Composio catalog); defensive upload handling (zip-bomb counting, magic bytes, path rules, size limits); idempotent approval claim; best-effort cleanup that never traps user data; typed RPC contract exported to the web app.

**Needs improvement.** Verify and fix the upload presign TTL (F-1) first. Approval integrity (F-4), URL/SSRF validation (F-5) and cascade-delete consistency (F-6, F-7) are the main design gaps. Tests (F-13) are too thin to catch regressions in the integration-heavy routes. Startup configuration validation (F-8) and operational hardening (F-26) are absent.

**Technical debt.** Duplicated helpers (F-19); two destructive hand-edited migrations and the push/migrate duality (F-12); no foreign keys; unbounded growth of `rate_limit`, `app_cache`, `agent_event` (F-11); comment/code drift (F-18).

**Architectural weaknesses.** (1) Logic spanning DB, R2, eve, E2B and Composio is written inline in handlers with best-effort compensation only, so orphans are possible. (2) Rate limits mix per-instance memory and shared DB counters, so effective limits scale with instance count. (3) Integrity depends on app code (no FKs; free-text `status` columns). (4) Routine test runs trust the browser to start sessions and report session ids (checked by uniqueness and user filters only). (5) Heavy third-party calls sit in request/response paths (computer start; Composio catalog refresh of about 15 s per a code comment).

**Scalability.** Stateless HTTP and Neon pooling scale horizontally, but per-instance in-memory limits and caches, one DB write per authenticated write request, unpaged lists, and WebSocket PTYs held in a Bun process limit it. The production deployment target and run command are unknown (no `start` script).

**Prioritized action items.**
1. Confirm and fix F-1 (cap presign TTL at 7 days); add a files-router test.
2. Bind approval preview to the executable action server-side; recover stuck `approved` rows (F-4).
3. Unify and harden URL validation (trailing dot, DNS/IP checks at call time) (F-5).
4. Make chat and routine deletion one shared, consistent routine; guard run chats (F-6, F-7).
5. Dedicated limits and concurrency caps for `GET /api/me/computer` and the terminal (F-2, F-3).
6. Validate env at startup; make `isDev` safe by default (F-8, F-23).
7. Fix migration tooling gaps (`tablesFilter`, push versus migrate) (F-12).
8. Expand tests to every router with fakes; run the DB-gated suite in CI (F-13).
9. Pagination, storage quotas, table purges (F-21, F-11).
10. Hygiene: dedupe helpers, typecheck script, validate upstream JSON, fix schema comment (F-19, F-20, F-18).

---

## Coverage (tracked files read in full)

Checked against `git ls-files apps/backend` (55 files). All 55 were read completely; none unread; no binary files among them (all text).

- [x] apps/backend/.gitignore
- [x] apps/backend/drizzle.config.ts
- [x] apps/backend/package.json
- [x] apps/backend/tsconfig.json
- [x] apps/backend/scripts/reseal-provider-keys.ts
- [x] apps/backend/src/auth.ts
- [x] apps/backend/src/chats.ts
- [x] apps/backend/src/computer.ts
- [x] apps/backend/src/db/index.ts
- [x] apps/backend/src/files.ts
- [x] apps/backend/src/index.ts
- [x] apps/backend/src/mcp.ts
- [x] apps/backend/src/me.ts
- [x] apps/backend/src/providers.ts
- [x] apps/backend/src/routines.ts
- [x] apps/backend/src/skills.ts
- [x] apps/backend/src/terminal.ts
- [x] apps/backend/src/transcribe.ts
- [x] apps/backend/test/app.test.ts
- [x] apps/backend/test/routes.test.ts
- [x] apps/backend/drizzle/0000_next_supernaut.sql
- [x] apps/backend/drizzle/0001_memory_by_user.sql
- [x] apps/backend/drizzle/0002_drop_user_desktop.sql
- [x] apps/backend/drizzle/0003_agent_event_scope.sql
- [x] apps/backend/drizzle/0004_same_wildside.sql
- [x] apps/backend/drizzle/0005_massive_supernaut.sql
- [x] apps/backend/drizzle/0006_wandering_moira_mactaggert.sql
- [x] apps/backend/drizzle/0007_lying_giant_girl.sql
- [x] apps/backend/drizzle/0008_tense_shinobi_shaw.sql
- [x] apps/backend/drizzle/0009_gigantic_silvermane.sql
- [x] apps/backend/drizzle/0010_user_skill.sql
- [x] apps/backend/drizzle/0011_user_mcp.sql
- [x] apps/backend/drizzle/0012_user_mcp_composio.sql
- [x] apps/backend/drizzle/0013_user_mcp_slug.sql
- [x] apps/backend/drizzle/0014_user_provider_key.sql
- [x] apps/backend/drizzle/0015_user_provider_key_config.sql
- [x] apps/backend/drizzle/0016_user_routines.sql
- [x] apps/backend/drizzle/meta/_journal.json
- [x] apps/backend/drizzle/meta/0000_snapshot.json
- [x] apps/backend/drizzle/meta/0001_snapshot.json
- [x] apps/backend/drizzle/meta/0002_snapshot.json
- [x] apps/backend/drizzle/meta/0003_snapshot.json
- [x] apps/backend/drizzle/meta/0004_snapshot.json
- [x] apps/backend/drizzle/meta/0005_snapshot.json
- [x] apps/backend/drizzle/meta/0006_snapshot.json
- [x] apps/backend/drizzle/meta/0007_snapshot.json
- [x] apps/backend/drizzle/meta/0008_snapshot.json
- [x] apps/backend/drizzle/meta/0009_snapshot.json
- [x] apps/backend/drizzle/meta/0010_snapshot.json
- [x] apps/backend/drizzle/meta/0011_snapshot.json
- [x] apps/backend/drizzle/meta/0012_snapshot.json
- [x] apps/backend/drizzle/meta/0013_snapshot.json
- [x] apps/backend/drizzle/meta/0014_snapshot.json
- [x] apps/backend/drizzle/meta/0015_snapshot.json
- [x] apps/backend/drizzle/meta/0016_snapshot.json

Files not read: none among tracked files. Untracked on disk and deliberately not read: `apps/backend/.env` (secrets), `apps/backend/.turbo/turbo-test.log`, `apps/backend/node_modules/`.
