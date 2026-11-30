> **Archived 2026-11-29.** Describes a test setup (`packages/test-kit`, `packages/e2e`, `packages/qa`, root `test:*` scripts, `*.test.ts` files) that is no longer in the repository. Kept for history only.

# Test Architecture

## Workspace Test Layout

| Workspace | Location | Primary tooling | Notes |
|---|---|---|---|
| `apps/web` | `src/**/*.test.ts`, `test/**` | Bun test, Testing Library, happy-dom | UI/component/hook/lib tests; some env/setup dependencies. |
| `apps/backend` | `test/**` | Bun test | Auth/routes/platform/integration/logic/users/support suites. |
| `apps/ai-agent` | `test/**` | Bun test | Core/tools/security/computer/jobs/integrations/users suites; heavy mocking. |
| `packages/shared` | `src/*.test.ts`, `test/**` | Bun test | Unit/security/regression/platform tests. |
| `packages/test-kit` | `src/*.test.ts` | Bun test | Helper smoke/unit tests. |
| `packages/e2e` | `tests/*.spec.ts` | Playwright | Env-gated browser journeys. |
| `packages/qa` | `security/*`, `perf/*`, `regression/*` | Bun test | Cross-cutting QA contracts. |

## Support / Fixtures

- `packages/test-kit/src/*` - shared env/http/id/drizzle helpers.
- App-local support dirs: `apps/backend/test/_support`, `apps/ai-agent/test/_support`, `apps/web/test/_support`.
- E2E support: `packages/e2e/support/*`.

## Configuration Files

- Root: `package.json`, `turbo.json`.
- Web: `apps/web/bunfig.toml`, `apps/web/test/setup.ts`.
- E2E: `packages/e2e/playwright.config.ts`, `packages/e2e/.env.example`.
- QA: `packages/qa/.env.example`, `packages/qa/package.json`.
- TS configs in workspaces as applicable.

## Execution Model

- Turbo orchestrates workspace scripts; root scripts provide canonical category entry points.
- `test:all` is sequential by category to reduce overlap/resource contention.
- Most test tasks are `cache:false` in Turbo.

## Risk Areas

- **Process-wide mocks:** Bun `mock.module` can leak across files in same process.
- **Env-gated tests:** missing DB/services/credentials causes skips or failures depending on suite.
- **External dependencies:** E2B, R2, Composio, OpenRouter, Firecrawl, Neon Auth.
- **Non-determinism risk:** timers/network/filesystem if fixtures are incomplete.
