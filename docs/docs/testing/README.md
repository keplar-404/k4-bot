# Testing

**Current state (verified 2026-11-30):** unit tests run with `bun test`.

```sh
bun run test   # turbo run test: shared, backend, ai-agent
```

- Root `package.json` has `"test": "turbo run test"`; `turbo.json` defines a `test` task.
- `packages/shared`, `apps/backend` and `apps/ai-agent` each have `"test": "bun test"`. `apps/web` has none.
- Test files:
  - `packages/shared/src/*.test.ts`: auth, files, math, mcp, memory, models, providers, r2, rate-limit, routines, skills, time.
  - `apps/backend/test/app.test.ts`, `routes.test.ts`. `routes.test.ts` needs `TEST_DATABASE_URL` (a throwaway Postgres) and skips without it.
  - `apps/ai-agent/test/`: mode, owner, persist, providers.
  - `apps/web/src/components/chat/split-turn.test.ts`: not run by `bun run test` (no web `test` script); run it with `bun test` in `apps/web`.
- `apps/ai-agent` has an `eval` script (`eve eval`), but no `evals/` folder.

Other checks: `bun run check` / `bun run ci` (Biome) and `typecheck` in `apps/ai-agent`.

Coverage is thin (see [../audits/README.md](../audits/README.md)). Older testing docs in [../archive/testing/](../archive/testing/) describe an earlier setup and are not current.
