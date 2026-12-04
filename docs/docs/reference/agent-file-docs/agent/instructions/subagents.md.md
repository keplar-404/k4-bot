# apps/ai-agent/agent/instructions/subagents.md

A short Markdown instruction file (9 lines) that the eve framework adds to the K4 agent's system prompt. It teaches the agent when and how to use the `agent` tool to start "helpers" (parallel copies of itself), how to collect their results, and how to pass files between the main agent and helpers. It also tells a helper how to behave when it is the one receiving a task.

## Features

- **5.5 `agent` (helpers)**: starts up to 5 parallel copies of the agent. This file is the model-facing guidance for that feature.
- **11.3 Helper slot cap (5)**: the prompt states the same limit that `apps/ai-agent/agent/lib/helpers.ts` enforces in code.
- **6.2 One Linux user + own desktop per helper**: the prompt tells the model each helper gets "its own desktop".
- Supports file sharing (`share_file` / `download_file`) by explaining that these belong to the user's chat only, and that `/home/shared` is the exchange folder.

## What's inside

No code, no exports. One `# Helpers` heading and five bullet rules:

1. **When to use helpers** (line 3): `agent` starts a copy with the same tools, its own desktop and an empty conversation. At most 5 run at once. Use it for big work that splits into independent parts; do small or sequential work yourself.
2. **How to brief a helper** (line 4): helpers never see the chat, so each gets a self-contained message ending with "Reply with Result, Data, Files, Gaps." Start independent helpers in the same step so they run in parallel.
3. **Waiting and combining** (line 5): tell the user what was started, do your own part, call `eve__task_wait` until results arrive, merge them into one answer, and report failures.
4. **Follow-ups and cancel** (line 6): call `agent` again with a `taskId` to continue a helper; cancel with `eve__task_cancel`.
5. **Files** (line 7): helpers cannot use `share_file` or `download_file`. Files go through `/home/shared` (the user's `~/Shared`), always written as an absolute path because tools don't expand `~`. The main agent downloads attachments and copies them there before starting a helper, and `share_file`s the helper's output files afterward.
6. **Helper role** (line 8): if the conversation began with a task from the main agent, do the task, save files in `/home/shared/`, and reply with **Result**, **Data**, **Files**, **Gaps**; never call `share_file` or `download_file`.

## How it works

1. eve compiles every file under `apps/ai-agent/agent/instructions/` (alongside `instructions.md` and the `.ts` instruction modules `skills.ts`, `mcp.ts`, `routine.ts`) into the agent's instructions, so this text is present for the main agent and for every helper.
2. When the model calls `agent`, the permission hook in `apps/ai-agent/agent/agent.ts` (lines 131-134) calls `helperSlot(ctx.callId)` from `apps/ai-agent/agent/lib/helpers.ts`. If 5 helpers are already working, the call is denied with a message telling the model to `eve__task_wait` or cancel one, matching line 3 and 5 of this file.
3. Slots are freed when the call settles (hook in `hooks/helpers.ts`, per FEATURES.md 11.3).
4. File rules match the code: `apps/ai-agent/agent/lib/files.ts` (line 50) only lets `share_file` share paths in the home folder, `/home/shared/*` or `/tmp/*`.

## Connections

- **Used by**: eve's instruction loader (authored instructions directory).
- **Enforced by**: `apps/ai-agent/agent/lib/helpers.ts` (`MAX_HELPERS = 1`, `MAX_ADMIN_HELPERS = 10` (Admin chat and groups)), `apps/ai-agent/agent/agent.ts` (permission hook), `apps/ai-agent/agent/lib/files.ts` (share path check).
- **Tools named**: `agent`, `eve__task_wait`, `eve__task_cancel` (eve built-ins), `share_file`, `download_file` (K4 tools).
- **Runtime**: the shared folder `/home/shared` on the agent's Linux host, where each chat and helper runs as its own Linux user.

## Tech stack

Plain Markdown prompt text for the eve agent framework. No libraries or runtime code.

## Code quality

- **Strengths**: short and concrete; the limit (5) and the denial wording agree with `lib/helpers.ts`; it covers both roles (main agent and helper) in one file; it explains the non-obvious `~` expansion pitfall and the file exchange path.
- **Problems**: no bugs found. Minor: the number 5 is duplicated here and in `MAX_HELPERS` (line 3 vs. `lib/helpers.ts` line 8), so changing one without the other would make the prompt wrong. Line 8 relies on the model inferring its role from how the conversation started, which is a soft signal.
- **Rating**: 4/5. Clear and consistent with the code; loses a point for the hard-coded limit that can drift from the constant.

## Notes

- FEATURES.md 5.5 marks a known gap: helpers can't save media or files the user receives directly, which is why this file routes all helper files through `/home/shared` and the main agent's `share_file`.
- If `MAX_HELPERS` changes, update line 3 here too.
- The section title says "Helpers" while the file name says "subagents"; both mean eve subagents started via `agent`.
