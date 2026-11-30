# apps/ai-agent/agent/lib/routine.ts

This small helper answers one question for the eve agent: "is this session a routine run, and if so, which one?" It caches the answer for each session for a minute. It also has the code-side approval gate. In an unattended routine run, that gate blocks connected-app actions that send, post, merge or delete, and tells the model to save a draft with `request_approval` instead.

## Features

- **Routines / scheduled runs**: works out which routine run a chat session belongs to. Browser-started runs are found by session id. Scheduled runs are found by the `routineRun` auth attribute.
- **Routine gate (approval drafts)**: the code half of the rule "unattended runs never send, post, merge or delete on their own". The prompt half lives in `apps/ai-agent/agent/instructions/routine.ts`.
- Supports **request_approval**, routine notes and routine instructions, which all need the current run.

## What's inside

| Export | What it does | Inputs | Output |
|---|---|---|---|
| `routineRunOf(session)` | Finds the routine run for a session and caches it for 60 s. | `Session`, which is `{ id, auth: { current?: { authenticator, principalId, attributes } \| null } }` | `Promise<Run>`. That is `{ run, routine }` as plain JSON (dates become strings), or `null` |
| `forgetRoutineRun(sessionId)` | Removes the cached answer for a session, for example after the run's notes change. | session id string | `boolean` (from `Map.delete`) |
| `routineGate(ctx)` | Approval policy check for routine runs. | `{ session, toolName, toolInput? }` | `undefined` (no opinion), or `{ type: "denied", reason }` |

Internal items:
- `Session` type: the slice of an eve session this file reads.
- `Run` type: the return type of `runOfSession` from `@repo/shared/routines`, or `null`.
- `TTL = 60_000` ms: how long a cached answer lasts.
- `MAX = 2_000`: the most cache entries kept.
- `seen`: a module-level `Map<sessionId, { at, run }>`.

## How it works

`routineRunOf`:
1. If `seen` has an entry for `session.id` that is younger than 60 s, it returns that entry. A cached `null` counts too (line 31).
2. It gets the app user with `appUserId(session.auth.current)` (`apps/ai-agent/agent/lib/db.ts`). This is only set for `neon-auth` sessions. Without a user, it returns `null` and caches nothing.
3. If the auth attributes have a string `routineRun`, it calls `runById(db(), runId, userId)`. Otherwise, or when that finds nothing, it calls `runOfSession(db(), session.id)`. Both queries are in `packages/shared/src/routines.ts`. Each joins `routineRun` with `routine`.
4. It keeps the run only if `run.run.userId === userId`. This stops a session id from pointing at another user's run. The run goes through `JSON.parse(JSON.stringify(...))` so it can be stored in eve's `ctx.memo`, which only keeps JSON values.
5. When the cache is full, it drops the oldest-inserted key. Then it stores the result and returns it.

`routineGate`:
1. It only looks at tools whose name ends in `COMPOSIO_MULTI_EXECUTE_TOOL`, and at `use_connector`. For any other tool it returns `undefined`.
2. `slugsIn(toolInput)` (shared) collects the slugs: `input.tool`, plus each `input.tools[].tool_slug`. `needsUser` keeps the slugs that contain a whole `_`-delimited word such as SEND, POST, MERGE or DELETE.
3. The database is checked (`routineRunOf`) only when a blocked slug is found. If the session is a routine run, it returns `denied` with a reason that names the slugs and tells the model to call `request_approval` with the same tool and arguments.

Called by:
- `apps/ai-agent/agent/agent.ts`, in the `approval` policy (line 121): `routineGate` runs first, before the plan/ask/full mode checks.
- `apps/ai-agent/agent/hooks/routine-runs.ts`: `routineRunOf`, used to save the session id on a scheduled run.
- `apps/ai-agent/agent/instructions/routine.ts`: `routineRunOf`, used to add routine instructions to the prompt.
- `apps/ai-agent/agent/lib/routine-notes.ts`: `routineRunOf` and `forgetRoutineRun`. It clears the cache after notes are written.
- `apps/ai-agent/agent/tools/request_approval.ts` and `apps/ai-agent/agent/tools/routine.ts`: `routineRunOf`.

## Connections

- Imports: `needsUser`, `runById`, `runOfSession`, `slugsIn` from `@repo/shared/routines` (`packages/shared/src/routines.ts`), and `appUserId`, `db` from `./db`.
- External services: Postgres (Neon serverless, through drizzle in `db()`).
- Composio tool slugs, and the user's own MCP tools (through `use_connector`), are what gets gated.

## Tech stack

TypeScript, an in-memory `Map` cache, drizzle ORM queries on Neon Postgres (through shared helpers), and the eve framework's approval policy and session auth shape.

## Code quality

Strengths:
- It is small and clear, and the comments explain why things are done.
- The ownership check on line 41 guards against reading another user's run.
- The gate is cheap: it only touches the database when a blocked slug is present (line 66).
- The cache has a size limit, so memory cannot grow without end.

Problems:
- Line 31 caches `null` for 60 s too. A session that is checked just before its run row gets its `sessionId`, or before the hook saves it, reads as "not a routine run" for up to a minute. That opens the gate during that time. The header comment says browser runs save the id before the first message, which lowers the risk. Scheduled runs depend on the `routineRun` attribute being present.
- Gap in what gets gated (in combination with shared `needsUser`): `use_connector` tool names come from the user's own MCP servers. They are often camelCase or hyphenated (`sendEmail`, `send-message`). `needsUser` uppercases the name and only matches whole words split by `_`. So `SENDEMAIL` or `SEND-MESSAGE` are not blocked. The comment on lines 51–55 suggests every send is gated, but for custom connectors that is not always true.
- Line 42: eviction drops the first-inserted key, not the least-recently-used or an expired one. Line 43 does not delete a key before setting it again, so refreshed entries keep their old position. This is harmless at this size.
- The cache is per process. `forgetRoutineRun` only clears it in the current instance, so other instances can serve stale notes for up to 60 s.

Rating: 4/5. The code is tight and well reasoned. It loses a point because the gate's slug matching can miss non-`_` tool names, and because of the negative-cache window.

## Notes

- Browser and desktop actions are not inspected here. Only the routine instructions cover them.
- Any code that changes a run's notes or state must call `forgetRoutineRun`, or readers see stale data for up to 60 s.
- Dates in the returned run are ISO strings, not `Date` objects. Callers must not call `Date` methods on them.
- `appUserId` returns `null` for non-`neon-auth` callers (TUI, OIDC), so those sessions are never treated as routine runs.
