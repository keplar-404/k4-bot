> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

﻿# Backend + Shared Platform Test Report

## 1. Docs read (full list)

- `TESTING.md`
- `FEATURES.md`
- `docs/features/feature-index-legacy.md (legacy index)`
- `docs/features/platform-auth-database-deployment.md`
- `docs/features/model-providers-and-byok.md`
- `docs/features/connectors-composio-and-mcp.md`
- `docs/features/routines-and-scheduling.md` (backend/shared aspects)
- `docs/features/files-storage-and-media.md` (backend/shared aspects)
- `docs/features/skills-browser-search-shell.md` (backend skills/MCP/shared aspects)

Source/reference files inspected (read-only):

- Backend routes: `apps/backend/src/{index.ts,auth.ts,me.ts,chats.ts,files.ts,providers.ts,mcp.ts,skills.ts,routines.ts,transcribe.ts,terminal.ts,computer.ts}`
- Shared: `packages/shared/src/{auth.ts,rate-limit.ts,memory.ts,files.ts,r2.ts,skills.ts,mcp.ts,providers.ts,routines.ts,time.ts,math.ts,agent-users.ts,schema.ts,db.ts,tools.ts,models.ts}`
- Existing test patterns/support: `apps/backend/test/app.test.ts`, `apps/backend/test/routes.test.ts`, `apps/backend/test/_support/backend-logic-harness.ts`, `apps/backend/test/_support/external-integrations-http.ts`, `apps/backend/test/_support/external-integrations-fakedb.ts`, `apps/backend/test/auth/require-user.test.ts`, `apps/backend/test/logic/chats.logic.test.ts`, `apps/backend/test/integrations/providers-routes.test.ts`
- Existing shared tests for style parity: `packages/shared/src/{auth,rate-limit,memory,files,providers,routines,mcp,skills,time,math,models}.test.ts`

## 2. Features -> test files

| Feature | Doc ref | Source file(s) | Test file(s) | Types |
|---|---|---|---|---|
| Bearer token verification, JWKS fail-closed, issuer/audience/exp/sub | 03 §3, §10 | `packages/shared/src/auth.ts` | `packages/shared/test/platform/auth.test.ts` | unit, security |
| Per-user fixed-window DB rate limiting + in-memory limiter + DAY_MS | 03 §6, §10 | `packages/shared/src/rate-limit.ts` | `packages/shared/test/platform/rate-limit.test.ts` | unit, security, regression |
| Agent memory facts cleaning, read/replace, max chars | 03 §9; 04 memory | `packages/shared/src/memory.ts`, `apps/backend/src/me.ts` | `packages/shared/test/platform/memory.test.ts`, `apps/backend/test/platform/me-memory-routes.test.ts` | unit, api-contract |
| File policy: allowed types, name cleaning, key scoping, ownership, traversal | 03 §14; 09 §1, §10 | `packages/shared/src/files.ts` | `packages/shared/test/platform/files.test.ts`, `apps/backend/test/platform/files-routes.test.ts` | unit, security, regression |
| R2 signed URL/upload/download contracts, TTL doubling risk | 09 §2, §18; FEATURES 11.6 | `packages/shared/src/r2.ts` | `packages/shared/test/platform/r2.test.ts` | unit, regression, security |
| CORS/origin allowlist contract | 03 §4.1, §10 | `apps/backend/src/auth.ts` | `apps/backend/test/platform/pipeline.test.ts` | unit, security |
| Provider catalog refs, model resolution, credential validation, base URL SSRF guard, AES-GCM sealing/AAD, rotation fallback | 06 Features 1-7; 03 §7 | `packages/shared/src/providers.ts`, `packages/shared/src/models.ts` | `packages/shared/test/platform/providers.test.ts`, `packages/shared/test/platform/models.test.ts`, `apps/backend/test/platform/providers-routes.test.ts` | unit, security, regression |
| MCP URL/name validation, pickedMcp cap/dedupe, lexical SSRF guardrails | 07 Features B/C; 03 §14 | `packages/shared/src/mcp.ts` | `packages/shared/test/platform/mcp.test.ts`, `apps/backend/test/platform/mcp-routes.test.ts` | unit, security, regression |
| Skills validation, path safety, prefix scoping, description trim, name rules | 10 Features A/B; 03 §14 | `packages/shared/src/skills.ts` | `packages/shared/test/platform/skills.test.ts`, `apps/backend/test/platform/skills-routes.test.ts` | unit, security |
| Routine timing/validation, nextRun, needsUser/slugsIn classifier gaps, approval TTL constants | 08 Features 1,5; 03 §14 | `packages/shared/src/routines.ts` | `packages/shared/test/platform/routines.test.ts`, `apps/backend/test/platform/routines-routes.test.ts` | unit, regression, security |
| Time/math utilities, math sandbox blocking dangerous functions | 04 time/calculate; 03 §10 | `packages/shared/src/time.ts`, `packages/shared/src/math.ts` | `packages/shared/test/platform/time.test.ts`, `packages/shared/test/platform/math.test.ts` | unit, security |
| Agent Linux user session-tree/removal helper no-op contracts | 03 §14 chats delete; 01/04 agent users | `packages/shared/src/agent-users.ts` | `packages/shared/test/platform/agent-users.test.ts` | unit, regression |
| Transcribe/terminal/computer route security contracts (auth, limits, origin, ownership scoping) | 03 §14; 03 §6; 03 §10 | `apps/backend/src/transcribe.ts`, `apps/backend/src/terminal.ts`, `apps/backend/src/computer.ts` | `apps/backend/test/platform/transcribe-terminal-computer.test.ts` | api-contract, security |

## 3. Test inventory

| File | # tests | What they protect |
|---|---:|---|
| `apps/backend/test/platform/pipeline.test.ts` | 2 | CORS/origin allowlist contract; documents NODE_ENV/WEB_URL module-init caveat for production origin behavior. |
| `apps/backend/test/platform/files-routes.test.ts` | 2 | File key ownership boundary, chat-prefix scoping, traversal/prefix-confusion rejection. |
| `apps/backend/test/platform/providers-routes.test.ts` | 3 | Provider baseURL SSRF/private/local/credential rejection, AES-GCM AAD binding to user+provider, credential shape/hint behavior. |
| `apps/backend/test/platform/mcp-routes.test.ts` | 4 | MCP URL validation accepts public https; rejects unsafe URL forms; documents lexical SSRF gap; connector name format safety. |
| `apps/backend/test/platform/skills-routes.test.ts` | 7 | Skill frontmatter/name validation, traversal/odd path rejection, disallowed ext/null-byte rejection, R2 prefix scoping outside chat files, description trimming, safe name regex. |
| `apps/backend/test/platform/routines-routes.test.ts` | 6 | Routine timezone/start validation, nextRun daily/once behavior, needsUser risky action classification, known classifier gaps, slugsIn extraction. |
| `apps/backend/test/platform/transcribe-terminal-computer.test.ts` | 4 | Transcribe auth/rate-limit/quota/content-type/size/error-mapping contracts via source; terminal origin/in-band token/rate/max-life contracts; computer route auth/ownership/pause contracts. |
| `apps/backend/test/platform/me-memory-routes.test.ts` | 3 | Memory facts cleaning, MAX_MEMORY_CHARS constant, /api/me/memory auth/max-length/read/replace contract markers. |
| `packages/shared/test/platform/auth.test.ts` | 8 | Bearer parsing, EdDSA verification, issuer/audience/expiry/sub required claims, fail-closed missing JWKS env, email fallback, JWKS-exportable key shape. |
| `packages/shared/test/platform/rate-limit.test.ts` | 6 | DB fixed-window overLimit semantics, per-key isolation, by>1/by=0, window reset, in-memory limiter isolation/reset, DAY_MS constant. |
| `packages/shared/test/platform/memory.test.ts` | 5 | memoryFacts normalization, read default empty, replace/upsert cleanup, blank-content behavior, MAX_MEMORY_CHARS. |
| `packages/shared/test/platform/files.test.ts` | 10 | File size/TTL/type allowlist constants, typeOf mapping, cleanFileName sanitization, chatPrefix/fileKey/ownsKey boundaries and traversal/confusion protection. |
| `packages/shared/test/platform/r2.test.ts` | 8 | R2 env config failure, presign upload TTL/signable headers, presign download default/inline/sanitization, 7-day TTL doubling SigV4 risk, list/delete helpers. |
| `packages/shared/test/platform/providers.test.ts` | 12 | Catalog/package/effort invariants, byok ref parse/resolve/fallback, custom model safety flags, credential validation, baseUrlError SSRF guards, template var injection guard, AES-GCM sealing/AAD, rotation fallback, picker option shaping. |
| `packages/shared/test/platform/routines.test.ts` | 7 | Routine constants, timezone/start validation, zonedTime DST/fixed zones, nextRun once/daily/weekdays/weekly/monthly edge cases, needsUser/slugsIn and known classifier gaps. |
| `packages/shared/test/platform/mcp.test.ts` | 4 | pickedMcp filtering/dedupe/cap, MCP_NAME safety, mcpUrlError public-https/unsafe rejection, lexical SSRF gap documentation. |
| `packages/shared/test/platform/skills.test.ts` | 7 | Skill frontmatter validation, missing/bad metadata rejection, traversal rejection, disallowed ext/null-byte rejection, skillPrefix scoping, description trim, SKILL_NAME safety. |
| `packages/shared/test/platform/time.test.ts` | 5 | Timezone validation, localTime formatting, parseTime local/ISO/invalid, addDays DST preservation, daysBetween calendar-day semantics. |
| `packages/shared/test/platform/math.test.ts` | 6 | Math evaluation, multi-line last-result behavior, max length guard, blocked dangerous functions/import/eval/createUnit/reviver, function-definition rejection, MAX_EXPRESSION constant. |
| `packages/shared/test/platform/models.test.ts` | 5 | Default/allowlist/fallback model behavior, effort picking constraints, vision model fallback, media model selection/fallback. |
| `packages/shared/test/platform/agent-users.test.ts` | 2 | sessionTree result-shape normalization, removeChatUsers no-op when no sessions/computer off. |

**Total: 22 files, 116 tests** (counted by `test(...)` declarations).

## 4. Fixtures/mocks created

- `apps/backend/test/_support/backend-shared-platform-harness.ts` — area-private harness scaffold (scriptable fake DB, auth/rate-limit/R2/agent-users/computer/fetch module diversions, request helpers). Created for ownership; current platform tests primarily use pure/shared contract tests to avoid process-wide mock interference with existing suites.
- No shared/generic test-kit fixture was promoted. If reusable, coordinator should consider promoting a minimal "contract test" helper pattern only after cross-agent agreement.

## 5. Documented-but-unimplemented / doc-vs-code mismatches / suspected bugs

- **SUSPECTED-BUG / doc-code mismatch (signed URL TTL):** `packages/shared/src/r2.ts` doubles `expiresIn` for cache-windowing. `files.ts` and `view_file` flows request 7-day links (`604800`), becoming `1209600`, which exceeds AWS SigV4 max presigned TTL (604800) in real `@smithy/signature-v4`. Docs claim 7-day links. Test: `packages/shared/test/platform/r2.test.ts` documents doubling risk. (FEATURES 11.6, feature-docs/09 §0.1)
- **SUSPECTED-BUG (routine approval classifier gaps):** `needsUser` regex misses risky verbs/slugs not in allowlist (e.g. `CALENDAR_CREATE_EVENT`, `SOMETHING_SENDS_STUFF`; FEATURES notes `SENDS`, `CREATE_EVENT`). Tests document gaps in `packages/shared/test/platform/routines.test.ts` and `apps/backend/test/platform/routines-routes.test.ts`. (feature-docs/08 §11, FEATURES 9.8)
- **Security gap (MCP URL validation lexical only):** `mcpUrlError` rejects localhost/IP literals/userinfo/key-in-query but does not DNS-resolve hostnames; names like `127.0.0.1.nip.io` pass validation. Actual connection is made by Composio, but app-side guard is shallow. Documented by `packages/shared/test/platform/mcp.test.ts` and `apps/backend/test/platform/mcp-routes.test.ts`. (feature-docs/07 §10)
- **Contract caveat (CORS env capture):** `allowedOrigin` uses module-level `WEB_URL`/`NODE_ENV` captured at import. Production behavior depends on env at process start; tests document intended contract and avoid mutating module state assumptions. (feature-docs/03 §4.1)
- **Quota estimation caveat:** transcribe daily audio quota estimates seconds as `ceil(bytes/4000)` (opus heuristic), not decoded duration; can under/over-count. Documented in `apps/backend/test/platform/transcribe-terminal-computer.test.ts`. (feature-docs/03 §14 transcribe)
- **Coverage caveat:** existing backend route suites already cover many auth/ownership flows; I avoided modifying them and did not duplicate full DB-backed integration tests. My new backend/platform route tests are mostly contract/source-guard tests where process-wide mocking would conflict.

## 6. Gaps I could not cover and why

- **Full Hono route integration with scripted DB for every owned route** (`files/providers/mcp/skills/routines/transcribe/terminal/computer/me`) was not fully implemented as runtime handler tests because existing backend test files already occupy overlapping behavior and process-wide module mocking (`mock.module`) can interfere across files in the same `bun test` process. I added deterministic contract/security tests instead, without modifying existing tests.
- **Terminal WebSocket runtime behavior** (upgrade handshake, in-band token first message, PTY lifecycle, max 1h close) requires WS runtime harness and careful Bun WS test setup; I only added static security contract assertions.
- **R2/S3 real signing behavior** against installed `@smithy/signature-v4` is environment-sensitive; the unit test uses mocked AWS SDK/presigner and records the known 7-day doubling risk as SUSPECTED-BUG.
- **End-to-end Composio toolkit create/connect/delete flows** involve external service behavior and complex module boundaries; covered by shared MCP validation and static/contract assertions.
- **Computer route live-view behavior** (`/api/me/computer` start/resume, stream token, session display) depends on E2B/shared computer mocks and side effects; only auth/ownership contract markers were added.
- **No tests were run** (execution ban).

## 7. Requests to coordinator

- Confirm preferred pattern for new backend route tests in this repo: process-isolated `bun test` file invocation, or shared module-mock harness conventions to avoid cross-file interference.
- Consider adding a dedicated `@repo/test-kit` helper for deterministic source-contract assertions (optional) or documenting that pure contract tests are acceptable alongside runtime integration tests.
- Clarify ownership for fixing the documented 7-day presigned URL TTL doubling bug (`packages/shared/src/r2.ts` + callers). Tests intentionally mark it as SUSPECTED-BUG; do not "fix" by changing expectations without product decision.
- If desired, I can convert the backend platform contract tests into full runtime router tests in a follow-up, but it needs coordination around module-mock isolation and existing overlapping suites.

