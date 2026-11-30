# Integrations

## Overview

K4 integrates with external services for auth, persistence, file storage, computer sandboxes, model inference, web search, and third-party app/connectors.

## Integration Matrix

| Integration | Used by | Purpose | Code/config anchors | Status | Caveats |
|---|---|---|---|---|---|
| Neon Auth | web, backend, ai-agent | User identity, session/JWT/JWKS | `apps/web/src/lib/auth*`, `packages/shared/src/auth.ts`, backend/agent auth checks | Implemented | Auth internals/policies managed by Neon; app has no user table. |
| Neon Postgres | backend, ai-agent, shared | App data persistence | `packages/shared/src/schema.ts`, `apps/backend/src/db`, `apps/backend/drizzle/*` | Implemented | User isolation enforced in app queries. |
| Cloudflare R2 (S3 API) | backend, ai-agent, shared | File/object storage, signed URLs | `packages/shared/src/r2.ts`, `apps/backend/src/files.ts`, `agent/lib/files.ts` | Implemented | Signed URL TTL doubling/sigv4 7-day limit suspected bug. |
| E2B Desktop | backend, ai-agent, shared | Per-user cloud computer, live view, PTY/commands | `packages/shared/src/computer.ts`, `apps/backend/src/computer.ts`, `apps/backend/src/terminal.ts`, `agent/lib/computer.ts` | Implemented (env-dependent) | Timeout double-run suspected; sandbox lifecycle edge cases; plan/infra limits. |
| OpenRouter | ai-agent, backend (transcribe) | Default model inference, media/transcription routes as configured | `apps/ai-agent/agent/agent.ts`, `agent/lib/media.ts`, `apps/backend/src/transcribe.ts` | Implemented | Model availability/pricing/rate limits external; key required. |
| BYOK providers | web, backend, ai-agent, shared | User-provided model/provider credentials | `apps/backend/src/providers.ts`, `packages/shared/src/providers.ts`, `agent/lib/providers.ts` | Implemented | Secrets sealed; SSRF/URL validation must be careful; DNS-rebinding caveat noted. |
| Composio | backend, ai-agent | Connected apps catalog/actions, custom MCP toolkit hosting | `apps/backend/src/me.ts`, `apps/backend/src/mcp.ts`, `agent/connections/apps.ts`, `agent/tools/use_connector.ts` | Implemented | Project-wide custom toolkit behavior on free plan; external API behavior/rate limits. |
| Firecrawl | ai-agent | Web search (`web_search` replaces eve's built-in; `web_fetch` is eve's) | `agent/tools/web_search.ts` | Implemented (key-dependent) | External API availability/quotas; content untrusted. |

## Environment Variables (Names Only)

Do not document secret values. Names observed in code include (tests also read `TEST_DATABASE_URL`, see [../testing/README.md](../testing/README.md)):

- **Neon/Auth/DB:** `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AUTH_JWKS_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`
- **Web/API:** `WEB_URL`, `NEXT_PUBLIC_API_URL`, `PORT`, `EVE_URL`
- **Providers/models:** `OPENROUTER_API_KEY`, `PROVIDER_KEY_SECRET`, `PROVIDER_KEY_SECRET_PREVIOUS`
- **Storage:** `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`
- **Computer:** `E2B_API_KEY` (not referenced in TS source; present in the apps' `.env` and read by the E2B SDK - not verified)
- **Connectors/search:** `COMPOSIO_API_KEY`, `FIRECRAWL_API_KEY`
- **Local dev:** `K4_LOCAL_DEV_AUTH` (set to `1` by `ai-agent`'s `dev:tui` script; enables a local dev auth in `channels/eve.ts`)

Verify exact required sets in app/package env usage before deployment.

## Security Considerations

- **Secrets:** provider keys sealed at rest; never expose raw values to client/logs/docs.
- **SSRF:** MCP and custom provider base URL validation is security-sensitive; lexical checks may miss DNS rebinding.
- **Untrusted content:** web search, connector responses, files, and tool outputs can contain prompt injection.
- **Ownership:** all external resource operations must map back to authenticated user/resource ownership.
- **Least privilege:** terminal/computer/connectors are high-impact; preserve approval/gating behavior.
