# apps/ai-agent/agent/tools/computer_browser.ts

The `computer_browser` agent tool: lets the model send a raw Browser Use harness Python script that drives the agent's own Chrome on the cloud computer. It is a thin wrapper (22 lines) around `runBrowser` in `apps/ai-agent/agent/lib/browser.ts`, and is hidden in Plan mode. It is the "advanced" counterpart of the simpler `browser` tool.

## Features

- **5.9 `computer_browser`**: advanced Browser Use harness Python (FEATURES.md, section 5 "Agent tools").
- Supports, via `lib/browser.ts`: **6.4 Shared browser logins** (cookie jar merged after each call) and **6.5 Up to 4 parallel browser calls per agent (slots)**.
- Chat modes (Ask / Plan / Full): hidden in Plan; in Ask it needs user approval because its name starts with `computer_` (gate in `apps/ai-agent/agent/agent.ts`).

## What's inside

- `tool` (local, lines 9-19): an eve `defineTool` definition.
  - `description`: tells the model it is advanced, lists the pre-imported harness helpers (`new_tab`, `goto_url`, `page_info`, `wait_for_load`, `click_at_xy`, `js`, `cdp`, `list_tabs`, `switch_tab`...), says to `print` what it needs, to prefer the `browser` tool, to load the `browser-use` skill first, and that the user watches live and can take over (captcha, sign-in).
  - `inputSchema`: `{ script: string }`, 1 to 20,000 characters (zod).
  - `label.start`: UI label "Use the browser (script)".
  - `execute({ script }, ctx)`: returns `runBrowser(ctx, script)` - the result of the command run on the computer (stdout/stderr of the script).
- `default export` (line 21): `defineDynamic(notInPlan(tool))` - the tool in Ask/Full mode, `null` (not offered to the model) in Plan mode.

## How it works

1. eve loads the file from `agent/tools/`; the file name gives the tool name `computer_browser`.
2. Per session, `defineDynamic` calls `notInPlan(tool)` from `apps/ai-agent/agent/lib/mode.ts`, which reads the chat mode from `session.auth.current.attributes.mode` (unknown counts as Ask) and returns `null` in Plan.
3. Before each call, the `approval` policy in `apps/ai-agent/agent/agent.ts` asks the user in Ask mode (all `computer_*` tools), and denies it in Plan as a backstop.
4. `execute` passes the script to `runBrowser` (`lib/browser.ts`), which:
   - wraps it in Python (`WRAP`) that loads the shared cookie jar `/home/shared/.k4/cookies.json` into Chrome via CDP `Storage.setCookies`, `exec`s the script, then merges Chrome's cookies back into the jar under a file lock and activates the tab the agent worked in;
   - runs it through `onComputer` (`lib/computer.ts`) with a shell prefix (`SLOT`) that claims one of 4 per-user slots (`/tmp/k4-bu-$USER-<n>`), sets `BU_NAME`, and pipes the wrapped script into `browser-use`;
   - uses a 180 s timeout and the call's abort signal.
5. Output returns to the model as the tool result.

## Connections

- Imports: `defineDynamic`, `defineTool` from `eve/tools`; `z` from `zod`; `runBrowser` from `../lib/browser`; `notInPlan` from `../lib/mode`.
- Used by: eve's tool discovery (no direct imports). Approval gating in `apps/ai-agent/agent/agent.ts`. Its description points to the `browser-use` skill.
- Sibling: `apps/ai-agent/agent/tools/browser.ts` (simple browser tool, same `lib/browser.ts` plumbing).
- External: the E2B cloud desktop (via `lib/computer.ts`), the Browser Use harness CLI and Chrome DevTools Protocol on that machine.

## Tech stack

TypeScript, eve framework (`eve/tools`: `defineTool`, `defineDynamic`), zod schemas; at runtime Python (Browser Use harness), Chrome/CDP, bash on the E2B Linux desktop.

## Code quality

- Strengths: minimal and readable; all hard logic (slots, cookies, timeouts) lives in one shared module; input size capped; clear model-facing guidance; follows eve's documented dynamic-tool pattern for mode hiding.
- Problems:
  - Lines 1 and 11 say "the user's computer", but the browser runs on the per-user cloud computer (E2B desktop, FEATURES.md section 6). Misleading wording for the model and readers, not a runtime bug.
  - The tool is unrestricted Python with full CDP access (`exec` in `lib/browser.ts`); safety relies on the Ask-mode approval and, in Full mode, on nothing beyond the computer's firewall. By design, but worth knowing.
- Rating: **4/5** - clean and correct for its size; small deduction for the misleading "user's computer" wording.

## Notes

- Untested per FEATURES.md (5.9 marked not tested).
- 180 s timeout per script (set in `lib/browser.ts`); if all 4 slots are busy the call fails with exit code 75 and a "wait for one to finish" message.
- Scripts must `print` results; nothing else is returned.
- Cookies written by the script become shared with every agent of that user through the jar.
