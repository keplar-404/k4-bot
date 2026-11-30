# apps/ai-agent/agent/skills/browser-use/SKILL.md

This is a bundled eve skill for the K4 agent. It is the upstream Browser Use harness skill: a guide to driving Chrome over the Chrome DevTools Protocol (CDP) with short Python scripts. Line 24 adds a K4-specific note. The agent loads the skill before it calls the `computer_browser` tool. The file contains no code. It only tells the model how to write browser scripts that work.

## Features

- **Computer / browser control (advanced)**: it is the manual for the `computer_browser` tool, which runs harness Python on Chrome on the user's computer.
- **Agent skills**: it is a built-in skill shipped with the agent (under `agent/skills/`). It is separate from the user-uploaded skills kept in R2.

## What's inside

- **Frontmatter (lines 1-22)**
  - `name: browser-use`: the skill id. `apps/ai-agent/agent/instructions.md` (line 24) and the `computer_browser` tool description both tell the model to load it by this name.
  - `description`: the trigger text the model sees when it decides whether to load the skill.
  - `homepage`: https://browser-use.com.
  - `metadata.openclaw`: install metadata from upstream (it requires the `browser-use` binary and installs it with `uv`). K4 does not use it.
- **K4 note (line 24)**: tells the model to put its Python in the `script` field of `computer_browser`, says the helpers are already imported, and says to skip the macOS, `mac-approve`, cloud-browser and install sections.
- **When Not to Use (30-36)**: use a plain fetch for public pages. Use the browser only for interaction, logged-in sessions, pages that need JavaScript, or bot-protected pages. Domain skills stay off unless `BH_DOMAIN_SKILLS=1` is set.
- **Usage (38-66)**: shows heredoc invocation. For the first navigation, use `new_tab(url)` and not `goto_url`. Keep one working tab per task (`current_tab`, `list_tabs`, `switch_tab`). Covers the horse tab marker (`BH_TAB_MARKER`), and `activate_tab` only when needed. A scroll that times out on a background tab means you should activate the tab and retry once.
- **Local Chrome (68-99)**: covers `browser-use --doctor`, enabling `chrome://inspect/#remote-debugging`, and the macOS `mac-approve` flow, which does not apply in K4.
- **Remote Browsers (101-141)**: Browser Use Cloud with `auth login`, `start_remote_daemon` / `stop_remote_daemon`, `BU_NAME`, and a billing warning. K4 skips this section.
- **Page Workflow (143-153)**: find elements through `Accessibility.getFullAXTree`, take the centre of the `DOM.getBoxModel` box, then `click_at_xy`, and check the result with `js()` or `page_info()`. Call `wait_for_load()` after navigation. Use `ensure_real_tab()`. Use a fast method for long text input. Stop at login walls, but SSO is allowed. Raw CDP is available through `cdp(...)`.
- **Recordings and Videos (155-182)**: `browser-use recordings enable|disable`, `BH_RECORD`, `start_recording` / `stop_recording`, and a rule never to reenact a task.
- **Interaction Skills (184-205)**: a list of upstream how-to pages on GitHub (iframes, uploads, dialogs, and others).
- **Design Constraints (207-218)**: coordinate clicks are the default, keep the connection model simple, and `BH_OPEN_LIVE_URL`, `BH_REQUIRE_EXISTING_DAEMON` and `agent_helpers.py` are for custom helpers.
- **Gotchas (220-228)**: `browser-use feedback`, omnibox popups, CDP target order versus the visible tab order, and `BU_CDP_URL` being an HTTP endpoint.
- **Domain Skills (230-234)**: only when `BH_DOMAIN_SKILLS=1` is set. `goto_url` returns the names of matching skill files.

## How it works

1. `apps/ai-agent/agent/instructions.md` tells the model that `computer_browser` and `computer_app` are the advanced tools, and to load the `browser-use` skill first.
2. The model loads this skill through eve's bundled-skill mechanism and reads the K4 note plus the workflow sections.
3. The model writes Python and calls `computer_browser` (`apps/ai-agent/agent/tools/computer_browser.ts`). That tool calls `runBrowser` in `apps/ai-agent/agent/lib/browser.ts`.
4. `lib/browser.ts` picks one of 4 lock-directory slots and sets `BU_NAME=$USER-<n>`. It wraps the script so that it loads the shared cookie jar (`/home/shared/.k4/cookies.json`) through `Storage.setCookies`, runs the script with `exec`, merges the cookies back, and calls `activate_tab(current_tab())`. It then sends everything to the `browser-use` CLI on the computer through `onComputer` (`lib/computer.ts`).

## Connections

- **Referenced by**: `apps/ai-agent/agent/instructions.md` (line 24) and `apps/ai-agent/agent/tools/computer_browser.ts` (description, line 11).
- **Runtime it describes**: the `browser-use` CLI and its harness daemon, wrapped by `apps/ai-agent/agent/lib/browser.ts`.
- **External**: browser-use.com, Browser Use Cloud, and the browser-harness GitHub interaction-skill pages. K4 tells the model to skip the cloud parts.

## Tech stack

Markdown with YAML frontmatter (eve skill format). It describes Python harness helpers, Chrome DevTools Protocol, Chrome/Chromium and the `browser-use` CLI.

## Code quality

- **Strengths**: the K4 note is short and sits at the top. It clearly marks the sections that do not apply. The upstream guidance is practical: AX-tree-first clicking, one tab per task, and verifying after each action.
- **Problems** (mismatches between this file and the K4 wrapper):
  - Line 24 says "Each chat gets its own harness daemon and tab". In `lib/browser.ts` (lines 14-20), each *call* takes whichever of 4 slots is free (`BU_NAME=$USER-1..4`), so the slot is not tied to a chat. A later call may land on a different daemon or tab. That conflicts with lines 48-50 ("the daemon preserves the attached tab… do not call `new_tab()` again in every script"), so a follow-up script can act on the wrong tab.
  - Line 24 says the logins persist in the user's Chrome. The wrapper actually works on "the agent's own Chrome" and copies logins through a shared cookie jar. This is close enough for the model, but not exact.
  - Lines 57-58 say to call `activate_tab` only when the user asks. The wrapper (`lib/browser.ts` line 84) activates the current tab after every script anyway, so that advice does nothing in K4.
  - Lines 28, 70-73 and 222 tell the model to run shell commands (`browser-use --doctor`, `browser-use feedback`), and line 32 suggests `curl`. Through `computer_browser` the model can only submit Python, so it cannot follow these steps as written.
  - Line 28 and line 218 mention `agent-workspace/agent_helpers.py` and `$BH_AGENT_WORKSPACE`. Nothing in K4 sets these up.
- **Rating: 4/5**. It is a solid, well-scoped upstream guide with a useful K4 override. It loses a point because the K4 note does not cover how the slot, tab and shell behaviour differ from the upstream text.

## Notes

- This is a vendored upstream file. If it is refreshed from Browser Use, line 24 (the K4 note) must be added back.
- The recording, cloud and domain-skill sections are effectively dead weight in K4, but they still use up context whenever the skill loads.
- Each call is limited to 4 parallel slots and a 180 s timeout by `lib/browser.ts`. The skill does not mention this.
