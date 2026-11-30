> **Historical record (re-checked 2026-11-30).** This describes a past pass and is not current. The docs now live in `docs/docs/`, not `docs/`. Files listed below as created or kept that do **not** exist today: `apps/backend/AGENTS.md`, `packages/shared/AGENTS.md`, `packages/{test-kit,e2e,qa}`, `TESTING.md`, `FEATURES.md`. The earlier testing docs are in `archive/testing/`; the current state is in [testing/README.md](./testing/README.md).

# Documentation Migration Report

## A. Executive Summary

This pass performed a documentation-only audit and reorganization of the K4 monorepo. I inventoried repository Markdown files, reviewed canonical project docs, feature docs, audit reports, testing reports, app/package docs, and key config/schema files for verification. I then created a canonical documentation structure under `docs/`, added/updated root and package/app `AGENTS.md` files, consolidated feature/audit/testing/reference documentation, archived historical root notes, and updated root `README.md` and `FEATURES.md`.

No application source code, tests, configs, migrations, dependencies, or runtime behavior were modified. No tests/builds/lint/typechecks/scans were executed.

## B. Original Documentation Inventory

### Discovery Scope

- Scanned Markdown files repository-wide excluding `node_modules`, `.git`, `.delta`, `.eve`, and `.output`.
- Total Markdown files discovered: **534**.
- In-scope for product-doc migration analysis: **93** (excluded skill/tooling packs under `.agents/`, `.claude/skills/`, `.commandcode/skills/`, and runtime-bundled `apps/ai-agent/agent/skills/`).

### Primary Documentation Sources Found

| Location | Key files | Notes |
|---|---|---|
| Root | `AGENTS.md`, `README.md`, `FEATURES.md`, `TESTING.md`, `PROJECT.md`, `PLAN.md` | Mixed canonical and historical; `PROJECT.md`/`PLAN.md` archived. |
| `feature-docs/` | `00_FEATURE_INDEX.md` + 10 area docs | Detailed feature documentation; moved to `docs/features/`. |
| `audit-reports/` | 5 audit reports | Preserved and moved to `docs/audits/`. |
| `testing-reports/` | 10 reports | Preserved and moved to `docs/testing/reports/`. |
| `docs/` (pre-existing) | `testing-commands.md`, `docs/files/agent/**` | Reorganized into `docs/testing/` and `docs/reference/agent-file-docs/`. |
| App/package docs | `apps/*/AGENTS.md`, `apps/web/README.md`, `apps/ai-agent/README.md`, `apps/ai-agent/CLAUDE.md` | Updated/created AGENTS; READMEs left in place. |
| Skill/tooling docs | `.agents/**`, `.claude/**`, `.commandcode/**`, `apps/ai-agent/agent/skills/**` | Preserved in place; not product-doc canonical sources. |

### Pre-Migration Inventory Artifact

A machine-generated pre-migration inventory CSV was created during discovery in the session scratchpad (`inventory.csv` / `doc-inventory.md`). It is not committed as a repo file; this report captures the relevant migration mapping and decisions.

## C. Migration Mapping

| Original File | New Location | Action | Notes |
|---|---|---|---|
| `AGENTS.md` | `AGENTS.md` | Rewritten | Replaced scaffold Turborepo AGENTS with K4-specific AI navigation/index. |
| `README.md` | `README.md` | Rewritten | Concise root overview with links to canonical docs. |
| `FEATURES.md` | `FEATURES.md` | Rewritten | Concise feature inventory with status labels; links to detailed docs. |
| `TESTING.md` | — | Removed | No longer exists; current testing notes are in `docs/docs/testing/README.md`. |
| `PROJECT.md` | `docs/archive/root-notes/PROJECT.md` | Moved + archived note | Historical narrative preserved; marked archived/stale-verify. |
| `PLAN.md` | `docs/archive/root-notes/PLAN.md` | Moved + archived note | Planning note preserved outside canonical docs. |
| `feature-docs/00_FEATURE_INDEX.md` | `docs/features/feature-index-legacy.md` | Moved + renamed + header added | Preserved as legacy cross-review index. |
| `feature-docs/01_e2b_computer_infrastructure.md` | `docs/features/e2b-computer-infrastructure.md` | Moved + renamed + header added | Canonical feature doc. |
| `feature-docs/02_e2b_computer_agent_tools_and_ui.md` | `docs/features/e2b-computer-agent-tools-ui.md` | Moved + renamed + header added | Canonical feature doc. |
| `feature-docs/03_platform_auth_database_deployment.md` | `docs/features/platform-auth-database-deployment.md` | Moved + renamed + header added | Canonical feature doc. |
| `feature-docs/04_agent_core_and_chat_runtime.md` | `docs/features/agent-core-chat-runtime.md` | Moved + renamed + header added | Canonical feature doc. |
| `feature-docs/05_web_chat_ui_and_shell.md` | `docs/features/web-chat-ui-shell.md` | Moved + renamed + header added | Canonical feature doc. |
| `feature-docs/06_model_providers_and_byok.md` | `docs/features/model-providers-byok.md` | Moved + renamed + header added | Canonical feature doc. |
| `feature-docs/07_connectors_composio_and_mcp.md` | `docs/features/connectors-composio-mcp.md` | Moved + renamed + header added | Canonical feature doc. |
| `feature-docs/08_routines_and_scheduling.md` | `docs/features/routines-scheduling.md` | Moved + renamed + header added | Canonical feature doc. |
| `feature-docs/09_files_storage_and_media.md` | `docs/features/files-storage-media.md` | Moved + renamed + header added | Canonical feature doc. |
| `feature-docs/10_skills_browser_search_shell.md` | `docs/features/skills-browser-search-shell.md` | Moved + renamed + header added | Canonical feature doc. |
| `audit-reports/AI_AGENT_AUDIT.md` | `docs/audits/ai-agent-audit.md` | Moved + renamed | Preserved audit findings. |
| `audit-reports/BACKEND_AUDIT.md` | `docs/audits/backend-audit.md` | Moved + renamed | Preserved audit findings. |
| `audit-reports/SHARED_PACKAGE_AUDIT.md` | `docs/audits/shared-package-audit.md` | Moved + renamed | Preserved audit findings. |
| `audit-reports/WEB_APP_AUDIT_PART1_UI_LIB_CONFIG.md` | `docs/audits/web-app-audit-part1-ui-lib-config.md` | Moved + renamed | Preserved audit findings. |
| `audit-reports/WEB_APP_AUDIT_PART2_APP_FEATURES_COMPONENTS.md` | `docs/audits/web-app-audit-part2-app-features-components.md` | Moved + renamed | Preserved audit findings. |
| `testing-reports/*.md` (10 files) | `docs/testing/reports/*.md` | Moved | Preserved historical test implementation reports. |
| `docs/testing-commands.md` | `docs/testing/testing-commands.md` | Moved | Canonical testing command map. |
| `docs/files/agent/**` | `docs/reference/agent-file-docs/**` | Moved | Preserved detailed agent file reference notes. |
| `apps/web/AGENTS.md` | `apps/web/AGENTS.md` | Rewritten | App-specific guidance for web. |
| `apps/backend/AGENTS.md` | `apps/backend/AGENTS.md` | Created | Backend-specific guidance. |
| `apps/ai-agent/AGENTS.md` | `apps/ai-agent/AGENTS.md` | Rewritten | K4-specific agent runtime guidance (kept eve guidance context). |
| `packages/shared/AGENTS.md` | `packages/shared/AGENTS.md` | Created | Shared package guidance. |
| `packages/test-kit/AGENTS.md` | — | Not present | `packages/test-kit` does not exist. |
| `packages/e2e/AGENTS.md` | `packages/e2e/AGENTS.md` | Created | E2E package guidance. |
| `packages/qa/AGENTS.md` | `packages/qa/AGENTS.md` | Created | QA package guidance. |
| Skill/tooling docs (`.agents/**`, `.claude/skills/**`, `.commandcode/skills/**`, `apps/ai-agent/agent/skills/**`) | same | Kept in place | Intentionally not moved; tooling/runtime skill assets. |

## D. New Documentation Structure

```text
docs/
  README.md
  documentation-migration-report.md
  architecture/
    README.md
    system-overview.md
    application-architecture.md
    database-architecture.md
    agent-architecture.md
    integrations.md
  features/
    README.md
    feature-index-legacy.md
    e2b-computer-infrastructure.md
    e2b-computer-agent-tools-ui.md
    platform-auth-database-deployment.md
    agent-core-chat-runtime.md
    web-chat-ui-shell.md
    model-providers-byok.md
    connectors-composio-mcp.md
    routines-scheduling.md
    files-storage-media.md
    skills-browser-search-shell.md
  testing/
    README.md
    testing-strategy.md
    test-architecture.md
    testing-commands.md
    reports/
      README.md
      ai-agent-core.md
      ai-agent-tools-security.md
      backend-shared-platform.md
      background-jobs.md
      consolidated-testing-ecosystem.md
      feature-test-matrix.md
      performance.md
      root-test-orchestration.md
      user-management.md
      web-ui.md
  audits/
    README.md
    ai-agent-audit.md
    backend-audit.md
    shared-package-audit.md
    web-app-audit-part1-ui-lib-config.md
    web-app-audit-part2-app-features-components.md
  reference/
    README.md
    external-skills-and-tooling.md
    agent-file-docs/
      ... (preserved agent file reference docs)
  archive/
    README.md
    root-notes/
      PROJECT.md
      PLAN.md
```

Root/package AGENTS:

```text
AGENTS.md
apps/web/AGENTS.md
apps/backend/AGENTS.md
apps/ai-agent/AGENTS.md
packages/shared/AGENTS.md
packages/test-kit/AGENTS.md
packages/e2e/AGENTS.md
packages/qa/AGENTS.md
```

## E. AGENTS.md Report

| File | Action | Responsibility |
|---|---|---|
| `AGENTS.md` | Rewritten | Root navigation for AI agents; project overview, architecture map, doc map, safety constraints. |
| `apps/web/AGENTS.md` | Rewritten | Web app structure, UI/auth/chat responsibilities, testing/security notes. |
| `apps/backend/AGENTS.md` | Created | API boundaries, route ownership, auth/rate-limit/security/testing guidance. |
| `apps/ai-agent/AGENTS.md` | Rewritten | Eve agent runtime structure, modes/tools/hooks/schedules, security/testing guidance. |
| `packages/shared/AGENTS.md` | Created | Shared schema/domain logic responsibilities and cross-app change cautions. |
| `packages/test-kit/AGENTS.md` | Not present | `packages/test-kit` does not exist. |
| `packages/e2e/AGENTS.md` | Created | Playwright E2E package scope, env-gated execution expectations. |
| `packages/qa/AGENTS.md` | Created | QA security/perf/regression suite scope and conventions. |

## F. Feature Documentation Report

- Created `docs/features/README.md` as feature index.
- Moved and renamed 10 detailed feature docs from `feature-docs/` into `docs/features/`.
- Preserved `00_FEATURE_INDEX.md` as `docs/features/feature-index-legacy.md` with archive/legacy header.
- Rewrote root `FEATURES.md` as concise inventory with status labels and links to detailed docs.
- Added consolidation status headers to moved feature docs.
- Updated stale path references in moved feature docs/reports where appropriate.

### Feature Status Snapshot (documentation-based, not runtime-verified)

- Platform/Auth/DB/Deployment: **Implemented / Partial** (deployment unknowns).
- Agent Core & Chat Runtime: **Implemented / Partial**.
- Web Chat UI & Shell: **Implemented / Partial**.
- Model Providers & BYOK: **Implemented**.
- Connectors (Composio/MCP): **Implemented / Partial**.
- Routines & Scheduling: **Implemented / Partial**.
- Files/Storage/Media: **Implemented / Partial** (signed URL TTL bug suspected).
- Skills/Browser/Search/Shell: **Implemented / Partial**.
- E2B Computer Infrastructure: **Implemented / env-dependent**.
- E2B Computer Agent Tools/UI: **Implemented / env-dependent**.

## G. Testing Documentation Report

Created/organized testing docs:

- `docs/testing/README.md` - testing hub and evidence rules.
- `docs/testing/testing-strategy.md` - layer/ownership/gap strategy.
- `docs/testing/test-architecture.md` - suite locations, tooling, fixtures.
- `docs/testing/testing-commands.md` - moved canonical command map.
- `docs/testing/reports/*` - preserved historical testing reports.

### Verified Command Configuration (from package/turbo config; not executed)

Root commands in `package.json` include: `test`, `test:all`, `test:unit`, `test:integration`, `test:api`, `test:e2e`, `test:e2e:list`, `test:security`, `test:performance`, `test:regression`, `test:agent-guardrails`, `test:coverage`, `test:qa`, `test:ci`.

`turbo.json` defines test tasks with `cache:false`; `test:all` is orchestrated as sequential category execution in root scripts.

### Testing Caveats

- Many suites are env-gated (DB, E2B, R2, Composio, OpenRouter, Firecrawl, auth fixtures).
- Playwright E2E requires running stack and env fixtures.
- Bun `mock.module` process-wide behavior may require isolated process execution.
- **No tests were executed during this documentation task.**

## H. Audit Documentation Report

- Created `docs/audits/README.md` index with status taxonomy.
- Moved and renamed 5 audit reports from `audit-reports/` to `docs/audits/`.
- Preserved findings/severity narratives as historical audit records.
- Did not mark issues resolved without new evidence.

## I. Archive Report

| Archived file | Original location | Reason | Canonical replacement |
|---|---|---|---|
| `docs/archive/root-notes/PROJECT.md` | `PROJECT.md` | Historical, detailed, partially stale narrative | `AGENTS.md`, `docs/README.md`, `docs/features/README.md` |
| `docs/archive/root-notes/PLAN.md` | `PLAN.md` | Planning note, not canonical product documentation | `docs/features/agent-core-chat-runtime.md` and related feature docs |
| `docs/features/feature-index-legacy.md` | `feature-docs/00_FEATURE_INDEX.md` | Legacy cross-review index preserved for traceability | `docs/features/README.md` |

All archived/legacy files received archive headers.

## J. Link Verification

### Performed

- Scanned docs for stale pre-migration path patterns (`feature-docs/`, `audit-reports/`, `testing-reports/`, `docs/testing-commands.md`, `docs/files/agent`) and updated key references.
- Ran a relative Markdown link existence check across `docs/**/*.md`.

### Results

- **Broken relative markdown links in docs:** 1 known path reference at time of check before this report existed: `docs/README.md -> ./documentation-migration-report.md`. This report file creation resolves it.
- Remaining textual mentions of old paths are limited to historical/context notes (e.g., archive mapping, "formerly..." notes) and should be treated as historical references, not active links.

## K. Information Preservation

- Did not delete any Markdown documentation files; moved/renamed where appropriate.
- Preserved detailed feature docs by moving them into `docs/features/`.
- Preserved audit reports and testing reports in dedicated docs subtrees.
- Preserved `docs/files/agent` as `docs/reference/agent-file-docs`.
- Archived `PROJECT.md` and `PLAN.md` with explicit archive notes rather than deleting.
- Kept skill/tooling docs in place to avoid breaking tooling conventions.

## L. Remaining Gaps

- Some feature docs contain code-reading-based findings not runtime-verified; E2B/Composio/OpenRouter/Firecrawl/R2 behavior remains environment-dependent.
- `TESTING.md` no longer exists; see `docs/docs/testing/README.md`.
- Historical testing reports include old path references in their narrative content; I updated key path strings where safe, but full narrative rewriting was avoided to preserve historical record.
- `docs/reference/agent-file-docs/` is detailed but potentially stale; it should be treated as reference, not canonical behavior spec.
- No CI/deploy runbooks were fully verified; deployment documentation remains partially unknown.

## M. Restrictions Compliance

I confirm:

- No application source code was modified.
- No business logic was modified.
- No API or database implementation was modified.
- No package configuration was modified.
- No testing infrastructure was modified.
- No test files were modified.
- No dependencies were installed.
- No tests were executed.
- No builds or lint commands were executed.

Documentation-only files were created, edited, moved, or renamed as part of this task.