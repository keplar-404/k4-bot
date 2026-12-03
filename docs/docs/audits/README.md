# Audit Reports

> **Note (2026-11-29):** `FEATURES.md` no longer exists. Findings were re-checked against code on 2026-11-30: still open, except backend F-1 (presign TTL), fixed in `packages/shared/src/r2.ts` with `r2.test.ts`.

**Start with [settled-findings.md](./settled-findings.md):** findings that are by design or already fixed. Do not re-report them.

This section preserves audit findings from prior code-audit passes. Audits are historical evidence and should be revalidated before treating a finding as current.

## Status Labels

- **Verified issue** - corroborated by current code or reproducible evidence.
- **Suspected issue** - plausible from code reading/report, not revalidated.
- **Historical finding** - was reported previously; current status unknown.
- **Resolved issue** - evidence indicates fixed.
- **Pending investigation** - needs targeted verification.

## Reports

| Report | Scope | Date (from report/content) | Status |
|---|---|---|---|
| [ai-agent-audit.md](./ai-agent-audit.md) | `apps/ai-agent` code audit | 2026-11-29 (report header/content) | Historical/Suspected mix |
| [backend-audit.md](./backend-audit.md) | `apps/backend` code audit | 2026-11-29 | Historical/Suspected mix |
| [shared-package-audit.md](./shared-package-audit.md) | `packages/shared` audit | 2026-11-29 | Historical/Suspected mix |
| [web-app-audit-part1-ui-lib-config.md](./web-app-audit-part1-ui-lib-config.md) | Web config/lib/hooks/ui primitives | 2026-11-29 | Historical/Suspected mix |
| [web-app-audit-part2-app-features-components.md](./web-app-audit-part2-app-features-components.md) | Web app/features/components | 2026-11-29 | Historical/Suspected mix |

## How to Use Audits

1. Read the audit summary/findings.
2. Confirm current behavior in source files.
3. Check related feature/testing docs for existing coverage.
4. Record status as verified/suspected/resolved before acting.

## Known Audit Themes

- Secret/credential handling and leakage prevention.
- SSRF/URL validation limits (MCP/custom providers).
- Ownership/IDOR boundaries.
- Terminal/computer isolation and command-execution risks.
- Routine unattended approval/gate gaps.
- File signed URL and storage lifecycle edge cases.
