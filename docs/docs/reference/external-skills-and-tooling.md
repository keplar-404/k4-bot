# External Skills and Tooling Reference

## Scope

This repository contains many skill/tooling Markdown files that are **not** K4 product feature documentation. They are instructions for AI tools/agents and should be handled separately from product docs.

## In-Repo Skill/Tooling Locations

| Location | Purpose | Migration treatment |
|---|---|---|
| `.agents/skills/**` | Agent skill packs and reference docs | Preserved in place; excluded from product-doc moves. |
| `.claude/skills/**` | Claude/agent skill packs | Preserved in place. |
| `.commandcode/skills/**` | CommandCode skill packs | Preserved in place. |
| `apps/ai-agent/agent/skills/**` | Runtime-bundled skills used by eve agent (browser-use, cua-driver) | Preserved in place; referenced by feature docs. |
| `.commandcode/taste/**` | User/taste preference memory | Preserved in place; not product documentation. |
| `skills-lock.json` | Skill lock metadata | Preserved in place. |

## Why They Were Not Moved

- Moving them can break tool/skill discovery conventions.
- They are versioned instruction assets, not app architecture/feature docs.
- The documentation task scope allows organizing docs, but product/runtime skill assets should remain stable unless explicitly requested.

## Where Product Docs Cover Related Areas

- Agent-bundled skills: [../features/skills-browser-search-shell.md](../features/skills-browser-search-shell.md)
- Agent runtime: [../features/agent-core-chat-runtime.md](../features/agent-core-chat-runtime.md)
- AI-agent app guidance: [../../../apps/ai-agent/AGENTS.md](../../../apps/ai-agent/AGENTS.md)
