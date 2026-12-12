# Feature Documentation

This section consolidates K4 feature documentation by product area. Detailed docs preserve technical depth from prior `feature-docs/` while providing clearer navigation.

## Status Labels

- **Implemented** - behavior present in code/docs.
- **Partially implemented** - present but incomplete or has known gaps.
- **Configured but not verified** - present in config/docs; not runtime-verified in this pass.
- **Planned** - not implemented.
- **Deprecated** - no longer intended for use.
- **Unknown / requires investigation** - cannot be confirmed from current evidence.

## Feature Map

| Area | Doc | Primary apps/packages | Status |
|---|---|---|---|
| Platform/Auth/DB/Deployment | [platform-auth-database-deployment.md](./platform-auth-database-deployment.md) | web, backend, shared | Implemented / Partial (deployment unknown) |
| Agent Core & Chat Runtime | [agent-core-chat-runtime.md](./agent-core-chat-runtime.md) | ai-agent, backend, web, shared | Implemented / Partial |
| Web Chat UI & Shell | [web-chat-ui-shell.md](./web-chat-ui-shell.md) | web | Implemented / Partial |
| Ask another chat's agent (`@chat`) | [chat-agent-mentions.md](./chat-agent-mentions.md) | web, ai-agent | Implemented |
| Agent groups | [agent-groups.md](./agent-groups.md) | web, backend, ai-agent | Implemented |
| Chat agents, Admin chat, per-agent memory, `/clear` | [admin-chat-agents-memory.md](./admin-chat-agents-memory.md) | web, backend, ai-agent, shared | Implemented |
| Agent avatars | [agent-avatars.md](./agent-avatars.md) | web, backend, shared | Implemented |
| Model Providers & BYOK | [model-providers-byok.md](./model-providers-byok.md) | web, backend, ai-agent, shared | Implemented |
| Connectors: Composio & MCP | [connectors-composio-mcp.md](./connectors-composio-mcp.md) | web, backend, ai-agent, shared | Implemented / Partial |
| Routines & Scheduling | [routines-scheduling.md](./routines-scheduling.md) | web, backend, ai-agent, shared | Implemented / Partial |
| Files, Storage & Media | [files-storage-media.md](./files-storage-media.md) | web, backend, ai-agent, shared | Implemented / Partial |
| Skills, Browser, Search & Shell | [skills-browser-search-shell.md](./skills-browser-search-shell.md) | web, backend, ai-agent, shared | Implemented / Partial |
| E2B Computer Infrastructure | [e2b-computer-infrastructure.md](./e2b-computer-infrastructure.md) | backend, ai-agent, shared, web | Implemented (env-dependent) |
| E2B Computer Agent Tools & UI | [e2b-computer-agent-tools-ui.md](./e2b-computer-agent-tools-ui.md) | ai-agent, web, backend, shared | Implemented (env-dependent) |

## Legacy / Cross-Cutting

- [feature-index-legacy.md](./feature-index-legacy.md) - preserved detailed cross-feature index from prior documentation pass.

## Documentation Notes

- Feature docs are grounded in code reading and prior feature documentation; many behaviors are **not runtime-verified** in this pass.
- Suspected bugs are explicitly labeled and should not be silently converted to "fixed" without evidence.
- When a feature spans apps, read the relevant app `AGENTS.md` and architecture docs alongside the feature doc.

