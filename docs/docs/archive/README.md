# Archive

Historical or superseded documentation kept for traceability. Archived docs may be stale; do not treat them as canonical unless verified against current code.

## Archive Policy

- Preserve unique historical information.
- Add a short archive note at the top of archived files.
- Link archived docs from this index.
- Prefer canonical docs in `docs/architecture`, `docs/features`, `docs/testing`, `docs/audits`, and `docs/reference`.

## Archived Documents

| File | Original location | Archived on | Reason | Canonical replacement |
|---|---|---|---|---|
| [root-notes/PROJECT.md](./root-notes/PROJECT.md) | `PROJECT.md` (root) | 2026-11-29 | Detailed historical narrative; parts stale vs current code/docs. | [../../../AGENTS.md](../../../AGENTS.md), [../README.md](../README.md), [../features/README.md](../features/README.md) |
| [root-notes/PLAN.md](./root-notes/PLAN.md) | `PLAN.md` (root) | 2026-11-29 | Planning note not part of canonical product docs. | [../features/agent-core-chat-runtime.md](../features/agent-core-chat-runtime.md) (for subagent/runtime context) |
| [testing/](./testing/) | `docs/testing/*` (strategy, architecture, commands, reports) | 2026-11-29 | Describe `packages/test-kit`, `e2e`, `qa`, root `test:*` scripts and `*.test.ts` files that no longer exist. | [../testing/README.md](../testing/README.md) |
| [feature-index-legacy.md](../features/feature-index-legacy.md) | `feature-docs/00_FEATURE_INDEX.md` | 2026-11-29 | Preserved as legacy cross-review index; still useful but dense. Lives in `docs/features/`, not in `docs/archive/`. | [../features/README.md](../features/README.md) |

## Notes

- `feature-index-legacy.md` remains in `docs/features/` because it is still a useful feature cross-reference; it is marked legacy in the index.
- Root `README.md` and `FEATURES.md` were refreshed in place as canonical top-level summaries.


