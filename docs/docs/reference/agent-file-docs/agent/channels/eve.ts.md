# apps/ai-agent/agent/channels/eve.ts

The agent's HTTP channel: the door every browser request to the eve agent (`/eve/v1/...`) passes through. It signs users in from their Neon Auth bearer token, makes sure a user can only touch their own sessions, rate-limits messages, and turns the web app's per-message settings (model, effort, mode, vision model, picked MCP servers, time zone) into validated auth attributes that the rest of the agent reads. It also re-seeds a new session with the old conversation when a chat's previous session is gone.

## Features

- 1.4 Bearer token for the agent (verified via `@repo/shared/auth`)
- 1.7 Per-user rate limit: agent messages 60/min
- 2.6 Chat whose session ended starts a new one seeded with the last 50 messages (`chatHistory`)
- 3.1 / 3.2 / 3.3 Model picker, reasoning effort, vision helper model (validated here, used by `agent.ts`)
- 3.5 / 3.6 / 3.7 Ask / Plan / Full mode (validated here, enforced in `lib/mode.ts` and `agent.ts`)
- 4.2 `@` your MCP servers (names passed through `pickedMcp`)
- 11.2 Session owner check (from `agent_event`, cached 10,000)
- Time-zone aware tools (the `tz` attribute and `userLocalTime` in the client context)

## What's inside

| Item | Kind | What it does |
|---|---|---|
| `MODES` | const | Allowed modes: `"ask"`, `"plan"`, `"full"`. |
| `owners` / `MAX_OWNERS` | module cache | `Map<sessionId, userId>`, capped at 10,000 entries; when full, the oldest insertion is evicted. Only found owners are cached. |
| `sessionOwner(sessionId)` | async fn | Returns the user id that started a session, or `null`. Checks the cache, then the first `agent_event` row for the session with a non-null `user_id`, then falls back to `ownerFromStream`. |
| `ownerFromStream(sessionId)` | async fn | Reads the eve session stream from index 0 (no follow) and returns `principal.id` of the first `delivery.admitted` event, or `null`. Aborts the stream in `finally`. |
| `chatHistory(chatId, userId)` | async fn | Loads text-bearing `agent_event` rows for the chat's current eve session (joined through `chat.eveSessionId`, restricted to `chat.userId = userId`), rebuilds them as `SessionStreamEvent`s, and runs eve's `transcriptOf(..., { maxMessages: 50 })`. Returns `{ role, text }[]`, or `undefined` for chat ids longer than 100 chars. |
| `TEXT_EVENTS` | const | Event types kept for history: `delivery.consumed`, `content.completed`, `turn.started`, `turn.settled`, `context.settled`, `session.ended` (tool output is excluded). |
| `appSession` | `AuthFn<Request>` | Route auth. Verifies the `Authorization` header with `userFromBearer`; returns `null` (not this authenticator) if absent/invalid. Extracts `/session/<id>` from the path and, in parallel, runs `assertSessionOwner` and (POST only) `overLimit(db, "agent:<userId>", 60, 60_000)`. Throws `ForbiddenError` `rate_limited` when over. Returns principal `{ authenticator: "neon-auth", principalId: user.id, principalType: "user" }`. |
| default export | `eveChannel({...})` | The channel definition: `auth` list and `onMessage` hook. |
| `auth` | config | `[appSession]`, plus eve's `localDev()` only when `K4_LOCAL_DEV_AUTH === "1"` (terminal UI). No `vercelOidc()` since the agent is self-hosted. |
| `onMessage(ctx)` | hook | Reads `ctx.eve.clientContext`. If there is no auth or the context is not a plain object, returns `{ auth }` unchanged. Otherwise destructures `model, reasoning, mode, reseed, vision, mcp, tz, ...rest` and returns: `auth.attributes` with `model` (`resolveModel`), `mode` (validated, default `"ask"`), `vision` (`findVisionModel`), `mcp` (`pickedMcp`), optional `reasoning` (`pickEffort`) and optional `tz` (`validTimezone`); a new `clientContext` string = `rest` plus `userLocalTime` when a zone is set; and `history` when a reseed produced messages. |

## How it works

1. The web app (`apps/web/src/components/chat/chat.tsx`, `saved-chat.tsx`, and `apps/web/src/features/routines/start-run.ts`) calls the agent through the Next.js `/eve` proxy with a Neon Auth bearer token and a `clientContext` object.
2. eve runs the `auth` list. `appSession` verifies the token (`packages/shared` `auth.ts`, JWKS check). If the URL targets a session, `assertSessionOwner` (`apps/ai-agent/agent/lib/owner.ts`) calls `sessionOwner`: null means a new session (allowed), a different user means `ForbiddenError`, and a lookup error also refuses. At the same time POSTs bump the per-user counter in `packages/shared` `rate-limit.ts` (DB-backed `rate_limit` table).
3. The owner lookup reads `agent_event`, which only `apps/ai-agent/agent/hooks/persist.ts` writes, keyed by session id. It deliberately does not trust the `chat` table, since a browser could store someone else's session id there. For a brand-new session with no event rows yet, it reads the first `delivery.admitted` from the eve stream.
4. For each message, `onMessage` validates the client context. If this is a new session (`ctx.eve.sessionId` empty) and `reseed` names a chat, `chatHistory` rebuilds the old conversation so eve starts the session from prior history.
5. The validated values go into the turn's auth attributes, read later by: `agent.ts` (model, reasoning, approval policy), `lib/mode.ts` (mode), `instructions/mcp.ts` (mcp, re-checked against the user's servers), `tools/read_skill_file.ts` (model vision), `tools/time.ts` (tz). Mode is kept out of the model's context; local time travels in the message's client context so the cached system prompt stays stable.

## Connections

- Imports: `@repo/shared/auth` (`userFromBearer`), `@repo/shared/mcp` (`pickedMcp`), `@repo/shared/models` (`findVisionModel`, `pickEffort`), `@repo/shared/providers` (`resolveModel`), `@repo/shared/rate-limit` (`overLimit`), `@repo/shared/schema` (`agentEvent`, `chat` tables), `@repo/shared/time` (`localTime`, `validTimezone`), `drizzle-orm`, `eve/channels/auth`, `eve/channels/eve`, `eve/client` (`transcriptOf`), `eve/server` (`sessions`), `../lib/db`, `../lib/owner`.
- Used by: eve itself (files under `agent/channels/` are compiled as channels). Callers are the web app via the `/eve/v1/*` proxy and the terminal UI (`bun run dev:tui`) with local-dev auth.
- External services: Neon Postgres (via Drizzle), Neon Auth public keys (through `userFromBearer`), eve session storage/stream.

## Tech stack

TypeScript, eve framework (channels, auth, server sessions, client transcript), Drizzle ORM on Postgres, Web `Request`/`URL`/`AbortController`, Bun/Node runtime.

## Code quality

Strengths:
- Clear security reasoning in comments: owner taken from the agent-only `agent_event` table, not the browser-writable `chat` table; failing lookups refuse (in `lib/owner.ts`).
- Owner check and rate limit run in parallel; only POSTs are counted.
- Every client-sent value is validated or normalized (mode allowlist, time-zone check, model/vision/MCP resolvers, chat id length cap); unknown modes fall back to the safest, `"ask"`.
- `chatHistory` is scoped to the caller's own chat and to text events only.
- Bounded cache, stream aborted in `finally`.

Problems seen:
- Lines 118-120: the session id is taken from the raw path and not `decodeURIComponent`-ed; harmless if eve ids never contain encoded characters, but a percent-encoded id would be looked up as-is.
- Lines 123-127: with `Promise.all`, a POST that fails the owner check still increments the caller's rate-limit counter (it is the caller's own counter, so only a minor side effect).
- Line 97: events are rebuilt with a double cast (`as unknown as SessionStreamEvent[]`) and a fake `meta.at: ""`; this depends on `transcriptOf` not reading those fields and will not be caught by the type checker if eve changes.
- Line 158-160: if the client context is missing, the turn gets no `model`/`mode` attributes at all; downstream code must default (it does, e.g. `lib/mode.ts` falls back to `"ask"`).
- Line 201: `...rest` forwards any other unvalidated client fields into the model's context as JSON (by design, but untrusted text).
- `TEXT_EVENTS` (line 103) is declared after the function that uses it; fine at runtime, slightly harder to read.

Rating: 4/5. Small, well-commented, security-minded, with careful validation; held back by the loosely typed history rebuild and minor edge cases above.

## Notes

- History reseed is capped at 50 messages (comment: summarize older ones if long chats lose context).
- The owner cache is per process; with multiple agent instances each has its own (fine, since an owner never changes).
- `localDev()` must stay opt-in (`K4_LOCAL_DEV_AUTH=1`): in `bun run dev` Next.js forwards `/eve` from all network interfaces, so enabling it would let any LAN device read sessions without a token.
- Rate limit is 60 agent POSTs per user per minute, counting messages and approvals alike.
