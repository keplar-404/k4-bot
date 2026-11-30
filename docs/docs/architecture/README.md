# Architecture Documentation

This section describes K4's architecture as implemented in the repository. It focuses on boundaries, data flow, runtime responsibilities, and integration points.

## Status Legend

- **Implemented** - present in code/docs.
- **Partially implemented** - present but incomplete, env-dependent, or with known gaps.
- **Configured but not verified** - config exists; runtime not verified in this pass.
- **Unknown / requires investigation** - cannot be confirmed from code/docs here.

## Documents

| Document | Purpose |
|---|---|
| [system-overview.md](./system-overview.md) | High-level system, app/package boundaries, external services, end-to-end flows. |
| [application-architecture.md](./application-architecture.md) | Web, backend, ai-agent internal structure and responsibilities. |
| [database-architecture.md](./database-architecture.md) | Schema, ownership model, migrations, storage boundaries. |
| [agent-architecture.md](./agent-architecture.md) | Eve agent runtime, channels, tools, hooks, approvals, routines, memory. |
| [security.md](./security.md) | Auth, hardening, secrets, isolation, rate limits, known weaknesses. |
| [integrations.md](./integrations.md) | Neon, R2, E2B, OpenRouter/BYOK, Composio, Firecrawl integrations and caveats. |

## Primary Sources

- [../../../AGENTS.md](../../../AGENTS.md)
- [../../docs/archive/root-notes/PROJECT.md](../archive/root-notes/PROJECT.md) (historical; verify)
- [../features/README.md](../features/README.md)
- [../../../apps/web/AGENTS.md](../../../apps/web/AGENTS.md)
- [../../../apps/backend/](../../../apps/backend/)
- [../../../apps/ai-agent/AGENTS.md](../../../apps/ai-agent/AGENTS.md)
- [../../../packages/shared/](../../../packages/shared/)
- [../../../packages/shared/src/schema.ts](../../../packages/shared/src/schema.ts)
- [../../../apps/backend/src/index.ts](../../../apps/backend/src/index.ts)
- [../../../apps/backend/drizzle/](../../../apps/backend/drizzle/)

## Known Cross-Cutting Risks

- Signed R2 download URL TTL doubling can exceed SigV4 7-day max (suspected bug; see [../features/files-storage-media.md](../features/files-storage-media.md)).
- Routine gate `needsUser` regex has known gaps for risky verbs/slugs (suspected bug; see [../features/routines-scheduling.md](../features/routines-scheduling.md)).
- E2B command timeout retry can cause double execution for side-effecting commands (suspected bug; see [../features/e2b-computer-infrastructure.md](../features/e2b-computer-infrastructure.md)).
- Some docs/runtime behaviors are env-dependent (Neon, R2, E2B, Composio, OpenRouter, Firecrawl). Mark unknowns explicitly.
