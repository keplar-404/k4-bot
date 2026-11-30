> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

﻿# user-management test report

Nothing was executed (EXECUTION BAN). All tests are unrun.

## 1. Docs read
- TESTING.md (full); docs/features/feature-index-legacy.md (full); docs/features/platform-auth-database-deployment.md (full, 932 lines in prior location).
- docs/features/agent-core-chat-runtime.md: grep-level on memory/profile sections (Feature 9, approval and Plan-mode lines), not the whole file.
- docs/features/model-providers-byok.md: grep-level on per-user/user_id/sealing/resolution sections, not the whole file.
- Source: apps/backend/src/me.ts, packages/shared/src/memory.ts, apps/ai-agent/agent/memory/profile.ts, agent/lib/db.ts, agent/lib/mode.ts, routines.ts/skills.ts/files.ts route shapes, shared ownsKey, existing memory.test.ts, routes.test.ts, app.test.ts, test-kit.

## Organization / multi-tenant model: ABSENT (stated explicitly)
Doc 03 §0/§9/§12 and the source confirm: no organization, team, workspace, role, invite, or member concept; no user table in the app schema (users live in Neon Auth's `neon_auth` schema); no `/api/orgs|teams|users|admin`, no profile/usage/account-deletion endpoint under `/api/me`. The only tenant boundary is `user_id` (a plain text column, no FK, no RLS) filtered by convention. Tests therefore cover per-user isolation and assert that org/account endpoints do not exist.

## 2. Features to test files
| Feature | Doc | Source | Test file | Types |
|---|---|---|---|---|
| Memory store (read/replace/facts) | 03 §9, 04 F9 | shared/src/memory.ts | packages/shared/test/users/memory-store.test.ts | unit |
| Agent memory provider (recall, update tool, approval, Plan) | 04 F9 | ai-agent/agent/memory/profile.ts | apps/ai-agent/test/users/profile-memory.test.ts | unit/security |
| Auth boundary on all user routes, spoof headers, absent org/account endpoints, CORS | 03 §3-4, §9, §14 | backend index.ts, auth.ts, me.ts | apps/backend/test/users/auth-boundary.test.ts | api/security |
| Tenant-isolation matrix (chats, memory, providers, routines, skills, files, tokens, rate-limit keys) | 03 §5, §12, §14; 06 | backend routes | apps/backend/test/users/data-isolation.test.ts (needs TEST_DATABASE_URL) | integration/security |
| File key ownership | 03 §5 | shared/src/files.ts | packages/shared/test/users/key-ownership.test.ts | unit/security |

## 3. Inventory
- memory-store.test.ts: 16 tests; facts splitting/CRLF/blank, read scoping with bound params, upsert per user, clear, idempotence, no truncation.
- profile-memory.test.ts: 19 tests; recall scoping per principal, empty/blank, non-neon-auth null, Plan mode, update tool availability, always-approval, 8000 schema, write target.
- auth-boundary.test.ts: ~63 tests (32 route 401s, bad credentials, spoof headers/query/body, absent endpoints, validation-after-auth, 413, CORS).
- data-isolation.test.ts: 21 DB-gated tests across the matrix; skipped without TEST_DATABASE_URL.
- key-ownership.test.ts: 9 tests.

## 4. Fixtures/mocks created
- packages/shared/test/_support/user-management-memory-db.ts: fake Drizzle chain for agent_memory that renders WHERE via PgDialect to assert user-scoped bound params. Imported by relative path from the ai-agent test (promotion to test-kit suggested).

## 5. Doc-vs-code / suspected bugs
- SUSPECTED-BUG candidate: chat PATCH lets a user attach another user's session id to their own chat (doc 03 §8); data-isolation test only asserts no event leakage since the exact outcome (409/500/200) is unknown without running.
- No account deletion / data export / profile endpoints (doc-confirmed); user data lingers after Neon Auth account deletion (no cleanup path). Not testable.
- Memory cap is enforced only by route/tool schema, not by `replaceMemory` or the DB (test documents it).
- `agent_event` rows with null `user_id` are neither listed nor deleted (doc 04) and no test covers it.
- Anonymous requests to nonexistent `/api/me/*` paths may return 401 or 404 depending on Hono sub-router middleware; tests accept either.

## 6. Gaps
- Running real isolation needs a DB; user_mcp and user_skill positive-path isolation (needs R2/Composio fakes) not covered; GET /api/me/apps and computer routes need Composio/E2B mocks (other agents).
- Settings UI (Account/Memory tabs) belongs to the web agent.
- `appUserId` real implementation not tested here because profile-memory.test.ts mocks `lib/db` process-wide.

## 7. Requests to coordinator
- `mock.module` in profile-memory.test.ts (eve/memory, eve/memory/scope, eve/tools, eve/tools/approval, agent/lib/db) is process-global in bun and could leak into other ai-agent test files in the same run; if conflicts appear, run `apps/ai-agent/test/users` as a separate bun process.
- Consider promoting `fakeMemoryDb` to test-kit.
- Verify `jose` accepts `setExpirationTime("-1m")` (used for the expired token test) and that `decryptKey` is exported from `@repo/shared/providers` (per doc 03 §7).


