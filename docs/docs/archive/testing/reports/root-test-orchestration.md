> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

﻿# Root Test Orchestration Report

Status: configuration/documentation only. **No tests, builds, lint, coverage, or Turbo test tasks were executed.**

## Deliverables

- Updated `package.json` with root category scripts and `test:all`.
- Updated `turbo.json` with category task definitions (`cache:false`).
- Updated workspace scripts in `apps/backend/package.json`, `apps/ai-agent/package.json`, `apps/web/package.json`, `packages/shared/package.json`, `packages/test-kit/package.json`, `packages/e2e/package.json`, `packages/qa/package.json`.
- Added `docs/testing/testing-commands.md` with command mapping and execution requirements.

## Root command to category mapping

| Command | Category | Orchestration |
|---|---|---|
| `bun run test:all` | Full suite | Sequential: unit -> integration -> api -> agent-guardrails -> security -> performance -> regression -> e2e |
| `bun run test:unit` | Unit | `turbo run test:unit` |
| `bun run test:integration` | Integration | `turbo run test:integration` |
| `bun run test:api` | API | `turbo run test:api` |
| `bun run test:e2e` | E2E/browser | `turbo run test:e2e --filter=@repo/e2e` |
| `bun run test:security` | Security | `turbo run test:security` |
| `bun run test:performance` | Performance | `turbo run test:perf` |
| `bun run test:regression` | Regression | `turbo run test:regression` |
| `bun run test:agent-guardrails` | AI agent/guardrails | `turbo run test:agent-guardrails` |
| `bun run test:coverage` | Coverage | `turbo run test:coverage` |

## Deduplication decisions

- `test:all` does not invoke `turbo run test` to avoid category overlap.
- QA security files split by category: `authz-and-idor`, `rate-limit-and-file-scope`, `ssrf-and-secrets` => `test:security`; `agent-permissions-and-limits`, `prompt-injection-and-gates`, `terminal-and-computer-boundaries` => `test:agent-guardrails`.
- AI agent guardrails run approval/policy/plan/mode tests; full `test/security*` runs in security category to avoid duplicate execution.
- Shared package unit excludes security/regression-focused files that are run by those categories.
- Web unit excludes auth-client/api tests, which run under web security.

## Cache / environment notes

- All test tasks `cache:false` due to env/DB/network/time/filesystem/browser variability.
- E2E requires `E2E_BASE_URL` (+ auth fixtures/API URL as needed); Playwright browsers installed before run.
- Backend integration includes `routes.test.ts`, which is `skipIf(!TEST_DATABASE_URL)`; provide throwaway `TEST_DATABASE_URL` for full DB integration.
- E2B/R2/Composio/OpenRouter/Firecrawl/Neon credentials required only for suites hitting those services; many existing suites use fakes/contracts.
- Coverage is configured where Bun supports it; Playwright E2E coverage is not configured.

## Remaining gaps

- Some suites are env-gated/contract-heavy by design; `test:all` will report skips/failures depending on missing environment.
- `mock.module` process-wide isolation in existing suites may require isolated process execution strategy.
- `test`/`test:ci` remain aggregate and may overlap categories; canonical full run is `test:all`.
