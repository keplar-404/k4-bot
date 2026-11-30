# apps/ai-agent/CLAUDE.md

A one-line instruction file for Claude Code inside the eve agent app. It holds no instructions of its own. It uses Claude Code's `@` import syntax to pull in `apps/ai-agent/AGENTS.md`, so Claude Code and other tools that read `AGENTS.md` follow the same rules.

## Features

- No product feature. It is developer tooling. It points AI coding assistants at the rules for building the K4 agent (`apps/ai-agent`) with the eve framework.

## What's inside

| Line | Content | Meaning |
|------|---------|---------|
| 1 | `@AGENTS.md` | Claude Code loads `apps/ai-agent/AGENTS.md` (resolved relative to this file) into context whenever it works in this directory. |

The imported `AGENTS.md` covers:
- how an eve agent is laid out (`agent/instructions.md` or `.ts`, `agent/agent.ts` with the model choice)
- reading `node_modules/eve/docs` (starting at `docs/README.md`) before writing tools, connections, channels, skills, subagents, schedules or deployment
- a bounded authoring loop (read the relevant page, make the smallest change, run one narrow check)
- keeping the bundle small (import SDK clients inside the functions that use them)
- using `eve registry search/view` and `eve add --non-interactive` for integrations
- `eve link` / `eve deploy` for Vercel
- validating changes

## How it works

1. Claude Code opens a session that touches `apps/ai-agent/`.
2. It reads `apps/ai-agent/CLAUDE.md` as project memory.
3. The `@AGENTS.md` line makes it inline `apps/ai-agent/AGENTS.md`.
4. These rules sit on top of the repo-level `.claude/CLAUDE.md` (the CodeGraph guidance).

## Connections

- **Imports:** `apps/ai-agent/AGENTS.md`.
- **Used by:** Claude Code (and any tool that understands `@` imports in `CLAUDE.md`). No runtime code, build step or eve compile step reads it.
- **External services:** none.

## Tech stack

- Markdown with Claude Code's `@path` memory import syntax.

## Code quality

- **Strengths:** One source of truth. Rules live in `AGENTS.md`, so the two files cannot drift apart.
- **Problems:** none seen. The imported file exists at `apps/ai-agent/AGENTS.md`.
- **Rating: 5/5.** This is the standard pattern for sharing `AGENTS.md` with Claude Code, and it is correct.

## Notes

- Moving or renaming `AGENTS.md` would silently break the import. Claude Code would then load nothing useful from this file.
- Put agent-authoring rules in `AGENTS.md`, not here, so every tool sees them.
