# Security Overview

A map of K4's security controls, with pointers to the detailed docs. Each row was read from code (verified 2026-11-29). This is a documentation index, not a security review: nothing here claims the controls are free of bugs. Known suspected issues are listed at the end.

## Identity and access

| Control | Behavior | Where |
|---|---|---|
| Sign-in | Neon Auth (Managed Better Auth); the app has no user table. | [platform-auth-database-deployment.md](../features/platform-auth-database-deployment.md) |
| API auth | `requireUser` verifies the `Authorization: Bearer` JWT (`userFromBearer`, required claims `exp` and `sub`); 401 otherwise. | `apps/backend/src/auth.ts`, `packages/shared/src/auth.ts` |
| Agent auth | The eve channel authenticates the same bearer token, checks session ownership and validates per-message `clientContext`. | `apps/ai-agent/agent/channels/eve.ts`, `lib/owner.ts` |
| Data ownership | Every app table has `user_id`; queries filter by it. File keys are user-scoped (`ownsKey`). | [database-architecture.md](./database-architecture.md) |
| CORS / terminal origin | `allowedOrigin`: only `WEB_URL` in production; any localhost origin in development. Also used to reject cross-site WebSocket hijacking on the terminal. | `apps/backend/src/auth.ts` |

## Request hardening (backend)

- `secureHeaders()`, request ids and logging on every request (`apps/backend/src/index.ts`).
- Body limit 64 KB by default; 11 MB for `POST /api/me/skills`; none for `/api/transcribe` (which enforces its own 1 MB audio limit).
- Validation errors return only `{error: "Invalid request.", fields}`, not zod's full error.
- Global `onError` returns a JSON 500.
- CORS preflight cached for 2 hours.

## Secrets

- BYOK provider keys are sealed with AES-GCM; `PROVIDER_KEY_SECRET_PREVIOUS` supports key rotation, and `bun run providers:reseal` (in `apps/backend`) re-seals stored keys. See [model-providers-byok.md](../features/model-providers-byok.md).
- Custom provider base URLs go through an SSRF guard (`isPublicHost`, `publicFetch`, `publicLookup` in `apps/ai-agent/agent/lib/providers.ts`).
- `.env` files are gitignored (`apps/ai-agent/.gitignore`, `apps/backend/.gitignore`); none are tracked.

## Agent and computer isolation

- Each chat gets its own Linux user on the user's E2B computer; sudo is limited to `k4-install`, and network rules are set in the computer template. See [e2b-computer-infrastructure.md](../features/e2b-computer-infrastructure.md).
- Terminal and desktop streams use short-lived tokens (stream token expires after 15 minutes); the terminal sends its token in the first message, not the URL, and a shell lasts at most 1 hour.
- Ask / Plan / Full modes gate tools; Plan mode hides write tools. In routine runs the routine gate runs first and forces risky actions into user-approved drafts (`request_approval`). See [agent-core-chat-runtime.md](../features/agent-core-chat-runtime.md) and [routines-scheduling.md](../features/routines-scheduling.md).
- Web pages, files, transcripts and connector output are treated as untrusted data in tool descriptions and instructions.
- Model-written HTML (visual replays, any `.html` file) runs only in `<iframe sandbox srcdoc>` without `allow-same-origin`, under a no-network CSP, with scripts only on desktop Chromium and an 8 s watchdog. The backend never signs HTML for inline display. See `files-storage-media.md` §13a.

## Rate limits

Limits are per user, except speech-to-text, which also has one global cap (`stt:all`, 60/min). `overLimit` is a fixed-window counter in the shared `rate_limit` table; `overLimitInMemory` counts in process memory on one instance.

| Limit | Value | Counter | Source |
|---|---|---|---|
| Chat sends to the agent | 60 / minute (POSTs only) | DB | `agent/channels/eve.ts` |
| API reads (GET/HEAD) | 240 / minute | memory (per instance) | `backend/src/auth.ts` |
| API writes | 60 / minute | DB | `backend/src/auth.ts` |
| Terminal opens | 10 / minute | DB | `backend/src/terminal.ts` |
| App connect / disconnect | 10 / minute (shared `apps-change` key) | DB | `backend/src/me.ts`, `mcp.ts` |
| Add custom connector | 10 / hour | DB | `backend/src/mcp.ts` |
| Save provider key | 20 / hour | DB | `backend/src/providers.ts` |
| Skill uploads | 20 / hour | DB | `backend/src/skills.ts` |
| Routine test runs | 10 / hour | DB | `backend/src/routines.ts` |
| Speech-to-text | 30 minutes of audio / day | DB | `backend/src/transcribe.ts` |
| Media per day | 20 images, 3 videos, 10 music, 30 min speech, 60 min transcription | DB | `agent/lib/media.ts` |

Other caps: at most 60 provider keys per user, 10 routines per user, 20 pending approval drafts per run, 5 concurrent helper sub-agents per chat.

## Known weaknesses (from the docs, not re-tested)

- The in-memory read limit is per instance, so the real limit is 240 x instances.
- There is a per-chat spend guard but no per-user spend limit; a user can open many chats.
- Signed R2 download URL TTL is doubled and can exceed the SigV4 7-day maximum (suspected bug; [files-storage-media.md](../features/files-storage-media.md)).
- The routine gate's `needsUser` regex misses some risky verbs (suspected bug; [routines-scheduling.md](../features/routines-scheduling.md)).
- An E2B command timeout retry can run a side-effecting command twice (suspected bug; [e2b-computer-infrastructure.md](../features/e2b-computer-infrastructure.md)).

## Not verifiable from this repository

Neon Auth internals (token lifetime, password policy, trusted origins), R2 bucket access rules and CORS, E2B platform behavior, eve internals and Composio behavior (for example whether it blocks private addresses).
