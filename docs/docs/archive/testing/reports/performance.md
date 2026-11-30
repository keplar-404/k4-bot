> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

﻿# Performance agent report

Nothing was executed. All files written, none run.

## 1. Docs read
Fully: TESTING.md, docs/features/feature-index-legacy.md, platform-auth-database-deployment.md, agent-core-chat-runtime.md, routines-scheduling.md. Source read: split-turn.ts (+ its test), rate-limit.ts, math.ts, routines.ts (nextRun/needsUser/zonedTime), skills.ts, providers.ts (catalog/parseRef), models.ts, files.ts, memory.ts, agent-users.ts, page-text.ts, chat-cache.ts, test-kit env/factories. NOT read in full (context budget): feature-docs/05, 09 and docs/audits/* (former audit-reports); only grep-level performance findings were used (backend audit F-11 unbounded rate_limit/app_cache/agent_event growth; no pagination on GET /api/chats and /:id; WEB audit finding 4: chat-cache opens a new IndexedDB connection per operation).

## 2. Features -> test files
| Feature | Doc | Source | Test | Type |
|---|---|---|---|---|
| splitTurn/startOrder long turns | 04, 05 | web/chat/split-turn.ts | perf/split-turn.test.ts | perf |
| Rate limiting (memory + DB path) | 03 §6 | shared/rate-limit.ts | perf/rate-limit.test.ts | perf, memory |
| Routine next-run, gate | 08 §1, §5 | shared/routines.ts | perf/routines.test.ts | perf |
| calculate, page-text, memory, catalog, sealing, file keys, sessionTree | 04, 06, 09 | shared/*, ai-agent page-text | perf/pure-hot-paths.test.ts | perf, memory |
| Skill upload, zip bomb | 10, 09 | shared/skills.ts | perf/skills-zip.test.ts | perf, memory |
| Chat cache, event parsing | 05, 04 | web/lib/chat-cache.ts | perf/chat-cache-events.test.ts | perf |
| HTTP load | 03, 04, 09 | backend | perf/k6/{chats,me,files,rate-limit}.js (+lib.js) | load (manual) |

## 3. Inventory
split-turn 7 tests; rate-limit 7; routines 11; pure-hot-paths 21; skills-zip 10; chat-cache-events 9 (total about 65). Each asserts both a time/size budget and a correctness property (exact counts, bounded memory, preview/problem results). README.md holds run instructions and the budgets table.

## 4. Fixtures/mocks
`perf/_support/perf-helpers.ts` (timed, median, heapGrowth, ms with PERF_BUDGET_SCALE). Fake Db for overLimit and sessionTree/findSkills query capture; `mock.module("@/lib/api")` for chat-cache.

## 5. Mismatches / suspected bugs
- SUSPECTED-BUG (perf): `checkChat` iterates all memoized checks on every call (O(n) per call, O(n^2) total); test uses 5k chats with a loose 3 s budget.
- `overLimit` rate_limit rows never deleted (audit F-11); not benchmarkable without a DB.
- GET /api/chats/:id returns all events with no limit; only k6/real DB can show it.
- Not verified: GET /api/chats response shape (k6 chats.js assumes a JSON array; adjust if it is `{chats: []}`).

## 6. Gaps
No real-DB benchmarks (overLimit SQL, chat events query, recursive CTE execution); eve streaming/SSE client, owner-cache and helper-slot state (need eve runtime); persist hook batching (module state inside eve hook, not importable cheaply); web-chat-ui-shell.md/files-storage-media.md not fully read. Timings are unvalidated guesses, budgets may need tuning on first run.

## 7. Requests to coordinator
- Add `@repo/shared`-free deps to packages/qa/package.json devDependencies: `fflate`, `drizzle-orm`, `eve` (type-only, web split-turn), `@repo/test-kit` already present; imports currently rely on workspace hoisting. Also confirm bun resolves the `@/` alias for apps/web files imported from packages/qa (chat-cache-events.test.ts); if not, move that file to apps/web/test.
- `bun run test:perf` in packages/qa runs `bun test perf` (matches the new files).
- Optional: add `test:perf` to the root scripts.


