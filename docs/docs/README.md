# Documentation

This directory is the canonical documentation hub for the K4 repository. It is organized for progressive disclosure: start with indexes, then open feature/architecture/testing/reference docs as needed.

## Start Here

- [Root AGENTS.md](../../AGENTS.md) - primary AI-agent entry point and repository map.
- [Root README.md](../../README.md) - quick project overview and local run basics.
- [Documentation Migration Report](./documentation-migration-report.md) - what was reorganized in this documentation pass.

## Documentation Areas

| Area | Purpose | Index |
|---|---|---|
| Architecture | System boundaries, data flow, runtime/storage/integration architecture. | [architecture/README.md](./architecture/README.md) |
| Features | Consolidated feature documentation by product area. | [features/README.md](./features/README.md) |
| Testing | Current test commands and files; old docs archived. | [testing/README.md](./testing/README.md) |
| Audits | Historical and current audit reports with preserved findings. | [audits/README.md](./audits/README.md) |
| Reference | Technical reference material, including agent file-reference docs. | [reference/README.md](./reference/README.md) |
| Archive | Superseded/historical docs kept for traceability. | [archive/README.md](./archive/README.md) |

## Canonical Rules

- **No duplicate source of truth.** If detailed content exists in a feature/architecture/testing doc, other docs should summarize and link.
- **Verify before asserting.** Mark behavior as Implemented, Partially implemented, Configured but not verified, Planned, Deprecated, or Unknown/requires investigation.
- **Preserve history.** Superseded docs move to `docs/archive/` with an archive note; do not discard unique information.
- **Keep docs navigable.** Prefer relative links to files/dirs that exist in this repository.

## Quick Navigation by Task

| If you need to... | Read |
|---|---|
| Understand the whole system | [architecture/system-overview.md](./architecture/system-overview.md) |
| Work on web UI/chat | [../../apps/web/AGENTS.md](../../apps/web/AGENTS.md), [features/web-chat-ui-shell.md](./features/web-chat-ui-shell.md) |
| Work on backend API/data | [../../apps/backend/](../../apps/backend/), [architecture/database-architecture.md](./architecture/database-architecture.md) |
| Work on agent runtime/tools | [../../apps/ai-agent/AGENTS.md](../../apps/ai-agent/AGENTS.md), [features/agent-core-chat-runtime.md](./features/agent-core-chat-runtime.md) |
| Understand E2B computer behavior | [features/e2b-computer-infrastructure.md](./features/e2b-computer-infrastructure.md), [features/e2b-computer-agent-tools-ui.md](./features/e2b-computer-agent-tools-ui.md) |
| Check testing status | [testing/README.md](./testing/README.md) |
| Understand security controls and rate limits | [architecture/security.md](./architecture/security.md) |
| Review known risks/audits | [audits/README.md](./audits/README.md) |
