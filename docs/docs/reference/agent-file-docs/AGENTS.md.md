# apps/ai-agent/AGENTS.md

A guide for AI coding assistants that work on the K4 eve agent app (`apps/ai-agent`). It runs no code. It tells an assistant how the eve framework lays out an agent, where to read the docs, how to install integrations and deploy to Vercel, and how to check its changes. `apps/ai-agent/CLAUDE.md` contains just `@AGENTS.md`, so Claude Code loads this file whenever it works in the agent app.

## Features

- No product feature of its own. It is developer guidance that affects how the K4 agent's features (instructions, tools, connections, channels, skills, subagents, schedules) get built and changed.

## What's inside

| Section | Content |
|---|---|
| eve Agent App (lines 1-5) | An agent is a directory under `agent/` that eve compiles and runs. Changes that only touch instruction content go in `agent/instructions.md`, `agent/instructions.ts` or `agent/instructions/`, with no need to read the docs first. Leave the model in `agent/agent.ts` alone unless the user asks to change it. |
| Read the docs before writing code (lines 7-23) | Run `ls node_modules/eve/docs`, start at `docs/README.md`, and read the page for the task before you write tools, connections, channels, skills, subagents, schedules or deployment code. If the local docs are missing, use https://eve.dev/docs. The work loop has three steps: read the page, build the smallest complete change, run one narrow check. Don't glob `node_modules` recursively. Keep the bundle small by importing SDK clients inside the functions that use them and keeping one version of each dependency. |
| Prefer an existing integration (lines 25-42) | Search with `eve registry search <query> --json` / `eve registry view <item>`. Prefer `native` items, then Chat SDK adapters. Install with `eve add <item> --non-interactive`. Exit codes: 0 = done, 1 = failed, 2 = needs an answer, in which case run `next.command` from the final NDJSON event. Never pass secrets in `--answer`. |
| Use eve for Vercel operations (lines 44-53) | `eve link --non-interactive --project ...` and `eve deploy --non-interactive --yes`. When a completed setup event reports `deploymentRequired: true`, run its `next` command. |
| Validate the change (lines 55-57) | Run the check the task asks for. If that check does not cover the change, run the narrowest one that does. |

## How it works

1. Claude Code reads `apps/ai-agent/CLAUDE.md`, and its `@AGENTS.md` import pulls in this file. Other agents that follow the AGENTS.md convention read this file directly.
2. The assistant follows the steps above when it edits files under `apps/ai-agent/agent/`, for example `agent/agent.ts`, `agent/instructions.md`, `agent/tools/` and `agent/skills/`.

## Connections

- Imported by: `apps/ai-agent/CLAUDE.md`.
- Points to: `node_modules/eve/docs` (README.md, `guides/deployment/index.md`, `install-integrations.mdx`), https://eve.dev/docs, and the `eve` CLI (`registry`, `add`, `link`, `deploy`).
- External services: the eve registry and Vercel, through the eve CLI.

## Tech stack

Markdown. It covers the eve framework, the eve CLI and Vercel deployment.

## Code quality

- Strengths: short and practical. It sets clear limits on how much an assistant should explore, explains the exit codes, and has a sensible rule against passing secrets.
- Problems: no bugs. It is generic eve scaffold text and says nothing about K4 itself. For example, it does not mention the backend, the shared package, or which model `agent/agent.ts` uses.
- Rating: 4/5. It is clear and does its job, but it has no K4-specific guidance.

## Notes

- Line 5 says a project uses `agent/instructions.md` *or* `agent/instructions.ts` *or* files under `agent/instructions/`. This repo has both `agent/instructions.md` and an `agent/instructions/` directory, so an assistant may need to check which one eve actually uses.
- This matches the user's saved preference to build eve features the documented way.
