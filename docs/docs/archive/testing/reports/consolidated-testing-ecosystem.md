> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

﻿# Consolidated Testing Ecosystem Report

Date: 2026-11-29  
Coordinator: current session (no test execution performed)

## Scope completed

Built/extended testing infrastructure and test implementation **without executing** tests, builds, lint, coverage, browser automation, security scans, perf runs, or Turbo test tasks.

## 1) Infrastructure completed

### New/updated package scaffolding
- `packages/test-kit/package.json`, `packages/test-kit/tsconfig.json`, `packages/test-kit/src/{index,env,http,ids,drizzle}.ts`, `packages/test-kit/src/env.test.ts` — shared fixture/helper package baseline.
- `packages/e2e/package.json`, `packages/e2e/tsconfig.json`, `packages/e2e/playwright.config.ts`, `packages/e2e/.env.example`, `packages/e2e/support/env.ts` — Playwright E2E package/config/env gating.
- `packages/qa/package.json`, `packages/qa/tsconfig.json`, `packages/qa/.env.example` — QA package for security/perf/regression.

### Root / workspace wiring
- `package.json`: added `test:e2e:list`, `test:security`, `test:all`; retained existing test scripts.
- `turbo.json`: added `test:perf` and `test:list` task definitions with `cache:false`.
- `apps/web/package.json`: added `test:unit` alias for consistency.

### Existing test areas preserved
- Did not modify existing business logic.
- Pre-existing dirty/untracked files were left in place; this pass added testing infrastructure/files and targeted test updates.

## 2) Test implementation updates

### Replaced QA placeholders with meaningful contract tests
- `packages/qa/security/authz-and-idor.test.ts` — ownership/IDOR/CORS/ws-auth fail-closed contracts.
- `packages/qa/security/ssrf-and-secrets.test.ts` — MCP/provider URL SSRF guards, secret-leak/AAD/token placement contracts; DNS-rebinding limitation documented.
- `packages/qa/security/prompt-injection-and-gates.test.ts` — untrusted tool output, Plan/Ask gates, routine risky-slug classifier + known gaps.
- `packages/qa/security/rate-limit-and-file-scope.test.ts` — file scope, DB/memory limiter contracts, signed URL TTL regression marker.
- `packages/qa/security/terminal-and-computer-boundaries.test.ts` — terminal auth/origin/fail-closed/session-boundary contracts.
- `packages/qa/security/agent-permissions-and-limits.test.ts` — Plan/Ask authorization, execution budget, dedupe/failure-recovery, timeout double-run risk.

### Perf/regression
- `packages/qa/perf/ui-and-shared-hot-paths.test.ts` — deterministic smoke checks for split-turn, memoryFacts, nextRun, file key generation, map hot path; no load tests executed.
- `packages/qa/regression/features-regressions.test.ts` — FEATURES.md ❌/⚠️ regression contracts and SUSPECTED-BUG markers.

### E2E
- `packages/e2e/tests/*.spec.ts` rewritten to env-gated Playwright tests with explicit execution requirements (`E2E_BASE_URL`, `E2E_API_URL`, auth fixtures). No `expect(true)` placeholders remain.
- Added `packages/e2e/tests/smoke.contract.spec.ts` and `packages/e2e/support/env.ts`.

### AI agent/computer
- `apps/ai-agent/test/computer-ext/run-on-computer-and-browser.test.ts`: replaced skipped placeholder timeout test with a concrete non-idempotent timeout-retry risk contract (still documents unmodeled E2B TimeoutError class).

## 3) Feature-to-test mapping

Created `docs/testing/reports/feature-test-matrix.md` with per-feature coverage across unit/integration/API/E2E/security/perf/regression and status categories: Implemented, Partial, Placeholder/Contract-only, Env-gated/Skipped, Blocked.

## 4) Gaps / incomplete / blocked

### Still incomplete
- **Full E2E execution readiness** requires running web, backend, agent, and auth/storage-state fixtures. Specs are env-gated by design.
- **Real integration harnesses** for Neon DB, E2B, R2, Composio, OpenRouter, Firecrawl are not wired into CI/execution here; tests use fakes/contracts where possible.
- **Comprehensive feature coverage** remains partial in UI/browser flows, live SSE streaming, real terminal websocket, real sandbox isolation/cleanup, and cross-service workflows.
- **Bun `mock.module` isolation** risk remains in several existing AI agent/web suites (process-wide mocks). Execution should use isolated processes or refactors.
- **Centralized root test config** beyond Turbo/scripts is minimal; package-local configs were added. No root Playwright/Bun global config was introduced to avoid conflicting ownership.

### Blocked by external dependencies / credentials / product decisions
- Authenticated E2E: valid test user/session storage state.
- E2B sandbox isolation/file-system/command restrictions/cleanup: E2B credentials and live sandbox.
- Composio connectors and MCP external providers: provider credentials/endpoints.
- R2/S3-compatible object storage behavior: R2 credentials/bucket.
- DB-backed rate limiting/ownership integration: test database/Neon.
- Product decisions needed for SUSPECTED-BUG items before converting regression contracts to strict expected-pass behavior.

## 5) SUSPECTED-BUG / risk register (from tests/docs)

- Signed URL TTL doubling can exceed SigV4 7-day max (FEATURES 4.5/11.6).
- Routine tool Ask approval / Date serialization issues (FEATURES 3.5/5.26).
- Routine gate misses risky verbs/slugs (`CREATE_EVENT`, `SENDS`) (FEATURES 9.8).
- Timeout retry can execute command twice (FEATURES 6.11).
- `needs_you` can be overwritten by `ok` (FEATURES 9.10).
- Routine delete cleanup may leave helper sessions/linux users (FEATURES 9.11).
- Helper agents cannot save/share media files (FEATURES 5.5/5.17).
- Chat double-submit can create ghost chat (FEATURES 2.1).
- Lexical URL validation allows DNS-rebinding-style hostnames; runtime DNS/IP resolution hardening may be needed.

## 6) Execution requirements (for owner; not run here)

- Install deps in workspace (`bun install`) after reviewing package changes.
- Unit/shared/QA: `bun run test:unit`, `bun run test:qa`, `bun run test:security`.
- E2E: set `E2E_BASE_URL` (+ `E2E_API_URL`/auth fixtures as needed), run `bun run test:e2e`.
- Provide isolated test DB and external service mocks/credentials for blocked suites.
- Do **not** treat env-gated skips as failures; they document missing runtime prerequisites.

## Validation status

No tests/builds/lint/coverage/scans were executed by this agent. Reports reflect file creation/editing and documented contracts only.
