> **Archived 2026-11-29.** Describes a test setup (`packages/test-kit`, `packages/e2e`, `packages/qa`, root `test:*` scripts, `*.test.ts` files) that is no longer in the repository. Kept for history only.

# Testing Strategy

## Goals

- Protect user isolation and security boundaries.
- Verify core chat/agent/file/computer/provider/connector/routine behavior.
- Catch regressions in documented suspected-bug areas.
- Keep fast feedback for unit/contract tests while allowing env-gated integration/E2E suites.

## Test Layers

| Layer | Purpose | Typical location | Status |
|---|---|---|---|
| Unit | Pure logic, validators, helpers, small components | `packages/shared/src/*.test.ts`, `packages/shared/test/*`, app `test/*` | Implemented / Partial |
| Integration | Module interactions with fakes/db harnesses | app `test/integration|logic|core|jobs` etc. | Partial / env-gated in places |
| API/route contracts | Route auth/validation/ownership/error contracts | `apps/backend/test/platform/*`, `test/api` scripts | Partial |
| Security/guardrails | Authz, SSRF/secrets, prompt injection, approval boundaries | `packages/qa/security`, app security tests | Partial |
| Performance smoke | Deterministic hot-path checks (not load tests) | `packages/qa/perf` | Partial |
| Regression | Known bugs/suspected regressions and contract pins | `packages/qa/regression`, targeted app tests | Partial |
| E2E browser | User journeys in running stack | `packages/e2e/tests` | Configured but not verified (env-gated) |

## Evidence Rules

- **Implemented:** test exists and covers behavior.
- **Configured but not verified:** script/config exists, not executed here.
- **Env-gated:** requires DB/services/credentials/running app.
- **Suspected bug contract:** documents current risky behavior; may intentionally pin bug until product decision.

## Ownership Boundaries

- App-specific behavior: tests near owning app/package.
- Reusable fixtures/helpers: `packages/test-kit` (only when generic).
- Cross-cutting QA contracts: `packages/qa`.
- Browser journeys: `packages/e2e`.

## Known Gaps

- Real E2B/R2/Composio/OpenRouter/Firecrawl integration coverage depends on credentials/mocks.
- Some E2E flows require running full stack and auth fixtures.
- Process-wide `mock.module` can cause cross-file interference in Bun runs.
- Coverage configuration exists in scripts, but coverage was not executed.
