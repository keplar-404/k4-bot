> **Documentation status:** Consolidated from prior feature documentation during documentation reorganization (2026-11-29).
> This file preserves detailed findings; verify against current code before treating behavior as runtime-confirmed.
> For navigation, see [README.md](./README.md).
# 03 - Platform foundation: auth, identity, database, monorepo and deployment

Scope of this document: everything every other feature stands on. Sign-in and token handling, how the backend and the agent decide "who is this", the Postgres schema and its migration history, rate limiting, secret encryption, the Hono backend wiring and its full route table, the monorepo toolchain, the env var inventory, how the three apps run and connect, and the unit test setup.

All statements below come from code read in this session. Where only a doc (README.md, or the former PROJECT.md, which is deleted in the working tree) says something, it is marked "(doc only)". Paths are relative to the repo root the repository root. Line numbers refer to the files as read.

---

## 0. Overview and file inventory

K4 is a Bun/TypeScript Turborepo with three apps and one shared package:

| Workspace | Package name | Role | Runtime |
| --- | --- | --- | --- |
| `apps/web` | `web` | Next.js 16.4.6 UI, Neon Auth proxy and session, proxies `/eve/v1/*` to the agent | Next.js (Node) |
| `apps/backend` | `backend` | Hono 4.13.18 REST API + one WebSocket (terminal), Drizzle on Neon Postgres | Bun |
| `apps/ai-agent` | `ai-agent` | the eve agent (`eve ^1.0.0-rc.18`) | started by eve / Next (dev) |
| `packages/shared` | `@repo/shared` | schema, auth check, rate limit, crypto, domain logic used by both backend and agent | library (TS source, no build) |

Identity model in one sentence: there is **no user table in the app schema**. Users live in Neon Auth's own `neon_auth` schema (Managed Better Auth). The browser gets a short-lived EdDSA JWT; backend and agent verify it locally against Neon's public JWKS; `sub` is the user id, and every app table carries a plain `user_id text` (no foreign key) that every query filters on.

### 0.1 Files covered (this document's area)

Root: `package.json`, `turbo.json`, `biome.json`, `.gitignore`, `.npmrc` (empty file, 0 lines), `.mcp.json`, `codegraph.json`, `skills-lock.json`, `README.md`, `AGENTS.md`, `.vscode/mcp.json`, `bun.lock` (deps overview via the package.json files, lockfile itself not parsed).

Backend (`apps/backend`): `src/index.ts`, `src/auth.ts`, `src/me.ts`, `src/db/index.ts`, `drizzle.config.ts`, `drizzle/0000..0016_*.sql`, `drizzle/meta/_journal.json` (+ 0016 snapshot table list), `scripts/reseal-provider-keys.ts`, `package.json`, `tsconfig.json`, `.gitignore`. Also read in full for the route table: `src/chats.ts`, `computer.ts`, `files.ts`, `mcp.ts`, `providers.ts`, `routines.ts`, `skills.ts`, `terminal.ts`, `transcribe.ts` (their feature logic is documented by other agents; only routes, auth and limits are listed here).

Shared (`packages/shared`): `src/auth.ts`, `src/db.ts`, `src/schema.ts`, `src/routines.ts` (schema half), `src/rate-limit.ts`, `src/memory.ts`, `package.json`, `tsconfig.json`; the crypto section of `src/providers.ts` (lines ~430-470); grep-level look at `computer.ts` (stream key/JWT) and `agent-users.ts` header.

Web (`apps/web`): `src/app/login/page.tsx`, `src/components/login-form.tsx`, `src/app/api/auth/[...path]/route.ts`, `src/proxy.ts`, `src/lib/auth-client.ts`, `src/lib/auth/server.ts`, `src/lib/session.ts`, `src/lib/api.ts`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/global-error.tsx`, `src/app/dashboard/layout.tsx`, `src/components/dashboard-shell.tsx`, `src/components/nav-user.tsx`, `src/components/theme-provider.tsx`, `src/components/settings-dialog.tsx` (lines 1-450: shell, Account, Appearance, Memory), `next.config.ts`, `package.json`, `tsconfig.json`, `.gitignore`; grep-level look at `chat-cache.ts`, `chat-cache-owner.tsx`, `chat.tsx` (token use).

Agent (`apps/ai-agent`): `agent/lib/owner.ts`, `agent/lib/db.ts`, `agent/channels/eve.ts` (207 lines, but only the auth section is documented here), `package.json`, `tsconfig.json`; grep-level look at `agent/agent.ts` (auth attributes) and `agent/channels/routines.ts` (route list).

### 0.2 Topology diagram

```
                           Browser (user)
        cookie session (set on web origin)       Bearer JWT (Authorization)
                 |                                       |
                 v                                       v
   +-------------------------------+        +---------------------------+
   | apps/web  (Next.js, :3000)    |        | apps/backend (Hono, :8787)|
   |  /api/auth/*  -> Neon Auth    |        |  /api/*  (JSON REST)      |
   |  proxy.ts: redirect to /login |        |  /api/terminal (WebSocket)|
   |  /eve/v1/* (withEve proxy) ---+---+    |  verifies JWT vs JWKS     |
   +---------------+---------------+   |    +------------+--------------+
                   |                   |                 |
                   | server-side       |  forwards       | Drizzle / Neon WebSocket Pool
                   v                   |  Bearer         v
        +----------------------+       |      +------------------------+
        | Neon Auth            |       |      | Neon Postgres          |
        | (NEON_AUTH_BASE_URL) |       |      |  app tables (public)   |
        | Managed Better Auth  |       |      |  neon_auth.* (Neon's)  |
        | JWKS (NEON_AUTH_     |       |      +-----------^------------+
        |   JWKS_URL)          |       |                  |
        +----------------------+       v                  | Drizzle / neon-http (one-shot)
                              +----------------------------+--+
                              | apps/ai-agent (eve agent)     |
                              |  channels/eve.ts: verify JWT, |
                              |  session-owner check, 60 POST |
                              |  per min per user             |
                              +-------------------------------+
   Backend -> agent: POST {EVE_URL||WEB_URL}/eve/v1/session/:id/end (chat/routine delete), forwarding the user's own Authorization header
   Others: Cloudflare R2 (files), E2B (computers), Composio (apps/MCP), OpenRouter (STT, models), Firecrawl (agent)
```

### 0.3 Overview of auth flow (sequence)

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Web /api/auth (Next, @neon/auth)
    participant N as Neon Auth (Managed Better Auth)
    participant API as Backend (Hono)
    participant A as Agent (eve channel)
    B->>W: signIn.email / signUp.email / signIn.social(google)
    W->>N: proxied (baseUrl=NEON_AUTH_BASE_URL)
    N-->>W: session; cookie set on the WEB origin (cookie secret NEON_AUTH_COOKIE_SECRET)
    B->>W: authClient.token() -> GET /api/auth/token
    W->>N: exchange session cookie for JWT
    N-->>B: short-lived EdDSA JWT (iss = aud = auth host origin)
    B->>API: any /api/* call, Authorization: Bearer JWT
    API->>API: userFromBearer(): jwtVerify vs remote JWKS, requireUser rate limit
    B->>W: /eve/v1/* (Bearer JWT) -> proxied by withEve
    W->>A: forwarded
    A->>A: userFromBearer(), assertSessionOwner(), overLimit agent:<id> (POST only)
```

---

## 1. Feature: Sign-in / sign-up / sign-out (Neon Auth, web side)

### 1 Name and purpose
Account creation and login for the web app using Neon Auth (Managed Better Auth): email+password, plus Google OAuth. Owns the session cookie. Does not run its own auth server.

### 2 How it works internally
- `apps/web/src/lib/auth/server.ts`: `createNeonAuth({ baseUrl: NEON_AUTH_BASE_URL, cookies: { secret: NEON_AUTH_COOKIE_SECRET } })` (both cast `as string`, so an unset value is not checked at load time). Exports `auth`.
- `apps/web/src/app/api/auth/[...path]/route.ts`: `export const { GET, POST, PUT, PATCH, DELETE } = auth.handler();` This makes the Next app proxy every `/api/auth/*` call to Neon so the session cookie is set on the web origin regardless of the backend's domain (comment in `server.ts`).
- `apps/web/src/lib/auth-client.ts`: `authClient = createAuthClient()` from `@neon/auth/next` (talks to the app's own `/api/auth` proxy).
- Sign-in/up and social sign-in are done in the browser through `authClient`.

### 3 User flow
1. Visit `/` (`app/page.tsx`): shows a "Login" button, or "Dashboard" if `getSession()` returns a user. `/` is a public route.
2. Go to `/login`; `LoginForm` toggles between login and sign-up (state `signUp`).
3. Login: `authClient.signIn.email({ email, password })`. Sign-up: `authClient.signUp.email({ name, email, password })` (name field only shown in sign-up; password `minLength={8}` in the HTML only).
4. Or "Continue with Google": `authClient.signIn.social({ provider: "google", callbackURL: \`${window.location.origin}/dashboard/chat\` })`.
5. On success `router.push("/dashboard/chat")`.
6. Sign-out: `NavUser.logOut()` -> `clearChatCache()` (wipes the IndexedDB copy of chats) -> `authClient.signOut()` -> `forgetToken()` -> `router.push("/login")` + `router.refresh()`. Also reachable from Settings > Account > Log out.

### 4 Frontend components
- `app/login/page.tsx` (card layout, renders `LoginForm`).
- `components/login-form.tsx` (client component; uses shadcn `Card`, `Field`, `Input`, `Button`).
- `components/nav-user.tsx` (user menu, logout).
- `app/page.tsx` (landing with `AuthButton` inside `Suspense`).

### 5 Backend APIs
None in `apps/backend`. All sign-in HTTP goes to `/api/auth/*` in Next (`route.ts`), which proxies to Neon. The backend never sees passwords or cookies.

### 6 Database
No app tables. Users, sessions and accounts live in Neon's `neon_auth` schema (referenced in comments of `packages/shared/src/schema.ts` header and `README.md`). The app schema has no FK to it ("that schema belongs to Neon").

### 7 External services
Neon Auth (Managed Better Auth) at `NEON_AUTH_BASE_URL`; Google OAuth through Neon (former PROJECT.md note, doc only, file now deleted: "Neon's shared Google credentials: development only"). Email verification/password reset: not implemented in app code; the former PROJECT.md section 3 said there is no email provider.

### 8 Connections
Produces the session that `getSession()` (server components) and `getToken()` (browser API calls) consume; see features 2 and 3. Logout also clears the chat cache (`lib/chat-cache.ts`).

### 9 Libraries
`@neon/auth ^0.8.2` (web), `@neon/env ^2.1.3` (root dependency; no code import of it was found in the files read), Next 16.4.6, React 19.3.0.

### 10 Security
- Cookie secret `NEON_AUTH_COOKIE_SECRET` signs/encrypts the session cookie (Neon Auth SDK behavior; library internals not read).
- `proxy.ts` blocks signed-out visitors from non-public routes (see feature 2).
- The login form handles HTTP 429 from Neon Auth: "Too many attempts. Please wait a minute and try again." The comment there says "see backend auth.ts", which is **stale**: `apps/backend/src/auth.ts` has no Better Auth code. The limit is Neon's (the former PROJECT.md section 2, now deleted, said: "Sign-in limits and emails are Neon's").
- No client-side validation beyond HTML `required`, `type=email`, `minLength=8`. Password policy is Neon's.

### 11 Errors / edge cases / limits
- Error display: `error.message ?? "Something went wrong"` in a `role="alert"` paragraph.
- Terms/Privacy text in the form is static, no links.
- `NEON_AUTH_*` unset: `createNeonAuth` receives `undefined` (cast); behavior then depends on the SDK (not verified).
- Google callback URL is built from `window.location.origin`, so it works for any origin that Neon Auth trusts (trusted-origins config is in Neon, not in the repo).

### 12 Background jobs
None.

---

## 2. Feature: Route protection and server session (`proxy.ts`, `getSession`)

### 1 Name and purpose
Redirect signed-out visitors to `/login`; give server components the current user.

### 2 How it works
- `apps/web/src/proxy.ts` (Next 16 "proxy", formerly middleware): `export default auth.middleware({ loginUrl: "/login", publicRoutes: ["/", "/login", "/eve"] })`. Matcher: `/((?!_next/static|_next/image|favicon.ico).*)` (everything but static assets). `/api/auth` is public by default (comment). `/eve` is public here because the agent itself requires a bearer token (a redirect would break API clients).
- `apps/web/src/lib/session.ts`: `getSession()` = `auth.getSession()` -> `{ user }` or `null`. Comment: runtime-only (reads cookies), call inside `<Suspense>`.
- `app/dashboard/layout.tsx` (async server component): `getSession()`; if a session exists renders `<ChatCacheOwner userId>` and `<AppSidebar user>`; always renders `<SidebarInset><DashboardShell>`. No `Suspense` on purpose (comment cites Next.js #94750).
- `next.config.ts` redirect: `/dashboard` -> `/dashboard/chat` (non-permanent).

### 3 Flow
Visitor opens `/dashboard/chat` with no cookie -> proxy redirects to `/login`. After login, `router.push("/dashboard/chat")`. Dashboard layout reads the session and passes `user` ({ name, email, image }) to the sidebar and `NavUser`.

### 4 Frontend
`app/dashboard/layout.tsx`, `app/page.tsx`, `components/app-sidebar.tsx` (receives `user`, renders `<NavUser user>`), `components/chat/chat-cache-owner.tsx` (calls `claimChatCache(userId)`).

### 5 Backend
None.

### 6 DB
None.

### 7 External
Neon Auth session lookup (`auth.getSession()`).

### 8 Connections
`ChatCacheOwner` -> `lib/chat-cache.ts`: the IndexedDB database `k4-chats` stores chats plus an `__owner` record; when a different user id claims the cache it is wiped, and it is cleared at sign-out. This is the client-side data-isolation piece of identity.

### 9 Libraries
`@neon/auth/next/server` (`createNeonAuth`, `middleware`, `getSession`, `handler`).

### 10 Security
Page-level gate only. It does not authorize API data: the backend and agent do their own token checks. `/eve` being public in `proxy.ts` is deliberate (agent verifies the bearer token).

### 11 Edge cases
- If the session cookie exists but Neon refuses the token request, `getToken()` redirects to `/login` (see feature 3).
- The dashboard layout renders the shell even if `session` is null (sidebar omitted); relies on the proxy having redirected already.
- `apps/web/AGENTS.md` describes the web app's purpose and directories (it no longer carries a Next.js breaking-changes warning).

### 12 Background
None.

---

## 3. Feature: API token handling (browser) and bearer-token verification (server)

### 1 Name and purpose
Turn the cookie session into a bearer token that the backend and agent can verify without cookies; verify it identically in both.

### 2 How it works internally
**Browser side** (`apps/web/src/lib/auth-client.ts`):
- `getToken()`: returns a cached JWT while `exp - 60s > now`; otherwise calls `authClient.token()` (-> `/api/auth/token` via the proxy) and caches `{ token, exp }` where `exp` is decoded from the JWT payload with `atob` (unreadable token: exp 0, so not cached). Concurrent callers share one in-flight `refreshing` promise.
- If the refresh fails (no token): cache cleared and, unless already on `/login`, `window.location.assign("/login")`; returns `undefined`.
- `forgetToken()` drops the cache (sign-out, or backend refusal).
- `apps/web/src/lib/api.ts`: `api = hc<AppType>(API_URL, { fetch })` (Hono RPC client; types imported from `backend/app`, i.e. `apps/backend/src/index.ts` `AppType`). The custom fetch sets `authorization: Bearer <token or "">` on every request, and on a 401 calls `forgetToken()` and retries exactly once with a fresh token. `API_URL = NEXT_PUBLIC_API_URL ?? "http://localhost:8787"`. Also exports `CHATS_CHANGED` / `notifyChatsChanged()` (window event for the sidebar list).
- Other direct token users: `chat.tsx` (`auth: { bearer: async () => (await getToken()) ?? "" }` for eve), `features/routines/start-run.ts` (same), `features/routines/data.ts`, `chat/voice.ts` (raw `fetch` to `/api/transcribe`), `right-panel.tsx` (sends the token in the first terminal WebSocket message), `settings-dialog.tsx` skills upload (raw multipart `fetch`).

**Server side** (`packages/shared/src/auth.ts`, `userFromBearer(header, options?)`):
- Header must match `/^Bearer (.+)$/i`; otherwise `null`.
- Keys: `createRemoteJWKSet(new URL(NEON_AUTH_JWKS_URL))`, created lazily and memoized in module variable `remote` ("caches keys, re-fetches on a new key id"). Throws if `NEON_AUTH_JWKS_URL` is unset, but the throw is inside the `try`, so it surfaces as "null user" (401) rather than a crash.
- `jwtVerify(token, key, { algorithms: ["EdDSA"], issuer, audience: issuer, requiredClaims: ["exp","sub"] })` where `issuer = new URL(NEON_AUTH_JWKS_URL).origin` (Neon sets issuer = audience = auth host origin).
- Returns `{ id: payload.sub, email: String(payload.email ?? "") }` (`AppUser`), else `null`. Any error -> `null`.
- `options.key` / `options.issuer` exist for tests only.

### 3 Flow
Any call: component -> `api.api.<route>.$get()` -> custom fetch adds bearer -> backend `requireUser` -> 200 or 401. 401 triggers one retry with a fresh token.

### 4 Frontend
`lib/auth-client.ts`, `lib/api.ts`, plus every component that calls `api.*`.

### 5 Backend
`apps/backend/src/auth.ts` `requireUser` (feature 4) calls `userFromBearer`. Agent: `channels/eve.ts` `appSession` (feature 6). Terminal WebSocket calls it directly with `Bearer ${token}` built from the first message (`terminal.ts` `open()`).

### 6 DB
None (stateless verification; no token or session table).

### 7 External
Neon's JWKS endpoint `NEON_AUTH_JWKS_URL` (HTTP fetch by `jose`, cached).

### 8 Connections
Every protected feature. The same function is used by backend and agent so both agree on identity.

### 9 Libraries
`jose ^6.2.17` (in `packages/shared` deps; also backend devDependency).

### 10 Security
- EdDSA only; issuer/audience pinned to the auth host; expiry and subject required (`requiredClaims: ["exp","sub"]`, so a token without `exp` is rejected).
- No token revocation list: a token stays valid until `exp` (short-lived, lifetime not visible in repo code; Neon sets it).
- The email claim is not verified for ownership; it is informational only (`AppUser.email`). Nothing in the read code uses `email` for authorization.
- Token travels in `Authorization` header; for WebSocket it is in the first message, not the URL (comment in `terminal.ts`: keeps it out of logs).

### 11 Errors / edge cases
- A non-string `sub` -> null.
- Missing JWKS env -> every request 401 (swallowed). Wrong env on one of backend/agent causes silent 401s on that service only.
- `getToken()` returning `undefined` makes the header `Bearer ` (empty) -> 401 -> forget -> retry -> still 401 returned to the caller.
- `atob` expiry decode assumes a standard 3-part JWT.

### 12 Background
None. (JWKS refresh is on-demand inside `jose`.)

---

## 4. Feature: Backend request pipeline, CORS and error handling (`apps/backend/src/index.ts`, `auth.ts`)

### 1 Name and purpose
The Hono app wiring: request ids, logging, security headers, compression, validation-error scrubbing, body limits, CORS, route mounting, JSON error responses, and the per-request `requireUser` middleware.

### 2 How it works internally
`apps/backend/src/index.ts` builds one chained `Hono` instance (chained so the RPC client infers a single `AppType`). Middleware order:
1. `requestId()` (sets `X-Request-Id`; `c.get("requestId")` is logged on errors).
2. `logger()`.
3. `secureHeaders()` (hono defaults, including `x-content-type-options: nosniff`).
4. `compress()` (gzip JSON/text over 1 KB; skips event streams etc.).
5. Custom 400 scrubber: after `next()`, if status is 400 and the body is `{ success: false, error: { name: "ZodError" } }` (zValidator default), it parses the issue list from `error.message` (a JSON string in zod 4) and replaces the body with `{ error: "Invalid request.", fields: [...unique paths] }`. Leaks no regexes/limits.
6. Body limits: `/api/transcribe` skips this layer (own 1 MB limit); `POST /api/me/skills` gets 11 MB (`skillUpload`); everything else 64 KB (`small`). Oversize -> 413 (this layer runs before each router's `requireUser`, so the 413 comes before auth).
7. `cors({ origin: (o) => (allowedOrigin(o) ? o : null), maxAge: 7200 })` on `"*"`.
8. Routes mounted (order matters only for prefixes): `/api/chats`, `/api/me/computer`, `/api/files`, `/api/me/skills`, `/api/me/mcp`, `/api/me/providers`, `/api/routines`, `/api/me`, `/api/terminal`, `/api/transcribe`. The specific `/api/me/*` sub-routers are mounted before the generic `/api/me` router.
9. `GET /` -> `"ok"` (unauthenticated health text).
10. `notFound` -> `{ error: "Not found" }` 404. `onError`: `HTTPException` -> its own response; anything else is logged with the request id and returns `{ error: "Internal Server Error" }` 500 (never a stack trace).

Server export: `{ port: Number(PORT ?? 8787), fetch: app.fetch, websocket }` (`websocket` from `hono/bun`, required for `/api/terminal`). `export type AppType = typeof app`; `apps/backend/package.json` exports `"./app": "./src/index.ts"` so the web app imports types as `backend/app` (workspace dependency `backend: workspace:*` in web).

`apps/backend/src/auth.ts`:
- `webUrl = WEB_URL ?? "http://localhost:3000"`; `isDev = NODE_ENV !== "production"` (note: *unset* NODE_ENV counts as dev).
- `allowedOrigin(o)`: `o === webUrl` OR (`isDev` and `o` matches `^http://(localhost|127\.0\.0\.1)(:\d+)?$`). Used by CORS and by the terminal socket origin check.
- `type Env = { Variables: { user: AppUser } }`.
- `requireUser` (hono `createMiddleware<Env>`): `userFromBearer(authorization)`; null -> `401 { error: "Unauthorized" }`. Then rate limit: for GET/HEAD `overLimitInMemory("api:<id>", 240, 60_000)`; for other methods `await overLimit(db, "api-write:<id>", 60, 60_000)`. Over -> `429 { error: "Too many requests" }`. Sets `c.set("user", user)`.

### 3 User flow
Transparent to users. A browser from an allowed origin sends preflight (cached 2 h), then the call; blocked origins get no `Access-Control-Allow-Origin`.

### 4 Frontend
`lib/api.ts` (RPC client) is the consumer of `AppType`.

### 5 Backend
Files above. `requireUser` is applied with `.use(requireUser)` at the top of every router except `terminal` (which authenticates in-band) and `/` and the 404.

### 6 DB
`requireUser` writes to `rate_limit` for non-GET requests (see feature 8).

### 7 External
None directly.

### 8 Connections
All backend features run under this pipeline. The backend calls the agent over HTTP in `chats.ts` and `routines.ts` deletes (`EVE_URL ?? WEB_URL`).

### 9 Libraries
`hono 4.13.18` (pinned exact), `@hono/zod-validator ^0.9.1`, `zod ^4.6.7`, middleware from `hono/*`.

### 10 Security
- CORS allowlist by exact match; no wildcard credentials.
- 64 KB default cap blocks big bodies pre-auth (body limit runs before `requireUser`, since `requireUser` is inside each router).
- Per-user, not per-IP, throttling: unauthenticated requests are not rate limited (they cost a JWT verify only).
- Validation failures reveal only field names.
- Uniform JSON errors.
- Not implemented in code read: CSRF protection (not needed for bearer auth), IP-based limits, auth on `GET /`.

### 11 Errors / edge cases
- `isDev` true when `NODE_ENV` is not `production`: in a deployment that forgets to set `NODE_ENV=production`, any localhost origin passes CORS and the terminal origin check. (Observed from code; deploy config not in repo.)
- The 400 scrubber only rewrites ZodError bodies; custom 400s (e.g. MCP header error) pass through.
- Transcribe route has its own `bodyLimit`; `app.use` skip depends on the exact string `c.req.path === "/api/transcribe"`.
- In-memory read limits are per process; with N instances the effective limit is N x 240/min (stated in `rate-limit.ts`).

### 12 Background
None. Cache refresh in `me.ts` is fire-and-forget (see feature 10).

---

## 5. Feature: Database access layer, Drizzle config and migrations

### 1 Name and purpose
One Neon Postgres database for all app data, accessed from the backend (WebSocket pool) and the agent (HTTP one-shot driver) through the same Drizzle schema, with migrations managed by drizzle-kit.

### 2 How it works internally
- `apps/backend/src/db/index.ts`: requires `DATABASE_URL` at import (throws otherwise). `pool = new Pool({ connectionString, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 5_000 })` from `@neondatabase/serverless` (uses Bun's global WebSocket; comment cites the Neon guide). `pool.on("error")` logs rather than crashes (Neon suspends idle compute after 5 min). `db = drizzle(pool, { schema })` (`drizzle-orm/neon-serverless`), where `schema = @repo/shared/schema` only. Note: the routines tables are in `routines.ts` and are used with explicit table objects, so they are not in `db.query.*` but work with `db.select().from(routine)`.
- `apps/ai-agent/agent/lib/db.ts`: `db()` lazily builds `drizzle(neon(DATABASE_URL), { schema })` (`drizzle-orm/neon-http`, no pool); throws if `DATABASE_URL` missing. Also `appUserId(auth)` -> `auth.principalId` only when `auth.authenticator === "neon-auth"`, else `null` (TUI, OIDC).
- `packages/shared/src/db.ts`: `type Db = PgDatabase<PgQueryResultHKT, typeof schema>`, the common type so shared queries accept either driver.
- `apps/backend/drizzle.config.ts`: requires `DATABASE_URL_UNPOOLED` ("migrations use the direct (unpooled) connection"); `schema: [shared/src/schema.ts, shared/src/routines.ts]`; `out: "./drizzle"`; dialect postgresql; `tablesFilter` lists 11 tables: `rate_limit, chat, agent_event, agent_memory, app_cache, user_skill, user_mcp, user_provider_key, user_routine, user_routine_run, user_routine_approval`. **`user_computer` is not in `tablesFilter`** even though it is in `schema.ts` and in migration 0005; effect on `db:push` is not verified (comment says push "only touches these tables, never anything else", so it likely skips `user_computer`; `generate` works from snapshots and does include it, confirmed in `meta/0016_snapshot.json`).
- Scripts (`apps/backend/package.json`): `db:push` (`drizzle-kit push`; the former PROJECT.md said for throwaway DBs, doc only), `db:generate`, `db:migrate`, `dev` (`bun run --hot src/index.ts`), `providers:reseal`, `test` (`bun test`).

### 3 Flow (developer)
`cd apps/backend && bun run db:generate` after editing `schema.ts` / `routines.ts` -> new SQL + snapshot in `apps/backend/drizzle` -> `bun run db:migrate` (root README Getting started / local setup notes). An existing push-made database needs migration 0 marked applied once (former PROJECT.md section 4, doc only, file now deleted).

### 4 Frontend
None.

### 5 Backend
Files above. Migrations are only ever applied by the CLI, never at server start (no migrate call in `index.ts`).

### 6 Database
See the schema reference (section 12) and migration history (section 13).

### 7 External
Neon Postgres (pooled `DATABASE_URL` at runtime; unpooled `DATABASE_URL_UNPOOLED` for drizzle-kit).

### 8 Connections
Backend routes and agent hooks/tools share tables: `chat`/`agent_event` (chat history + agent persist hook), `agent_memory`, `user_provider_key` (backend writes sealed, agent decrypts), `user_routine*` (backend + agent schedule), `rate_limit` (both).

### 9 Libraries
`drizzle-orm ^0.45.4`, `drizzle-kit ^0.31.11` (backend dev dep), `@neondatabase/serverless ^1.2.1` (backend, agent).

### 10 Security
Row-level isolation is by convention: every query filters `userId`. No Postgres RLS, no FKs. Shared-schema comment states "Every row is owned by one user (userId), and every query filters by it."

### 11 Edge cases
- Pool idle 5 s / connect timeout 5 s: first query after Neon scale-to-zero can fail fast instead of hanging.
- `chat.updated_at` uses `$onUpdate(() => new Date())` which is a Drizzle (client-side) hook, not a DB trigger; the SQL column default is `now()` only (see 0000). Any update done through raw SQL does not bump it.
- Raw SQL appears in a few queries (`not exists (select 1 from user_routine_run ...)` in `chats.ts`; routine counts; approval completion in `routines.ts`) that hard-code table names, so renaming tables needs a search.
- The Neon HTTP driver (agent) has no interactive transactions; the backend uses `db.transaction` in chat and routine deletes.

### 12 Background
None.

---

## 6. Feature: Rate limiting

### 1 Name and purpose
Per-user throttling of API and agent calls, and cost caps for paid endpoints.

### 2 How it works
Two primitives in `packages/shared/src/rate-limit.ts`:
- `overLimit(db, key, max, windowMs, by = 1)`: fixed-window counter in table `rate_limit` (`key` PK, `count`, `last_request` bigint ms). One upsert statement: insert `{count: by, lastRequest: now}`; on conflict set `count = case when last_request < now-windowMs then by else count + by end`, `last_request = case when expired then now else last_request end`; returns the new `count`. True when `count > max`. `by: 0` reads without counting. Shared across instances (Neon).
- `overLimitInMemory(key, max, windowMs)`: process-local `Map<key, {count,start}>`; capped at `MAX_KEYS = 10_000` (evicts oldest-inserted when full); fixed window; true when over. Effective limit = max x instances.
- `DAY_MS` constant.

### 3 Flow
Per request: `requireUser` (and individual routes) call these; over limit -> 429 JSON.

### 4 Frontend
Login form maps a 429 from Neon Auth to a message (Neon's own limiter, not this one). Other 429s surface as generic errors/toasts in the features (not traced here).

### 5 Backend: inventory of limit keys found in code

| Key | Limit | Store | Where |
| --- | --- | --- | --- |
| `api:<user>` | 240 / 60 s (GET, HEAD) | memory | `auth.ts` requireUser |
| `api-write:<user>` | 60 / 60 s (other methods) | Neon | `auth.ts` requireUser |
| `agent:<user>` | 60 / 60 s, POST only | Neon | `ai-agent channels/eve.ts` appSession |
| `apps-list:<user>` | 60 / 60 s | memory | `me.ts` GET /apps/all |
| `apps-refresh:<user>` | 5 / 60 s (beyond: serves cache, not an error) | memory | `me.ts` |
| `apps-one:<user>` | 30 / 60 s | memory | `me.ts` GET /apps/:slug |
| `apps-change:<user>` | 10 / 60 s | Neon | `me.ts` connect, delete; `mcp.ts` :name/connect |
| `mcp-add:<user>` | 10 / 1 h | Neon | `mcp.ts` POST / |
| `provider-save:<user>` | 20 / 1 h | Neon | `providers.ts` PUT /:id |
| `skills-upload:<user>` | 20 / 1 h | Neon | `skills.ts` POST / |
| `routine-test:<user>` | 10 / 1 h | Neon | `routines.ts` POST /:id/runs |
| `files-list:<user>` | 20 / 60 s | memory | `files.ts` GET /list |
| `terminal:<user>` | 10 / 60 s | Neon | `terminal.ts` open() |
| `stt:<user>` | 1 / 2 s | memory | `transcribe.ts` |
| `stt:all` | 60 / 60 s (all users) | memory | `transcribe.ts` |
| `stt-day:<user>` | 1800 audio-seconds / day (`by` = est. seconds at 4 KB/s) | Neon | `transcribe.ts` |

### 6 DB
Table `rate_limit` (section 12). Keys are never deleted (rows accumulate).

### 7 External
None.

### 8 Connections
Used by every metered feature, backend and agent.

### 9 Libraries
`drizzle-orm` (`sql`, `onConflictDoUpdate`).

### 10 Security
Keys embed the user id so users never share a counter, except the deliberate global `stt:all`. Unauthenticated traffic is not limited by this code.

### 11 Edge cases
- Fixed windows allow a burst of up to 2x max across a window boundary.
- Non-GET requests each cost a Neon write (`api-write`), by design; reads avoid it.
- `rate_limit.count` is `integer`; the code wraps it in `Number(...)`.
- Serverless deployments weaken the in-memory limits (former PROJECT.md item 17, doc only, file now deleted; also stated in code comments).

### 12 Background
None.

---

## 7. Feature: Encryption / sealing of provider secrets

### 1 Name and purpose
Store each user's model-provider credentials encrypted at rest; only the agent ever decrypts them.

### 2 How it works
In `packages/shared/src/providers.ts` (crypto block, from the `// ---- Secrets at rest` comment):
- `masterKey(name = "PROVIDER_KEY_SECRET")`: `Buffer.from(env[name] ?? "", "base64")`; must be exactly 32 bytes else throws `<name> must be 32 bytes, base64`.
- `aad(userId, provider)` = `Buffer.from(userId + "\n" + provider)`.
- `encryptKey(userId, provider, plain)`: AES-256-GCM, random 12-byte IV (`randomBytes(12)`), AAD bound to user and provider; output string `v1:` + base64(`iv(12) | authTag(16) | ciphertext`).
- `decryptKey(userId, provider, sealed)`: requires `v1:` prefix; tries the current key; on failure, if `PROVIDER_KEY_SECRET_PREVIOUS` is set, retries with it (so rotation works before reseal).
- Backend usage: `providers.ts` PUT `/:id` seals `JSON.stringify(checked.secret)` into `user_provider_key.sealed`; `hint` (last <=4 chars) and `config` stay plain. Responses never include `sealed`.
- Agent usage: `agent/agent.ts` `savedCreds()` reads `sealed`, decrypting per call via `decryptKey` (comment: eve persists memo results with the session, so only sealed values are memoized).
- Rotation script `apps/backend/scripts/reseal-provider-keys.ts` (`bun run providers:reseal` in `apps/backend`): selects all `user_provider_key` rows, `decryptKey` (current, falling back to previous) then `encryptKey` with the current key, updates by (userId, provider). Per-row failures are counted, logged as `can't open <provider> for user <id>` and left unchanged; ends with `N resealed, M failed`, `pool.end()`, exit code 1 if any failed. Safe to run twice.

Other secret handling found (not user-provider keys):
- E2B computer stream: `userComputer.streamPassword` (VNC password, `randomBytes(12)` base64url) and `streamKey` (`randomBytes(32)` base64url) generated in `packages/shared/src/computer.ts` ~lines 199-200; `streamToken()` signs a JWT with `jose` `SignJWT` (payload `{host:"localhost", port}`) using `Buffer.from(streamKey,"base64url")` as the secret; `streamToken()` sets `setExpirationTime("15m")` (the route comment in `apps/backend/src/computer.ts` also says 15 minutes). Stored in plaintext columns; only the backend reads `streamKey`.
- MCP and app credentials are never stored by K4 (Composio holds them, `schema.ts` comments).

### 3 Flow
User saves a key in Settings > Model providers -> PUT -> sealed in DB -> agent turn with that model -> `decryptKey` -> call provider.

### 4 Frontend
Settings > Model providers (documented by another agent). The web never receives secrets.

### 5 Backend
`providers.ts` PUT/GET/DELETE; `reseal-provider-keys.ts`.

### 6 DB
`user_provider_key.sealed` (text), `hint`, `config` (jsonb).

### 7 External
None (local crypto via `node:crypto`).

### 8 Connections
Backend and agent must share the identical `PROVIDER_KEY_SECRET` (code comment in `providers.ts`: "the same in backend and agent").

### 9 Libraries
Node `node:crypto` (`createCipheriv`, `createDecipheriv`, `randomBytes`), Bun runtime.

### 10 Security properties
Authenticated encryption; AAD binds ciphertext to (user, provider) so copying rows between users fails; random IV each time; versioned prefix. Losing the master key makes all keys unreadable (code comment). Master key lives only in env.

### 11 Edge cases
- No KDF: the env value is used directly as the AES key (it must be 32 random bytes).
- Rotation order: deploy with PREVIOUS set, run reseal, then remove PREVIOUS.
- Reseal uses `db`/`pool` from `src/db` (needs `DATABASE_URL`) and the secrets in the shell env.
- `sealed` format other than `v1:` throws "Unknown key format".

### 12 Background
Reseal is a manual one-off script, not scheduled.

---

## 8. Feature: Agent request authentication and session ownership (`apps/ai-agent`)

(Only the auth section of `agent/channels/eve.ts`; chat logic is documented elsewhere.)

### 1 Name and purpose
Make the eve agent HTTP API accept only signed-in users, make a session usable only by the user who started it, and throttle message posts.

### 2 How it works
`apps/ai-agent/agent/channels/eve.ts`:
- `appSession: AuthFn<Request>`: `userFromBearer(request.headers.get("authorization"))`; null -> returns null (eve then treats the request as unauthenticated). The session id is parsed from the path with `/\/session\/([^/?]+)/`.
- Runs in parallel (`Promise.all`): (a) if a session id is present, `assertSessionOwner(() => sessionOwner(sessionId), user.id)`; (b) if method is POST, `overLimit(db(), "agent:<id>", 60, 60_000)`. If limited, throws `ForbiddenError({ code: "rate_limited", message: "Too many messages. Wait a minute and try again." })`.
- On success returns `{ authenticator: "neon-auth", principalId: user.id, principalType: "user", attributes: {} }`. `onMessage` later adds `model, mode, vision, mcp, reasoning, tz` attributes (not documented here).
- `sessionOwner(sessionId)`: in-memory `owners` Map (cap 10,000, oldest-evicted); else first `agent_event` row for that session with non-null `user_id` (the persist hook records the session starter); else `ownerFromStream(sessionId)` which reads the session stream from index 0 until a `delivery.admitted` event and returns `data.principal.id`. A brand-new session returns `null` (allowed).
- `apps/ai-agent/agent/lib/owner.ts` `assertSessionOwner(lookup, userId)`: lookup throws -> `ForbiddenError("Cannot verify who owns this conversation.")` (fail closed); owner non-null and different -> `ForbiddenError("This conversation belongs to another user.")`; null owner or same owner passes.
- Channel config: `auth: [appSession, ...(K4_LOCAL_DEV_AUTH === "1" ? [localDev()] : [])]`. No `vercelOidc()` (self-hosted). `localDev()` is only enabled by `bun run dev:tui` (`apps/ai-agent/package.json`: `K4_LOCAL_DEV_AUTH=1 eve dev`) because eve's `localDev` would trust any caller forwarded through the local Next proxy.
- `appUserId(auth)` in `agent/lib/db.ts` returns the user id only for `authenticator === "neon-auth"`; `agent.ts` uses it before using the user's own provider keys ("Sign in to use your own providers" otherwise).
- `channels/routines.ts` registers only `GET /routines/health` (`{ ok: true }`, no auth in the route definition as read; whether eve applies channel auth to it was not verified).

### 3 Flow
Browser (via `/eve/v1/...` through Next) -> agent verifies JWT -> if path has a session id, checks ownership -> POSTs counted -> request proceeds with `principalId = user id`.

### 4 Frontend
`chat.tsx` and `features/routines/start-run.ts` pass `auth: { bearer: getToken }` to eve's client.

### 5 Backend
`chats.ts` DELETE and `routines.ts` DELETE call `POST {EVE_URL||WEB_URL}/eve/v1/session/:id/end` with the user's own `Authorization` header so the same ownership check applies (comments). Failures are logged and non-blocking (404/409/410 treated as fine).

### 6 DB
Reads `agent_event(session_id, user_id)`; writes `rate_limit` (`agent:<id>`).

### 7 External
eve runtime; Neon JWKS (via shared auth).

### 8 Connections
Persist hook (`agent/hooks/persist.ts`, other agent) writes `agent_event.user_id`, which is the authoritative session owner record. The backend's `GET /api/chats/:id` also filters events by `agent_event.user_id` for the same reason (PATCH lets a user attach any session id to their own chat).

### 9 Libraries
`eve ^1.0.0-rc.18` (`eve/channels/auth`: `AuthFn`, `ForbiddenError`, `localDev`; `eve/channels/eve`), `@neondatabase/serverless`, `drizzle-orm`.

### 10 Security
- Ownership relies on `agent_event` rows, not on `chat` (explained in code: a browser could save another user's session id into `chat`).
- Fail closed on lookup errors.

### 11 Edge cases
- A session that has no events yet and no admitted delivery appears unowned; the first caller can then claim it.
- Reads and stream reconnects are not rate limited (POST only).
- Owner cache is per process.
- Sessions started with `localDev()` have a different authenticator and `appUserId` returns null.

### 12 Background
None here (a separate schedule dispatches routines, documented elsewhere).

---

## 9. Feature: `/api/me` (account-scoped endpoints) and Settings shell/account tabs

### 1 Name and purpose
`/api/me` hosts per-user settings endpoints. What is actually implemented in `apps/backend/src/me.ts`: **memory** (view/edit the agent's note about the user) and **Composio connected apps**. There is **no profile endpoint, no usage/quota endpoint, and no account-deletion endpoint** in the backend. The user's name/email/avatar shown in the UI come from the Neon Auth session (`getSession()`), not from the backend. Sub-routers mounted under the `/api/me/*` prefix: `computer`, `skills`, `mcp`, `providers` (documented by other agents).

### 2 How it works
`me.ts` (a `Hono<Env>` with `.use(requireUser)`):
- Composio client created lazily: `composio()` (`new Composio()`; reads `COMPOSIO_API_KEY` internally in the SDK; the code lazily constructs so the app loads without it). `appSession(userId)` = `composio().create(userId, { sandbox: { enable: false } })`; the Composio user id is the Neon Auth user id.
- Memory: `readMemory`/`replaceMemory` from `packages/shared/src/memory.ts` (`MAX_MEMORY_CHARS = 8000`; `memoryFacts` trims each line, drops blanks; replace upserts `agent_memory` with cleaned text).
- Apps: catalog and connection caching in `app_cache` (details belong to the connectors agent; summarized in the route table). Helpers exported for `mcp.ts`: `composio`, `connectedSlugs`, `forget`.

Settings dialog shell (`apps/web/src/components/settings-dialog.tsx`, lines 1-450 read):
- `GROUPS`: "You" -> Account, Appearance; "Assistant" -> Memory, Connected apps, Skills, Custom connectors, Model providers. `type Section` derived from ids (`account|appearance|memory|apps|skills|mcp|providers`). Dialog is a shadcn `Dialog`; left nav (with `Glide` hover indicator) and right content; each section component renders only when `open && section === id`. `start` prop picks the initial section on each opening (`useEffect`).
- `AccountSettings`: avatar (with `referrerPolicy="no-referrer"` because Google photos refuse referrers), name, email (read-only text), "Log out" button (calls `onLogOut` = `NavUser.logOut`; hint says it also clears the browser's chat copy). No editing of name/email/password exists.
- `AppearanceSettings`: theme radiogroup Light/Dark/System through `next-themes` `useTheme().setTheme`; purely client-side.
- `MemorySettings` (account-level data feature): loads `api.api.me.memory.$get()` (re-fetches when `useMemoryBusy()` goes false, i.e. after the agent finishes saving memory); read-only textarea until "Edit"; `Save` -> `api.api.me.memory.$put({ json: { content } })`; shows facts count (non-empty lines), char counter vs backend `max`; disabled while the agent is updating memory; toasts on error/success.
- `NavUser` (`components/nav-user.tsx`): dropdown with avatar/name/email; items "Connected apps" (opens Settings at `apps`), "Memory", "Settings" (account), "Log out". Initials = first letters of up to 2 words of name.

### 3 User flow
Open the sidebar user menu -> choose Settings/Memory/Connected apps -> dialog opens on that section -> edit memory and Save (200 -> toast "Memory saved. The assistant uses it from its next reply.") or change theme (instant) or log out.

### 4 Frontend
`nav-user.tsx`, `settings-dialog.tsx`, `theme-provider.tsx` (next-themes wrapper: `attribute="class"`, `defaultTheme="system"`, `enableSystem`, `disableTransitionOnChange`; workaround for next-themes#385: on the client the inline script gets `type: "application/json"`), `app-sidebar.tsx` (renders NavUser), `lib/chat-ui.ts` (`useMemoryBusy`).

### 5 Backend
`GET /api/me/memory` -> `{ content, max }`; `PUT /api/me/memory` (zod `content: string.max(8000)`) -> `{ content: <cleaned> }`. Apps endpoints listed in the route table.

### 6 DB
`agent_memory(user_id PK, content text default '', updated_at)`; `app_cache(key PK, data jsonb, updated_at)`.

### 7 External
Composio (apps endpoints only).

### 8 Connections
`agent_memory` is shared with the agent's memory provider (`apps/ai-agent/agent/memory/profile.ts`, per schema comment) so the agent writes and the Settings UI edits the same row.

### 9 Libraries
`next-themes ^0.4.6`, shadcn/ui on `@base-ui/react ^1.9.0`, `sonner ^2.0.8`, `lucide-react ^1.73.0`, `@composio/core ^0.31.0`.

### 10 Security
`requireUser` on the whole router (so 401 without a token); every memory/app query keyed by the token's user id. Connect `returnTo` is regex-restricted to `/dashboard...` so Composio's redirect cannot go elsewhere. Custom (`custom_*`) toolkit slugs of other users are hidden (`othersCustom`).

### 11 Edge cases
- Memory PUT of >8000 chars -> 400 `{error:"Invalid request.", fields:["content"]}`.
- Concurrent edit by agent and user: last write wins; UI locks Save while the agent is writing.
- Account tab shows what Neon gave the session; no profile edit/delete anywhere in this repo.

### 12 Background
`me.ts`: `catalogFor` serves a stale (>1 day) catalog and refreshes in the background (`void refreshCatalog(...)`), with a single in-flight promise (`refreshing`) for the server; `connectedSlugs` caches per user 10 minutes. Otherwise none.

---

## 10. Feature: Web shell, layout, theming, error page, security headers

### 1 Name and purpose
App chrome: fonts, theme, toaster, sidebar + resizable right panel, global error fallback, and HTTP security headers.

### 2 How it works
- `app/layout.tsx`: Inter and JetBrains Mono via `next/font/google` (CSS vars `--font-inter`, `--font-jetbrains-mono`); metadata title "K4"; wraps children in `ThemeProvider`, `Toaster` (sonner), and, in `NODE_ENV === "development"` only, `<Agentation />` (dev annotation tool, package `agentation`).
- `app/dashboard/layout.tsx` (see feature 2) -> `DashboardShell`.
- `components/dashboard-shell.tsx`: header with `SidebarTrigger` and a right-panel toggle; horizontal `ResizablePanelGroup` (`react-resizable-panels ^4`): main panel (min 40%) and the collapsible right panel (default 0%, min 30%, max 60%). The right panel is always mounted but collapsed so the chat stream is not remounted; `RightPanel` renders only while open. Opens automatically when `useComputerBusy()` (agent using the computer; resizes to 40%) or `useViewFile()` (a file opened). On mobile (`useIsMobile`) the panel is a full-width `Sheet`, and the panel is collapsed when the window narrows.
- `app/global-error.tsx`: React render-error fallback using `NextError statusCode={0}`.
- `next.config.ts`: `reactCompiler: true`; `/dashboard` redirect; headers on `/:path*`: `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`; Turbopack root = repo root with a `*.css` rule (`@tailwindcss/turbopack`); `withEve(nextConfig, { eveRoot: "../ai-agent" })` proxies `/eve/v1/*` to the agent and in dev starts or reuses an `eve dev` for that agent. Comment says Cache Components is intentionally not enabled (Next.js #94750); the former PROJECT.md (now deleted) listed Cache Components.

### 3 Flow
Loading any page applies theme (no flash via next-themes inline script on server HTML) and headers.

### 4-5 Frontend / backend
Files above; no backend.

### 6 DB
None.

### 7 External
Google Fonts at build.

### 8 Connections
`DashboardShell` hosts every dashboard page; right-panel tabs (computer, files, terminal) belong to other features. Header `Content-Security-Policy` here only restricts framing (no script CSP).

### 9 Libraries
Next 16.4.6, React 19.3.0, Tailwind 4.3.3 (`@tailwindcss/turbopack`), `babel-plugin-react-compiler 1.0.0`, `eve 1.0.0-rc.18`, `zustand ^5.1.0`.

### 10 Security
Clickjacking protection via `frame-ancestors 'none'` (comment: approve buttons). No full CSP.

### 11 Edge cases
`global-error` shows a generic page with no details. Next's 404 for unknown routes is default.

### 12 Background
In dev, `withEve` spawns an agent process.

---

## 11. Feature: Monorepo, tooling and deployment topology

### 1 Name and purpose
How the repo builds, formats and runs; how the three apps connect locally and what a deployment needs.

### 2 Details
**Root `package.json`**: name `bot`, private; scripts `build`/`dev` -> `turbo run ...` (no `test` script); Biome scripts `format`, `check`, `check:fix`, `lint:biome`, `format:check`, `ci`, `migrate`. Dev deps: `@biomejs/biome 2.6.7`, `shadcn ^4.23.0`, `turbo ^2.11.11`, `typescript 7.0.2`. `engines.node: 26.x`; `devEngines.packageManager: bun 1.4.4`. Workspaces `apps/*`, `packages/*`. Dependency `@neon/env ^2.1.3` (no import found in files read).
**`turbo.json`**: `ui: "tui"`; tasks: `build` (dependsOn `^build`, inputs `$TURBO_DEFAULT$` + `.env*`, outputs `.next/**` minus cache/dev), `dev` (no cache, persistent), `test` (dependsOn `^test`). Only `web` and `ai-agent` define `build`; `web` defines `dev` and `start`, `backend` defines `dev` (so `bun run dev` runs web + backend; the agent is started by the web app's `withEve`), `ai-agent` defines `start`, `dev:tui`, `deploy`, `eval`, `typecheck`. `shared`, `backend` and `ai-agent` define `test` (`bun test`); see [../testing/README.md](../testing/README.md).
**`biome.json`**: tabs, double quotes, recommended lint preset (`noNonNullAssertion` off), organize-imports on, Tailwind CSS directives parser; ignores `node_modules`, `.next`, `.turbo`, `dist`, `.eve`, `**/.output`, `.commandcode`, `.agents`, `.claude`, `**/*.md`, `skills-lock.json`, `**/components/ui`, `**/public`, `auth-schema.ts`, `lib/highlighter.tsx`; `vcs.enabled: false`.
**`.gitignore`** (root): node_modules, `.env`, `.env.local` and variants, coverage, `.turbo`, `.vercel`, `.next/`, `out/`, `build`, `dist`, logs, `.DS_Store`, `*.pem`, `.neon`. `apps/backend/.gitignore` ignores `.env`, `.env.production`; `apps/web/.gitignore` ignores `.env*`.
**`.npmrc`**: empty. **`codegraph.json`**: excludes `.agents/ .claude/ .commandcode/` from the CodeGraph index. **`.mcp.json`**: MCP servers for developer tooling `codegraph` (stdio `codegraph serve --mcp`, alwaysLoad) and `shadcn` (`bunx shadcn@latest mcp`). **`skills-lock.json`**: lock file (version 2) of third-party developer agent skills with source repo and hash (e.g. turborepo, better-auth, biome); developer tooling only, not runtime. `AGENTS.md` (root): primary navigation document for AI coding agents (project overview, apps/packages table, architecture diagram, doc map). Per-area `AGENTS.md` files exist in `apps/web` and `apps/ai-agent` only. `.vscode/mcp.json` configures the `codegraph` MCP server for VS Code.
**TypeScript**: `typescript 7.0.2` in backend/agent/root; web lists `typescript ^5` in its devDependencies (mismatch noted). Backend/shared tsconfigs minimal (`strict`, `types: ["bun"]`); agent uses `moduleResolution: bundler`, `imports` map `#*` -> `./agent/*`; web uses path alias `@/*` -> `./src/*` and excludes `**/*.test.ts`.
**Shared package**: exports map per module (`./auth`, `./schema`, `./db`, `./rate-limit`, `./memory`, `./models`, `./tools`, `./computer`, `./agent-users`, `./files`, `./r2`, `./skills`, `./mcp`, `./providers`, `./routines`, `./time`, `./math`). Consumed as TS source (no build). Its deps: `@aws-sdk/client-s3 ^3.1171.0`, `@aws-sdk/s3-request-presigner 3.1171.0`, `@e2b/desktop ^2.5.0`, `drizzle-orm ^0.45.4`, `e2b ^2.64.0`, `fflate 0.8.3`, `jose ^6.2.17`, `mathjs 15.3.0`. Scripts: `test` (`bun test`), `providers:sync` (`scripts/sync-providers.ts`, rebuilds `src/provider-catalog.json` from models.dev).

### 3 Local dev flow (README + code)
1. `bun install`.
2. Create `apps/backend/.env`, `apps/ai-agent/.env`, `apps/web/.env.local`. (README says "copy/fill each app's .env/.env.example as needed"; **no `.env.example` files are tracked in git**: `git ls-files` shows none.) `.env` files exist locally for all three apps; their contents were not read.
3. `cd apps/backend && bun run db:migrate`.
4. `bun run dev` at root -> turbo runs web (`next dev`, port 3000) and backend (`bun run --hot src/index.ts`, port `PORT` default 8787). `withEve` in `next.config.ts` starts/reuses `eve dev` for `../ai-agent` and proxies `/eve/v1/*`.
5. Agent terminal UI: `cd apps/ai-agent && bun run dev:tui` (sets `K4_LOCAL_DEV_AUTH=1`); the former PROJECT.md (now deleted; doc only) said to stop `bun run dev` first so only one agent takes jobs.

### 4 Deployment topology (what the code implies; no deploy manifests exist in the repo)
- No Dockerfile, no CI workflow, no `vercel.json`/`wrangler` found in tracked files (`git ls-files` list). `.vercel` is gitignored; `vercel` mentioned in agent comments (Workflow world) and the former PROJECT.md (now deleted; doc only: "Vercel uses Vercel Workflow"). `apps/ai-agent` has `build`/`deploy`/`start` scripts (`eve build`, `eve deploy`, `eve start`).
- Required wiring:
  - Web: `NEXT_PUBLIC_API_URL` -> backend base URL (browser calls backend directly with CORS); `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`.
  - Backend: `WEB_URL` must equal the web origin (CORS + terminal origin); `NODE_ENV=production` to drop the localhost allowance; `EVE_URL` (defaults to `WEB_URL`, i.e. goes through the web proxy) for session-end calls; `PORT`.
  - Agent: reached only through the web proxy `/eve/v1/*` (browser -> web -> agent) in the default setup; also reachable directly via `EVE_URL` from the backend.
  - Shared secrets: the same `PROVIDER_KEY_SECRET` in backend and agent; the same `NEON_AUTH_JWKS_URL` and `DATABASE_URL` database.
- Former PROJECT.md deploy checklist (doc only, file now deleted): do not set `K4_LOCAL_DEV_AUTH` outside `dev:tui`; run `db:migrate`; backend gzips itself.

### 5 Backend / frontend
n/a.

### 6 DB
n/a.

### 7 External services list (by env/code)
Neon (Postgres + Auth), Cloudflare R2 (S3 API via `@aws-sdk/client-s3`), E2B (computers), Composio, OpenRouter (agent models; backend STT), Firecrawl (agent web search), models.dev (offline snapshot script), Google (via Neon Auth).

### 8 Connections
See topology diagram in 0.2.

### 9 Libraries
Versions listed above; backend/agent/web versions from each `package.json`. Agent deps include many `@ai-sdk/*` provider SDKs, `ai ^7.0.181`, `eve ^1.0.0-rc.18`, `firecrawl ^4.54.0`, `undici ^8.13.1`, `zod 4.6.7`, `just-bash ^3.6.0` (dev).

### 10 Security (deployment)
Env-file hygiene (`.env*` ignored). Secrets only via env. `K4_LOCAL_DEV_AUTH` is the one dangerous switch. `NODE_ENV` default behaviour (dev allowances) noted in feature 4.

### 11 Limits
No CI workflow or container/deploy definitions are clearly documented in-repo; serverless caveats for in-memory state are noted in code comments (`rate-limit.ts`) and were noted in the former PROJECT.md (now deleted).

### 12 Background
Turbo `dev` tasks persistent; agent dev server spawned by Next.

---

## 12. Database schema reference (all tables)

Source: `packages/shared/src/schema.ts` (9 tables: `chat`, `agent_event`, `agent_memory`, `user_computer`, `app_cache`, `rate_limit`, `user_skill`, `user_mcp`, `user_provider_key`) and `packages/shared/src/routines.ts` (3 tables: `user_routine`, `user_routine_run`, `user_routine_approval`) = **12 tables**, matching the table list in `drizzle/meta/0016_snapshot.json`. No Postgres enums are defined (`pgEnum` is not used; status/type columns are `text` with TypeScript literal types via `$type<>()`). No foreign keys or Drizzle `relations()` are defined anywhere; all relationships below are logical (by matching id columns).

`userId` columns hold the Neon Auth user id (`neon_auth.user.id`), no FK.

### 12.1 `chat`
| Column | Type | Notes |
| --- | --- | --- |
| `id` | text PK | UUID string generated by the backend (`crypto.randomUUID()`) |
| `user_id` | text NOT NULL | owner |
| `title` | text NOT NULL | 1-200 chars (trimmed) at creation |
| `eve_session_id` | text UNIQUE | one chat = one current eve session; set by PATCH or routine run |
| `created_at` | timestamp default now NOT NULL | |
| `updated_at` | timestamp default now, `$onUpdate` new Date, NOT NULL | client-side hook |
Index: `chat_userId_idx (user_id)`. Constraint: `chat_eve_session_id_unique`.
Used by: `chats.ts`, `files.ts` (ownership), `routines.ts`, agent `chatHistory`. Listing excludes chats that have a `user_routine_run` row.

### 12.2 `agent_event`
| Column | Type | Notes |
| --- | --- | --- |
| `session_id` | text NOT NULL | eve session |
| `line` | integer NOT NULL | stream position |
| `index` | integer NOT NULL | position within line |
| `user_id` | text (nullable) | session starter; the owner record |
| `type` | text NOT NULL | eve event type |
| `scope` | jsonb | turn/run ids (added in 0003); null on older rows |
| `data` | jsonb | event payload |
| `created_at` | timestamp default now NOT NULL | |
PK: `(session_id, line, index)` (named `agent_event_session_id_line_index_pk`). Written only by the agent persist hook; read by backend `GET /api/chats/:id` (filtered by session and user) and agent owner lookup.

### 12.3 `agent_memory`
`user_id` text PK; `content` text NOT NULL default `''`; `updated_at` timestamp default now, `$onUpdate`. One note per user, one fact per line, max 8,000 chars enforced in code (`memory.ts`), not in the DB.

### 12.4 `user_computer`
`user_id` text PK; `sandbox_id` text NOT NULL (E2B sandbox); `stream_password` text NOT NULL (VNC password, handed only to the owner by `GET /api/me/computer`); `stream_key` text nullable (signs live-view tokens, never leaves backend; null for rows made before migration 0008); `created_at` timestamp default now NOT NULL. One computer per user.

### 12.5 `app_cache`
`key` text PK; `data` jsonb NOT NULL; `updated_at` timestamp default now NOT NULL. Keys: `catalog` (all Composio apps, refreshed daily) and `connected:<userId>` (that user's connected slugs; cleared on connect/disconnect, 10-minute backstop).

### 12.6 `rate_limit`
`key` text PK; `count` integer NOT NULL; `last_request` bigint (number mode) NOT NULL.

### 12.7 `user_skill`
`user_id` text NOT NULL; `name` text NOT NULL; `description` text NOT NULL; `prefix` text NOT NULL (R2 folder; `skillPrefix` in `packages/shared/src/skills.ts` builds `u/<encoded user>/s/<name>/`); `files` jsonb NOT NULL typed `{path,size,type}[]`; `created_at` timestamp default now NOT NULL. PK `(user_id, name)`.

### 12.8 `user_mcp`
`user_id` text NOT NULL; `name` text NOT NULL; `url` text NOT NULL; `slug` text NOT NULL (Composio custom toolkit, shared across users on the free plan); `auth` text NOT NULL typed `"none"|"key"|"oauth"`; `created_at` timestamp default now NOT NULL. PK `(user_id, name)`; index `user_mcp_slug_idx (slug)`.

### 12.9 `user_provider_key`
`user_id` text NOT NULL; `provider` text NOT NULL; `sealed` text NOT NULL (AES-GCM, `v1:` format); `hint` text NOT NULL (at most last 4 chars); `config` jsonb NOT NULL default `{}` typed `Record<string,string|number|string[]>`; `created_at` timestamp default now NOT NULL. PK `(user_id, provider)`. Provider ids may be `custom-<name>`.

### 12.10 `user_routine`
`id` text PK; `user_id` text NOT NULL; `name` text NOT NULL; `instructions` text NOT NULL; `start_at` text NOT NULL (wall-clock `YYYY-MM-DDTHH:mm` in `timezone`); `repeat` text NOT NULL typed `once|daily|weekdays|weekly|monthly`; `timezone` text NOT NULL; `next_run_at` timestamp (nullable; null after a one-time routine ran or when disabled); `enabled` boolean NOT NULL default true; `steps` text NOT NULL default `''`; `auto_ok` text NOT NULL default `''`; `created_at` timestamp default now NOT NULL. Indexes: `user_routine_user_idx (user_id)`, `user_routine_due_idx (next_run_at)`. Limits in code: `MAX_ROUTINES = 10`, notes `MAX_NOTES = 2000`.

### 12.11 `user_routine_run`
`id` text PK; `routine_id` text NOT NULL; `user_id` text NOT NULL; `chat_id` text NOT NULL UNIQUE (the run's chat); `session_id` text UNIQUE nullable; `trigger` text NOT NULL typed `schedule|test|agent`; `status` text NOT NULL default `running` typed `running|ok|failed|needs_you`; `error` text; `started_at` timestamp default now NOT NULL; `ended_at` timestamp. Index `user_routine_run_routine_idx (routine_id, started_at)`.

### 12.12 `user_routine_approval`
`id` text PK; `user_id`, `routine_id`, `run_id`, `chat_id` text NOT NULL; `title`, `summary`, `preview` text NOT NULL; `action` jsonb nullable typed `{tool, arguments} | null` (null = "chat" kind); `status` text NOT NULL default `pending` typed `pending|approved|cancelled|done|failed`; `result` text; `created_at` timestamp default now NOT NULL; `decided_at` timestamp. Index `user_routine_approval_user_idx (user_id, status)`. Drafts older than `APPROVAL_TTL_MS` (7 days) can't be approved.

### 12.13 ER overview (logical relationships; none enforced by FK)

```mermaid
erDiagram
    NEON_AUTH_USER ||--o{ CHAT : "user_id"
    NEON_AUTH_USER ||--o| AGENT_MEMORY : "user_id (PK)"
    NEON_AUTH_USER ||--o| USER_COMPUTER : "user_id (PK)"
    NEON_AUTH_USER ||--o{ USER_SKILL : "user_id"
    NEON_AUTH_USER ||--o{ USER_MCP : "user_id"
    NEON_AUTH_USER ||--o{ USER_PROVIDER_KEY : "user_id"
    NEON_AUTH_USER ||--o{ USER_ROUTINE : "user_id"
    CHAT ||--o{ AGENT_EVENT : "eve_session_id = session_id"
    USER_ROUTINE ||--o{ USER_ROUTINE_RUN : "routine_id"
    USER_ROUTINE_RUN ||--|| CHAT : "chat_id (unique)"
    USER_ROUTINE_RUN ||--o{ USER_ROUTINE_APPROVAL : "run_id"
    USER_ROUTINE ||--o{ USER_ROUTINE_APPROVAL : "routine_id"
    APP_CACHE {
      text key PK
    }
    RATE_LIMIT {
      text key PK
    }
```
`app_cache` and `rate_limit` have no user column (keys embed the user id as text). `agent_event.user_id` is the session starter (a routine run's session shares the same pattern). Chat deletion removes the chat's `agent_event` rows (and child sessions' via `sessionTree`) in one transaction; there are no cascades.

---

## 13. Migration history (`apps/backend/drizzle`, 17 migrations, journal idx 0-16)

| # | File | What changed |
| --- | --- | --- |
| 0000 | `next_supernaut` | Created `agent_event` (PK session_id,line,index; user_id nullable; type; data), `agent_memory` (key PK, content, version, updated_at), `chat`, `rate_limit` (id PK, key UNIQUE, count, last_request), `user_desktop`; indexes `agent_event_userId_idx`, `chat_userId_idx`. |
| 0001 | `memory_by_user` | Deleted all `agent_memory` rows; dropped `key`, `version`; `content` default `''`; added `user_id` text PK (memory keyed by user, not eve scope hash). |
| 0002 | `drop_user_desktop` | Dropped `user_desktop` (old computer tool removed). |
| 0003 | `agent_event_scope` | Added `agent_event.scope` jsonb. |
| 0004 | `same_wildside` | `CREATE TABLE IF NOT EXISTS "file"`, dropped `file_userId_idx`, dropped `rate_limit_key_unique` constraint, `agent_event_userId_idx`, `rate_limit.id`; made `rate_limit.key` the PK. |
| 0005 | `massive_supernaut` | Created `user_computer` (user_id PK, sandbox_id, created_at). |
| 0006 | `wandering_moira_mactaggert` | Added `user_computer.stream_password` NOT NULL. |
| 0007 | `lying_giant_girl` | Dropped `file` table (files moved to R2 prefix ownership, no table). |
| 0008 | `tense_shinobi_shaw` | Added nullable `user_computer.stream_key`. |
| 0009 | `gigantic_silvermane` | Created `app_cache`. |
| 0010 | `user_skill` | Created `user_skill` (PK user_id,name). |
| 0011 | `user_mcp` | Created `user_mcp` with description, logo, header, key columns. |
| 0012 | `user_mcp_composio` | Deleted all `user_mcp` rows; dropped description/logo/header/key/oauth columns; dropped `mcp_oauth_client` table (Composio now hosts MCP servers). |
| 0013 | `user_mcp_slug` | Added `slug`, `auth` NOT NULL; index `user_mcp_slug_idx`. (Adding NOT NULL columns without defaults relies on the table being empty after 0012.) |
| 0014 | `user_provider_key` | Created `user_provider_key` (sealed, hint). |
| 0015 | `user_provider_key_config` | Added `config` jsonb default `{}` NOT NULL. |
| 0016 | `user_routines` | Created `user_routine`, `user_routine_approval`, `user_routine_run` plus 4 indexes; unique constraints on run `chat_id` and `session_id`. |

Observations: three data-destructive steps (0001, 0012; 0000/0002 table drops) are marked dev-data-only in comments. The snapshot `0016_snapshot.json` lists 12 public tables, matching section 12. `git log` shows 35 commits; latest commit message "feat: sub agenet added" (the sub-agent feature added no schema migration beyond 0016).

---

## 14. HTTP route table (entire backend, `apps/backend`)

Auth column: "Bearer" = `requireUser` (JWT check + rate limit in feature 4). All JSON unless noted. Base port 8787.

| Method | Path | Handler file | Auth | Notes |
| --- | --- | --- | --- | --- |
| GET | `/` | `src/index.ts` | none | returns text `ok` |
| (any) | unknown | `src/index.ts` notFound | none | `{error:"Not found"}` 404 |
| GET | `/api/chats` | `chats.ts` | Bearer | user's chats (excludes routine-run chats), newest first |
| POST | `/api/chats` | `chats.ts` | Bearer | `{title}` -> 201 `{id}` |
| GET | `/api/chats/:id` | `chats.ts` | Bearer | `?after=` line; chat + events; non-UUID id -> 404 |
| PATCH | `/api/chats/:id` | `chats.ts` | Bearer | `{eveSessionId}` |
| DELETE | `/api/chats/:id` | `chats.ts` | Bearer | ends eve session, deletes R2 files, transaction deleting events + chat, async removal of Linux users |
| GET | `/api/me/memory` | `me.ts` | Bearer | `{content, max}` |
| PUT | `/api/me/memory` | `me.ts` | Bearer | `{content}` max 8000 |
| GET | `/api/me/apps/all` | `me.ts` | Bearer | `q, cursor, refresh, status`; 60/min mem |
| GET | `/api/me/apps/:slug` | `me.ts` | Bearer | 30/min mem; hides others' custom toolkits |
| POST | `/api/me/apps/:slug/connect` | `me.ts` | Bearer | `{returnTo}` regex `/dashboard...`; 10/min Neon; returns `{url}` |
| DELETE | `/api/me/apps/:slug` | `me.ts` | Bearer | 10/min Neon; ownership via own connected toolkits |
| GET | `/api/me/computer` | `computer.ts` | Bearer | `?session=`; starts/resumes computer; returns live-view URL |
| GET | `/api/me/computer/status` | `computer.ts` | Bearer | `{on}` |
| POST | `/api/me/computer/pause` | `computer.ts` | Bearer | `{paused}` |
| POST | `/api/files/upload` | `files.ts` | Bearer | presigned PUT + read link; checks chat ownership |
| GET | `/api/files` | `files.ts` | Bearer | `?key=&inline=1`; `ownsKey` check; presigned download |
| GET | `/api/files/list` | `files.ts` | Bearer | `?chatId=`; 20/min mem |
| DELETE | `/api/files` | `files.ts` | Bearer | `?key=`; also removes the computer copy (async) |
| GET | `/api/me/skills` | `skills.ts` | Bearer | list |
| POST | `/api/me/skills` | `skills.ts` | Bearer | multipart (`files`, `paths`) or one zip; 11 MB body limit; 20/h Neon |
| DELETE | `/api/me/skills/:name` | `skills.ts` | Bearer | |
| GET | `/api/me/mcp` | `mcp.ts` | Bearer | list servers + connected |
| POST | `/api/me/mcp` | `mcp.ts` | Bearer | add server; 10/h Neon |
| POST | `/api/me/mcp/:name/connect` | `mcp.ts` | Bearer | 10/min Neon (`apps-change`) |
| DELETE | `/api/me/mcp/:name` | `mcp.ts` | Bearer | |
| GET | `/api/me/providers` | `providers.ts` | Bearer | `Cache-Control: no-store` |
| PUT | `/api/me/providers/:id` | `providers.ts` | Bearer | `{values}`; 20/h Neon; max 60 providers per user |
| DELETE | `/api/me/providers/:id` | `providers.ts` | Bearer | |
| GET | `/api/routines` | `routines.ts` | Bearer | sidebar list with pending-approval counts |
| POST | `/api/routines` | `routines.ts` | Bearer | max 10 per user; 201 `{id}` |
| GET | `/api/routines/:id` | `routines.ts` | Bearer | routine, stats, last 50 runs, pending approvals |
| PATCH | `/api/routines/:id` | `routines.ts` | Bearer | partial edit incl. `enabled` |
| DELETE | `/api/routines/:id` | `routines.ts` | Bearer | pauses, ends sessions (5 at a time), deletes files/events/chats/approvals/runs/routine |
| POST | `/api/routines/:id/runs` | `routines.ts` | Bearer | "Run test"; 10/h Neon; 201 |
| PATCH | `/api/routines/runs/:id` | `routines.ts` | Bearer | sets run `sessionId` once |
| POST | `/api/routines/approvals/:id` | `routines.ts` | Bearer | `{decision: approve|cancel}`; may execute a Composio tool |
| GET (WS upgrade) | `/api/terminal` | `terminal.ts` | in-band | origin allowlist (403), token in first message, 10 opens/min Neon, max 1 h per shell |
| POST | `/api/transcribe` | `transcribe.ts` | Bearer | audio body (webm/ogg/mp4) max 1 MB; four stacked limits; OpenRouter whisper |

Route ordering caveat: `/api/routines/runs/:id` (PATCH) is registered after `/:id` PATCH in the same router; Hono matches by method and path pattern, and `runs/:id` has two segments so it does not collide with `/:id`.

Agent HTTP surface (not in the backend): `/eve/v1/*` handled by the eve runtime behind the Next proxy (auth in feature 8); `GET /routines/health` from `channels/routines.ts`.
Web HTTP surface: pages `/`, `/login`, `/dashboard` (redirect), `/dashboard/chat`, `/dashboard/chat/[id]`, `/dashboard/routines/[id]`, `/dashboard/routines/[id]/runs/[chatId]`; `/api/auth/*` (Neon Auth proxy).

---

## 15. Environment variable inventory (names only, from code usage)

| Variable | Used by | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | backend `db/index.ts`, agent `lib/db.ts` | runtime Postgres (pooled) |
| `DATABASE_URL_UNPOOLED` | `drizzle.config.ts` | direct connection for migrations |
| `NEON_AUTH_JWKS_URL` | `packages/shared/src/auth.ts` (backend, agent) | token verification keys; issuer derived from its origin |
| `NEON_AUTH_BASE_URL` | web `lib/auth/server.ts` | Neon Auth base URL |
| `NEON_AUTH_COOKIE_SECRET` | web `lib/auth/server.ts` | session cookie secret |
| `NEXT_PUBLIC_API_URL` | web `lib/api.ts` | backend URL (default `http://localhost:8787`) |
| `WEB_URL` | backend `auth.ts` | allowed web origin (default `http://localhost:3000`); Composio callback base |
| `EVE_URL` | backend `chats.ts`, `routines.ts` | agent base URL (default `WEB_URL`) |
| `PORT` | backend `index.ts` | listen port (default 8787) |
| `NODE_ENV` | backend `auth.ts`, web `layout.tsx` | dev allowances; dev-only Agentation |
| `PROVIDER_KEY_SECRET` | `shared/providers.ts` | AES-256-GCM master key (32 bytes base64), same in backend + agent |
| `PROVIDER_KEY_SECRET_PREVIOUS` | `shared/providers.ts` | previous key during rotation |
| `OPENROUTER_API_KEY` | backend `transcribe.ts`, agent (`agent.ts`, media, etc.) | STT / models |
| `COMPOSIO_API_KEY` | backend (`@composio/core`, `shared/mcp.ts` header `x-api-key`), agent | Composio |
| `FIRECRAWL_API_KEY` | agent | web search (`tools/web_search.ts`) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | `shared/r2.ts` | Cloudflare R2 |
| `E2B_API_KEY` | E2B SDK (not read via `process.env` in repo code; presumably read by the E2B SDK, not verified) | computers |
| `K4_LOCAL_DEV_AUTH` | agent `channels/eve.ts` | `=1` enables eve `localDev()` (dev TUI only) |

Variables set by the `eve`/Next frameworks themselves (not read in repo code) were not enumerated.

---

## 16. Test setup

- Unit tests run with `bun run test` (see [../testing/README.md](../testing/README.md)). `apps/web` has no `test` script, and `apps/web/tsconfig.json` excludes `**/*.test.ts`, so `split-turn.test.ts` is neither run by Turbo nor type-checked.
- No e2e tests and no CI workflow in the repo (`bun run ci` in the root `package.json` is `biome ci .`).

---

## 17. Cross-cutting notes and discrepancies found (code vs docs)

1. README says "copy/fill each app's .env/.env.example as needed"; no `.env.example` is tracked.
2. `login-form.tsx` comment points to "backend auth.ts" for the sign-in rate limit; that file only contains `requireUser`/CORS. Sign-in limiting is Neon's.
3. The former PROJECT.md (now deleted) mentioned Cache Components and migrations `0000-0011`; code shows no Cache Components (`next.config.ts` explicitly avoids it) and migrations go to `0016`.
5. `drizzle.config.ts` `tablesFilter` omits `user_computer`.
6. `web/package.json` uses `typescript ^5` while the root and other packages use `7.0.2`.
8. The `/api/me/computer`, `/api/me/skills`, `/api/me/mcp`, `/api/me/providers` routers are mounted before `/api/me`, which also has `.use(requireUser)`; they authenticate themselves.

---

## 18. Verified vs unknown

### Verified (code read in full this session)
- Entire request pipeline, CORS, error handling, body limits, route mounting (`index.ts`), `requireUser`, `allowedOrigin`.
- All backend route files' endpoints, auth and limits (chats, me, computer, files, skills, mcp, providers, routines, terminal, transcribe).
- JWT verification logic; browser token cache and retry logic; web proxy/middleware config; login form behavior; logout flow; dashboard layout and shell; settings dialog shell, Account, Appearance, Memory tabs.
- Both DB connection setups; all 17 migrations; drizzle config; both schema files (all 12 tables, indexes, PKs, uniques, JSON types); no enums, no FKs, no relations.
- Rate-limit primitives and every limit key in the backend and agent auth.
- AES-256-GCM sealing scheme and reseal script.
- Agent auth section: `appSession`, `assertSessionOwner`, `sessionOwner`, `ownerFromStream`, `localDev` gating, `appUserId`.
- Env var names from a repo-wide grep of `process.env.*` in apps/backend, apps/ai-agent/agent, apps/web/src, packages/shared.

### Unknown / not verifiable from the repo
- Neon Auth behavior: token lifetime, password policy, email verification, Google OAuth config, trusted origins, sign-in rate limits, cookie internals (SDK `@neon/auth` source not read).
- What `createNeonAuth` does when env vars are unset.
- Actual production deployment (no Dockerfile/CI/vercel config tracked); hosting for backend (Bun process) vs Vercel is not defined in code.
- Contents of local `.env` files (deliberately not read), so actual values and which optional vars are set are unknown.
- Effect of the `tablesFilter` omission of `user_computer` on `drizzle-kit push`.
- Whether eve applies channel auth to `GET /routines/health`.
- E2B API key variable name is only documented, not read in repo code.
- `@neon/env` use (declared dependency; no import seen in files read).
- Runtime behavior of eve proxying (`withEve`) beyond the config line and comments.
- Settings tabs for apps, skills, MCP and providers (lines 450-1355 of `settings-dialog.tsx`) were intentionally not read; they belong to other documents.


