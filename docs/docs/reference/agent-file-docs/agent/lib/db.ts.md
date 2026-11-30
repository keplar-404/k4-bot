# apps/ai-agent/agent/lib/db.ts

The eve agent's database entry point. It lazily builds one Drizzle client on the Neon HTTP driver over the shared schema (`@repo/shared/schema`), and provides `appUserId`, which turns a session's auth record into the signed-in K4 user id (or `null`). Almost every agent file that touches user data imports one or both of these.

## Features

- **Per-user data in the agent**: memory/profile, files, skills, MCP connectors, app connections, routines, approvals and chat persistence all read or write Postgres through `db()`.
- **User scoping / auth**: `appUserId` is the single rule for "which K4 user is this session for", so tools and instructions only touch rows owned by that user and do nothing user-specific for TUI or OIDC callers.

## What's inside

| Export | Inputs | Output | What it does |
| --- | --- | --- | --- |
| `db()` | none (reads `process.env.DATABASE_URL`) | `Db` (from `@repo/shared/db`) | Throws if `DATABASE_URL` is missing. On first call creates `drizzle(neon(url), { schema })` and caches it in the module-level `client`; later calls return the same instance. |
| `appUserId(auth)` | `{ authenticator: string; principalId: string } \| null \| undefined` | `string \| null` | Returns `auth.principalId` only when `auth.authenticator === "neon-auth"`; otherwise `null`. |

Module state: `let client: Db | undefined` (line 8), the cached Drizzle instance.

## How it works

1. A caller (tool, hook, instruction, channel, schedule) calls `db()`.
2. `db()` checks `DATABASE_URL` on every call (line 11), then uses `??=` (line 12) to build the client once. The Neon HTTP driver sends each query as a one-shot HTTPS request, so there is no pool or socket to manage, which suits short-lived agent runs.
3. The client is typed as the shared `Db` type (`packages/shared/src/db.ts`, `PgDatabase<PgQueryResultHKT, typeof schema>`), so the agent can pass it to the shared query helpers that the backend also uses with its own neon-serverless pool.
4. For user scoping, callers pass `ctx.session.auth.current` (or `auth.initiator` in `agent/hooks/persist.ts`) to `appUserId`. Sessions started by the web app carry `authenticator: "neon-auth"` (set in `agent/channels/eve.ts` line 135 and `agent/lib/start-run.ts` line 32), so their `principalId` is the K4 user id. Any other authenticator (TUI, OIDC) yields `null`, and callers skip or refuse user-scoped work.

## Connections

- **Imports**: `@neondatabase/serverless` (`neon`), `drizzle-orm/neon-http` (`drizzle`), `@repo/shared/schema` (tables), `@repo/shared/db` (`Db` type).
- **Used by** (`db` and/or `appUserId`): `agent/agent.ts`, `agent/channels/eve.ts`, `agent/channels/routines.ts`, `agent/connections/apps.ts`, `agent/hooks/persist.ts`, `agent/hooks/routine-runs.ts`, `agent/instructions/mcp.ts`, `agent/instructions/skills.ts`, `agent/lib/computer.ts`, `agent/lib/files.ts`, `agent/lib/routine.ts`, `agent/lib/skills.ts`, `agent/memory/profile.ts`, `agent/schedules/routines.ts`, and tools `connect_app`, `delete_file`, `download_file`, `find_skill`, `media`, `request_approval`, `routine`, `use_connector`, `video`. Several files reuse its parameter type via `Parameters<typeof appUserId>[0]`.
- **External service**: Neon Postgres over HTTPS (same database the backend migrates).

## Tech stack

TypeScript, Drizzle ORM (`neon-http` adapter), `@neondatabase/serverless` HTTP driver, Node `process.env`, eve session auth shape (`authenticator` / `principalId`).

## Code quality

Strengths:
- Tiny and focused; lazy singleton avoids creating a client at import time (so builds and tools that never hit the DB do not need `DATABASE_URL`).
- Shares the schema and `Db` type with the backend, so there is one source of truth and no raw SQL in the agent.
- `appUserId` centralizes the auth-to-user rule instead of repeating the `"neon-auth"` check across ~20 files.

Problems:
- No bugs seen.
- Minor: the `"neon-auth"` string (line 20) is a magic literal duplicated in `agent/channels/eve.ts` and `agent/lib/start-run.ts`; a shared constant would prevent drift.
- Minor: if `DATABASE_URL` changes at runtime the cached client keeps the old URL (not a real concern in practice).

Rating: 5/5. Correct, minimal, and well suited to its job.

## Notes

- The Neon HTTP driver does not support interactive (multi-statement, callback-style) transactions; only `db.batch` style atomic work is available. Code that needs `db.transaction(...)` would fail here even though the backend's pool driver supports it.
- `appUserId` returning `null` is the signal that a session has no K4 user; every caller must handle that case.
