# apps/ai-agent/README.md

The stock README that `eve init` created for the `apps/ai-agent` package. It explains how to run the agent locally (`eve dev`), where to edit its instructions and model, and how to deploy it to Vercel (`eve deploy`). It has nothing specific to K4 in it.

## Features

- None of K4's product features are implemented here. It is developer onboarding text for the eve agent app that powers K4's chat, tools, skills, routines and subagents.

## What's inside

| Section | Content |
| --- | --- |
| `# ai-agent` (lines 1-3) | Says this is an eve agent created with `eve init`, with links to eve.dev. |
| Getting started (lines 5-17) | Run `eve dev` to open the dev TUI. Edit `agent/instructions.md` for identity and tone, `agent/agent.ts` for the model and runtime. Add tools, connections, channels, skills, subagents and schedules under `agent/`. Says eve hot-reloads changes. |
| Learn more (lines 19-24) | Links to the eve docs (`https://eve.dev/docs`) and GitHub repo (`https://github.com/vercel/eve`). |
| Deploy on Vercel (lines 26-34) | Run `eve deploy` from the project root. It links a Vercel project if needed and deploys to production. Links to the eve Vercel deployment guide. |

## How it works

Documentation only, nothing runs. The paths it names do exist:

- `apps/ai-agent/agent/instructions.md` and `apps/ai-agent/agent/agent.ts`.
- Capability folders under `apps/ai-agent/agent/`: `tools/`, `connections/`, `channels/`, `skills/`, `schedules/`, plus `hooks/`, `lib/`, `memory/` and `instructions/` (the README does not mention these last four).

## Connections

- Sits next to `apps/ai-agent/AGENTS.md` and `apps/ai-agent/CLAUDE.md` (which imports `AGENTS.md`). Those files hold the detailed authoring rules for coding agents. This README is the short version for people.
- External: eve CLI (`eve dev`, `eve deploy`), eve.dev docs, Vercel.

## Tech stack

Markdown. Refers to the eve agent framework, its CLI, and Vercel hosting.

## Code quality

- Strengths: short, correct, and the commands and paths match the eve scaffold and this repo.
- Problems (no bugs):
  - Still the generic template. It does not say this agent is K4's backend AI agent or how it ties into `apps/backend` and `apps/web`.
  - Lines 15-17 point only to `agent/instructions.md`. This project also has an `agent/instructions/` folder (`skills.ts`, `mcp.ts`, `routine.ts`, `subagents.md`), so a new developer would not know those also shape the prompt.
  - Lists no environment variables (model provider keys, database URL and so on) needed to run `eve dev` in this monorepo.
- Rating: 3/5. Accurate but generic, with no K4-specific setup or architecture.

## Notes

- `eve deploy` deploys straight to production. Run it with care.
- Running from the "project root" here means `apps/ai-agent`, not the monorepo root.
- Consider adding a K4 section: what the agent does, its env vars, the extra instruction files, and how the backend talks to it.
