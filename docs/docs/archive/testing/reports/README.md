> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

# Testing Reports

Historical reports from the prior testing-ecosystem implementation pass. They document what was written/configured, known gaps, and suspected bugs. They are **not execution evidence** unless a report explicitly states a command was run.

## Reports

| Report | Focus |
|---|---|
| [ai-agent-core.md](./ai-agent-core.md) | AI agent core/runtime tests. |
| [ai-agent-tools-security.md](./ai-agent-tools-security.md) | Agent tools/security guardrail tests. |
| [backend-shared-platform.md](./backend-shared-platform.md) | Backend/shared platform tests. |
| [background-jobs.md](./background-jobs.md) | Routine/scheduler/background job tests. |
| [consolidated-testing-ecosystem.md](./consolidated-testing-ecosystem.md) | Consolidated ecosystem summary. |
| [feature-test-matrix.md](./feature-test-matrix.md) | Feature-to-test coverage matrix. |
| [performance.md](./performance.md) | Performance smoke test report. |
| [root-test-orchestration.md](./root-test-orchestration.md) | Root Turbo/script orchestration report. |
| [user-management.md](./user-management.md) | User isolation/memory/auth boundary tests. |
| [web-ui.md](./web-ui.md) | Web UI/component/hook tests. |

## Use Carefully

- Reports may reference old paths before the 2026-11-29 docs reorganization.
- Treat "tests written" as implementation status, not pass/fail status.
- Validate current paths/commands in [../testing-commands.md](../testing-commands.md) and package configs.
