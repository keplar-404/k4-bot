> **Archived 2026-11-29.** Describes a test setup (`packages/test-kit`, `packages/e2e`, `packages/qa`, root `test:*` scripts, `*.test.ts` files) that is no longer in the repository. Kept for history only.

# Testing Command Orchestration (Root)

This repository uses **Turborepo** to orchestrate package/app test scripts and **root Bun scripts** as the single operator entry point. No test commands were executed by the agent; this is configuration/documentation only.

## Primary entry point

```bash
bun run test:all
```

`test:all` runs categories sequentially from root to avoid duplicate execution and to make failures easier to attribute:

1. `test:unit`
2. `test:integration`
3. `test:api`
4. `test:agent-guardrails`
5. `test:security`
6. `test:performance`
7. `test:regression`
8. `test:e2e`

## Root command mapping

| Root command | Orchestrator | What it runs | Notes |
|---|---|---|---|
| `bun run test` | `turbo run test` | All workspace `test` scripts (package default suites). | Legacy/aggregate; may overlap with category commands. Not used by `test:all`. |
| `bun run test:all` | sequential root script | All categories in order above. | **Single reliable full-suite entry point.** |
| `bun run test:unit` | `turbo run test:unit` | Unit/isolated contract tests in workspaces that define `test:unit`. | Deterministic/local-focused where possible. |
| `bun run test:integration` | `turbo run test:integration` | Integration tests (DB/app wiring/fakes/components) per workspace. | May require env/DB depending on suite; caching disabled. |
| `bun run test:api` | `turbo run test:api` | Backend HTTP/API route contract tests; other workspaces echo when not applicable. | Backend API ownership lives in `apps/backend`. |
| `bun run test:e2e` | `turbo run test:e2e --filter=@repo/e2e` | Playwright E2E package only. | Requires running app/backend/fixtures; env-gated. |
| `bun run test:e2e:list` | `turbo run test:list --filter=@repo/e2e` | Playwright test list. | Discovery only. |
| `bun run test:security` | `turbo run test:security` | Security suites across apps/packages and `@repo/qa` security (non-guardrail files). | No external scans executed automatically. |
| `bun run test:performance` | `turbo run test:perf` | Performance smoke checks in `@repo/qa/perf`; others echo/point to QA. | Not load testing; deterministic smoke only. |
| `bun run test:regression` | `turbo run test:regression` | Regression suites, including `@repo/qa/regression` and package regression checks. | Includes SUSPECTED-BUG contract markers. |
| `bun run test:agent-guardrails` | `turbo run test:agent-guardrails` | AI agent permission/policy/guardrail tests in `ai-agent` and QA guardrail security tests. | Focuses on Plan/Ask/approval/prompt-injection/tool boundaries. |
| `bun run test:coverage` | `turbo run test:coverage` | Coverage-enabled test runs where configured (`bun test --coverage`). | Coverage can be slow/non-deterministic; caching disabled. |
| `bun run test:qa` | `turbo run test:qa --filter=@repo/qa` | QA package default aggregate (security + regression as configured). | Convenience alias; category commands are preferred for orchestration. |
| `bun run test:ci` | `turbo run test` | CI-friendly aggregate alias to workspace `test`. | Review before CI use; may duplicate categories. |

## Workspace script ownership

| Workspace | Unit | Integration | API | Security | Performance | Regression | Agent/Guardrails | E2E | Coverage |
|---|---|---|---|---|---|---|---|---|---|
| `apps/backend` | `test/app.test.ts` | DB/app/integration/platform selected tests (`routes.test.ts` requires `TEST_DATABASE_URL` and is env-skipped otherwise) | platform route tests | auth/users/pipeline | echo -> QA | echo -> QA | echo -> ai-agent | N/A | `bun test --coverage` |
| `apps/ai-agent` | core/owner/persist/providers/users | auth/integrations/jobs/orchestration(model)/computer/tools-ext + selected tools | echo N/A | `test/security*` | echo -> QA | echo -> QA | approval/policy/plan/mode tests (no duplicate security-ext run) | N/A | `bun test --coverage` |
| `apps/web` | src + unit + selected UI/lib/routine tests | UI chat/routines/shell integration-style component tests | echo N/A | auth-client/api UI security contracts | echo -> QA | echo -> QA | echo -> ai-agent | N/A | `bun test --coverage` |
| `packages/shared` | non-security/non-regression unit/platform tests | echo N/A | echo N/A | auth/files/rate-limit/providers tests | echo -> QA | routines tests | echo N/A | N/A | `bun test --coverage` |
| `packages/test-kit` | bun smoke tests | echo N/A | echo N/A | echo N/A | echo N/A | echo N/A | echo N/A | N/A | `bun test --coverage` |
| `packages/qa` | echo N/A | echo N/A | echo N/A | security authz/rate-limit/ssrf-secrets | `bun test perf` | `bun test regression` | agent permissions/prompt-injection/terminal-computer boundaries | N/A | `bun test --coverage security regression` |
| `packages/e2e` | N/A | N/A | N/A | N/A | N/A | N/A | N/A | Playwright tests | echo note (browser coverage not configured) |

## Deduplication strategy

- `test:all` is an explicit category sequence; it does **not** call `turbo run test`.
- `test:security` and `test:agent-guardrails` intentionally split QA security files: `agent-permissions-and-limits`, `prompt-injection-and-gates`, and `terminal-and-computer-boundaries` run under agent guardrails; other QA security files run under security.
- `ai-agent` guardrails do not re-run `test/security*` to avoid duplicating security category; `test/security*` still runs in `test:security`.
- `shared` splits auth/files/rate-limit/providers/routines away from `test:unit` so security/regression categories do not rerun the same files.
- `test:qa` remains a convenience alias and is not included in `test:all`.

## Turbo/cache behavior

All test tasks in `turbo.json` are `cache: false` because tests may touch DB, filesystem, clocks, env, network mocks, external services, or browser state. `test:coverage` also declares coverage outputs. `test:e2e` includes `playwright.config.*` in inputs.

## Environment / infrastructure requirements

| Area | Requirements | Notes |
|---|---|---|
| Backend DB integration tests | `TEST_DATABASE_URL` (throwaway DB/Neon branch), `DATABASE_URL`/auth keys as needed by harnesses | `apps/backend/test/routes.test.ts` is skipped unless `TEST_DATABASE_URL` is set. Never point at production. |
| Auth/JWT tests | test keys/harness env; some tests generate local JWKS | See backend test harnesses. |
| E2E Playwright | `E2E_BASE_URL`, optionally `E2E_API_URL`, auth storage state/credentials, running web/backend/agent | Specs are env-gated and skip with reasons when missing. Install Playwright browsers before execution. |
| QA security/perf/regression | Bun runtime; some contracts document external deps but run locally | No external scans or load tests executed by config. |
| R2/E2B/Composio/OpenRouter/Firecrawl | service credentials/endpoints/mocks as applicable | Many suites use fakes/contracts; real-service runs require explicit env. |
| Coverage | Bun coverage support; Playwright browser coverage not configured | `test:coverage` runs package coverage scripts. |

## Execution order and dependencies

- `test:all` uses sequential category execution for predictability and to avoid overlapping resource contention.
- Turbo task dependency graph for test tasks has no `^test:*` dependencies; categories are independent at package level. Add dependencies only if a future suite requires built artifacts.
- E2E is last because it is the most environment-sensitive and slowest.

## Known limitations

- Some suites are env-gated/skipped when infrastructure/credentials are missing; this is expected and documented in reports/tests.
- Several existing suites use process-wide `mock.module`; for reliable execution, run affected suites in isolated processes if Bun behavior requires it.
- `test:coverage` across all workspaces may be heavy; run category/package coverage selectively when needed.
- `test`/`test:ci` remain aggregate workspace commands and are not deduplicated the same way `test:all` is. Use `test:all` for the canonical full run.