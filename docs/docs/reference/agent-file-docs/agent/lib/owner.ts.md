# apps/ai-agent/agent/lib/owner.ts

A tiny guard that checks a signed-in user owns the agent conversation (eve session) they are trying to reach. eve has no per-session access list, so this function is the only thing stopping one user from reading or posting into another user's conversation.

## Features

- **Chat with the agent / conversation privacy**: keeps each user's conversations private to them on the web channel.
- **Authentication (Neon Auth)**: the second step after the bearer token is verified, turning "who are you" into "may you touch this session".

## What's inside

### `assertSessionOwner(lookup, userId): Promise<void>`

- **Inputs**
  - `lookup: () => Promise<string | null>`: a function that returns the user id that owns the session, or `null` if the session has no recorded owner yet (a brand-new session).
  - `userId: string`: the id of the user making the request.
- **Output**: resolves with nothing when access is allowed.
- **Throws** `ForbiddenError` (from `eve/channels/auth`):
  - "Cannot verify who owns this conversation." if `lookup` throws (fail closed).
  - "This conversation belongs to another user." if the owner is known and is not `userId`.
- **Allows** when the owner equals `userId`, or when the owner is `null` (new session).

## How it works

1. `apps/ai-agent/agent/channels/eve.ts` (`appSession` auth function, line 124) verifies the Neon Auth bearer token, pulls the session id out of the `/session/<id>` URL path, and calls `assertSessionOwner(() => sessionOwner(sessionId), user.id)`. This runs in parallel with the per-user rate-limit check.
2. `sessionOwner` (in `eve.ts`) reads an in-memory cache, then the `agent_event` table (first row with a `user_id` for that session), then falls back to reading the session stream.
3. `assertSessionOwner` awaits the lookup inside `try/catch`. Any error becomes a `ForbiddenError`, so a database outage denies access instead of granting it.
4. If the returned owner is non-null and differs from the caller, it throws `ForbiddenError`. Otherwise it returns and eve continues handling the request.

The lookup is passed as a function (rather than a value) so its errors can be caught here and so the function does not need a database.

## Connections

- **Imports**: `ForbiddenError` from `eve/channels/auth`.
- **Used by**: `apps/ai-agent/agent/channels/eve.ts`.
- **External services**: none directly; the injected lookup hits Neon Postgres (via Drizzle) in production.

## Tech stack

TypeScript, async/await, eve framework channel auth errors. Runs in the eve agent runtime (Bun / Node).

## Code quality

**Strengths**
- Very small, single-purpose, and pure apart from the injected lookup.
- Fails closed on lookup errors (lines 10-16).
- Clear comments explain why the check exists and why new sessions pass.
- Generic error messages that do not leak the real owner's id.

**Problems**
- No bugs in this file itself.
- Design point, line 17: a `null` owner lets anyone through. Ownership is only established once `agent_event` rows (or stream data) exist for the session, so during the window before the first event is persisted, any authenticated user who knows or guesses the session id can act on it. Session ids are presumably random, so the risk is low, but the "first writer becomes owner" model depends on that.

**Rating: 5/5**. It does one job correctly, fails safe.

## Notes

- Correctness depends entirely on the `lookup` supplied by the caller; `sessionOwner` in `eve.ts` caches owners in memory (max 10,000 entries), so a cached owner never changes for the process lifetime.
- Only requests whose URL contains `/session/<id>` are checked; routes without a session id skip this guard.
