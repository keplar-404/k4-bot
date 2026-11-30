# apps/ai-agent/agent/tools/bash.ts

A four-line file that switches off eve's built-in `bash` tool for the K4 agent. In eve, every file in `agent/tools/<name>.ts` takes over the slot of the built-in tool with that name. Exporting `disableTool()` here removes the default sandbox shell, so the model never sees a `bash` tool.

## Features

- **Cloud computer / agent shell**: indirectly. With the sandbox shell gone, shell commands can only run through `computer_shell`, which runs on the user's own cloud computer.
- **Safety / tool surface control**: the agent's tools are limited to the ones K4 wrote itself.

## What's inside

| Export | What it does |
|---|---|
| `default` | The result of `disableTool()` from `eve/tools`. It takes no inputs and gives eve a marker meaning "remove the built-in tool called `bash`". |

## How it works

1. When eve compiles the agent, it looks at `agent/tools/` and maps each file name to a tool slot. `bash.ts` maps to the `bash` slot.
2. The default export is a disable marker, not a tool definition, so eve drops its default `bash` tool (described in `node_modules/eve/docs/concepts/built-in-tools.md`).
3. The model never gets a `bash` tool. When it needs to run shell commands, it uses `apps/ai-agent/agent/tools/computer_shell.ts`, which calls `onComputer` in `apps/ai-agent/agent/lib/computer.ts` and is wrapped with `notInPlan`.

The same one-line pattern is used in `read_file.ts`, `write_file.ts` and `edit_file.ts` in the same folder, which switch off eve's built-in file tools.

## Connections

- **Imports**: `disableTool` from `eve/tools`.
- **Used by**: the eve compiler and runtime, which find the file by its path. No other code imports it.
- **External services**: none.

## Tech stack

TypeScript and the eve agent framework's tools API.

## Code quality

- **Strengths**: it is minimal and follows the documented eve way to remove a built-in tool. The comment says why the tool is off.
- **Problems**: no bugs. The comment on line 1 says "this agent has no shell or file tools". That is a little misleading, because the agent can still run a shell through `computer_shell.ts` on the user's cloud computer. Only the sandbox shell is gone.
- **Rating**: 5/5. It is the documented, smallest way to do the job.

## Notes

- If you delete this file, eve's default sandbox `bash` comes back, unless `agent/agent.ts` sets `defaultTools: false`.
- To turn the tool back on, change the file to `export { default } from "eve/tools/bash";`. This also needs a sandbox to be set up.
